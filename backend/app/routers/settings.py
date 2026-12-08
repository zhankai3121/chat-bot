from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import SystemSetting, User
from app.schemas import AISettingsPayload, ChannelSettingsPayload
from app.security import log_audit, require_roles
from app.services.ai_engine import get_ai_settings
from app.services.chat_service import get_channel_settings

router = APIRouter(prefix="/api/settings", tags=["settings"])


def _mask(secret: str) -> str:
    if not secret:
        return ""
    if len(secret) <= 8:
        return "****"
    return secret[:4] + "****" + secret[-4:]


@router.get("/ai")
def read_ai_settings(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("admin")),
):
    cfg = get_ai_settings(db)
    return {
        **cfg,
        "gemini_api_key_masked": _mask(cfg.get("gemini_api_key", "")),
        "openai_api_key_masked": _mask(cfg.get("openai_api_key", "")),
        "gemini_api_key": "",
        "openai_api_key": "",
    }


@router.put("/ai")
def update_ai_settings(
    payload: AISettingsPayload,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("admin")),
):
    current = get_ai_settings(db)
    data = payload.model_dump()
    # Keep existing secret if blank
    if not data.get("gemini_api_key"):
        data["gemini_api_key"] = current.get("gemini_api_key", "")
    if not data.get("openai_api_key"):
        data["openai_api_key"] = current.get("openai_api_key", "")

    row = db.query(SystemSetting).filter(SystemSetting.key == "ai_settings").first()
    if not row:
        row = SystemSetting(key="ai_settings", value=data)
        db.add(row)
    else:
        row.value = data
    db.commit()
    def _safe_ai(d):
        return {
            k: (_mask(str(v)) if "api_key" in k else v)
            for k, v in d.items()
        }

    log_audit(
        db,
        admin,
        "settings.ai.update",
        "system:ai_settings",
        f"更新 AI 設定（模式：{data['provider']}）",
        before_data=_safe_ai(current),
        after_data=_safe_ai(data),
    )
    return {"ok": True, "provider": data["provider"]}


@router.get("/channels")
def read_channel_settings(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("admin")),
):
    cfg = get_channel_settings(db)
    return {
        "fb_verify_token": cfg.get("fb_verify_token", ""),
        "line_channel_secret_masked": _mask(cfg.get("line_channel_secret", "")),
        "line_channel_access_token_masked": _mask(cfg.get("line_channel_access_token", "")),
        "fb_app_secret_masked": _mask(cfg.get("fb_app_secret", "")),
        "fb_page_access_token_masked": _mask(cfg.get("fb_page_access_token", "")),
    }


@router.put("/channels")
def update_channel_settings(
    payload: ChannelSettingsPayload,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("admin")),
):
    current = get_channel_settings(db)
    data = payload.model_dump()
    for secret_key in [
        "line_channel_secret",
        "line_channel_access_token",
        "fb_app_secret",
        "fb_page_access_token",
    ]:
        if not data.get(secret_key):
            data[secret_key] = current.get(secret_key, "")

    row = db.query(SystemSetting).filter(SystemSetting.key == "channel_settings").first()
    if not row:
        row = SystemSetting(key="channel_settings", value=data)
        db.add(row)
    else:
        row.value = data
    db.commit()
    def _safe_ch(d):
        return {k: (_mask(str(v)) if k != "fb_verify_token" else v) for k, v in d.items()}

    log_audit(
        db,
        admin,
        "settings.channels.update",
        "system:channel_settings",
        "更新 LINE / FB Webhook 串接金鑰",
        before_data=_safe_ch(current),
        after_data=_safe_ch(data),
    )
    return {"ok": True}
