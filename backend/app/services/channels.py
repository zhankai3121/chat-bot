import base64
import hashlib
import hmac
from typing import Dict, Optional

import httpx


def verify_line_signature(body: bytes, signature: str, channel_secret: str) -> bool:
    if not channel_secret or not signature:
        return False
    digest = hmac.new(channel_secret.encode("utf-8"), body, hashlib.sha256).digest()
    expected = base64.b64encode(digest).decode("utf-8")
    return hmac.compare_digest(expected, signature)


def verify_fb_signature(body: bytes, signature_header: str, app_secret: str) -> bool:
    if not app_secret or not signature_header:
        return False
    if not signature_header.startswith("sha256="):
        return False
    expected = "sha256=" + hmac.new(app_secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header)


async def fetch_line_profile_name(access_token: str, user_id: str) -> Optional[str]:
    """Fetch LINE user's displayName via LINE Messaging API Profile endpoint."""
    if not access_token or not user_id or user_id.startswith("sim_"):
        return None
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"https://api.line.me/v2/bot/profile/{user_id}",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if resp.status_code == 200:
                name = (resp.json().get("displayName") or "").strip()
                return name[:120] if name else None
    except Exception:
        pass
    return None


async def send_line_message(
    access_token: str,
    user_id: str,
    text: str,
    reply_token: Optional[str] = None,
) -> Dict[str, str]:
    """Send message via LINE Messaging API. Prioritizes free Reply API when reply_token is present."""
    if not access_token:
        return {"status": "skipped", "reason": "LINE Channel Access Token 未設定（僅儲存於系統紀錄）"}

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    messages = [{"type": "text", "text": text[:5000]}]

    async with httpx.AsyncClient(timeout=15.0) as client:
        if reply_token:
            resp = await client.post(
                "https://api.line.me/v2/bot/message/reply",
                headers=headers,
                json={"replyToken": reply_token, "messages": messages},
            )
            if resp.status_code == 200:
                return {"status": "sent", "mode": "reply_api_free"}
        # Fallback to Push API (used by human agents replying later)
        resp = await client.post(
            "https://api.line.me/v2/bot/message/push",
            headers=headers,
            json={"to": user_id, "messages": messages},
        )
        if resp.status_code == 200:
            return {"status": "sent", "mode": "push_api"}
        return {"status": "error", "detail": resp.text[:300]}


async def send_facebook_message(
    page_access_token: str,
    psid: str,
    text: str,
) -> Dict[str, str]:
    """Send message via Facebook Graph Send API."""
    if not page_access_token:
        return {"status": "skipped", "reason": "FB Page Access Token 未設定（僅儲存於系統紀錄）"}

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            "https://graph.facebook.com/v21.0/me/messages",
            params={"access_token": page_access_token},
            json={
                "recipient": {"id": psid},
                "messaging_type": "RESPONSE",
                "message": {"text": text[:2000]},
            },
        )
        if resp.status_code == 200:
            return {"status": "sent", "mode": "fb_send_api"}
        return {"status": "error", "detail": resp.text[:300]}
