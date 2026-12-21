import json
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.services.channels import verify_fb_signature, verify_line_signature
from app.services.chat_service import get_channel_settings, process_inbound_message

router = APIRouter(prefix="/api/webhooks", tags=["webhooks"])


@router.post("/line")
async def line_webhook(
    request: Request,
    x_line_signature: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    body = await request.body()
    cfg = get_channel_settings(db)
    secret = cfg.get("line_channel_secret", "")

    # Fail-closed: reject unconfigured webhooks so public callers cannot forge events
    if not secret:
        raise HTTPException(status_code=503, detail="LINE Channel Secret 尚未設定，已拒絕未簽章請求")
    if not verify_line_signature(body, x_line_signature or "", secret):
        raise HTTPException(status_code=401, detail="Invalid LINE signature")

    payload = json.loads(body.decode("utf-8") or "{}")
    events = payload.get("events", [])
    processed = 0
    for ev in events:
        if ev.get("type") == "message":
            msg = ev.get("message", {})
            msg_type = msg.get("type", "")
            user_id = ev.get("source", {}).get("userId", "unknown_line_user")
            reply_token = ev.get("replyToken")
            fallback_name = f"LINE 病患 ({user_id[-4:]})"
            if msg_type == "text":
                text = msg.get("text", "").strip()
                if text:
                    await process_inbound_message(
                        db=db,
                        channel="line",
                        external_user_id=user_id,
                        patient_name=fallback_name,
                        content=text,
                        reply_token=reply_token,
                    )
                    processed += 1
            elif msg_type in {"sticker", "image", "video", "audio", "file", "location"}:
                await process_inbound_message(
                    db=db,
                    channel="line",
                    external_user_id=user_id,
                    patient_name=fallback_name,
                    content="",
                    reply_token=reply_token,
                    media_type=msg_type,
                )
                processed += 1
    return {"ok": True, "processed": processed}


@router.get("/facebook")
def facebook_verify(
    hub_mode: Optional[str] = Query(default=None, alias="hub.mode"),
    hub_verify_token: Optional[str] = Query(default=None, alias="hub.verify_token"),
    hub_challenge: Optional[str] = Query(default=None, alias="hub.challenge"),
    db: Session = Depends(get_db),
):
    cfg = get_channel_settings(db)
    expected_token = cfg.get("fb_verify_token", "")
    if hub_mode == "subscribe" and hub_verify_token == expected_token and hub_challenge is not None:
        return PlainTextResponse(content=hub_challenge)
    raise HTTPException(status_code=403, detail="Facebook Webhook verification failed")


@router.post("/facebook")
async def facebook_webhook(
    request: Request,
    x_hub_signature_256: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    body = await request.body()
    cfg = get_channel_settings(db)
    app_secret = cfg.get("fb_app_secret", "")

    # Fail-closed: reject unconfigured webhooks so public callers cannot forge events
    if not app_secret:
        raise HTTPException(status_code=503, detail="Facebook App Secret 尚未設定，已拒絕未簽章請求")
    if not verify_fb_signature(body, x_hub_signature_256 or "", app_secret):
        raise HTTPException(status_code=401, detail="Invalid Facebook signature")

    payload = json.loads(body.decode("utf-8") or "{}")
    processed = 0
    for entry in payload.get("entry", []):
        for messaging in entry.get("messaging", []):
            msg = messaging.get("message", {})
            if not msg or msg.get("is_echo"):
                continue
            sender_id = messaging.get("sender", {}).get("id", "unknown_fb_user")
            fallback_name = f"FB 訪客 ({sender_id[-4:]})"
            if msg.get("text"):
                text = msg["text"].strip()
                if text:
                    await process_inbound_message(
                        db=db,
                        channel="facebook",
                        external_user_id=sender_id,
                        patient_name=fallback_name,
                        content=text,
                        reply_token=None,
                    )
                    processed += 1
            elif msg.get("attachments"):
                att_type = msg["attachments"][0].get("type", "image")
                media = att_type if att_type in {"image", "video", "audio", "file", "location"} else "image"
                if msg.get("sticker_id"):
                    media = "sticker"
                await process_inbound_message(
                    db=db,
                    channel="facebook",
                    external_user_id=sender_id,
                    patient_name=fallback_name,
                    content="",
                    reply_token=None,
                    media_type=media,
                )
                processed += 1
    return {"ok": True, "processed": processed}
