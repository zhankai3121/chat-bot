from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AuditLog, User
from app.schemas import (
    AuditLogOut,
    ChangePasswordRequest,
    LoginRequest,
    LoginResponse,
    ProfileUpdate,
    UserCreate,
    UserOut,
    UserUpdate,
)
from app.security import (
    create_access_token,
    get_current_user,
    hash_password,
    log_audit,
    require_roles,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

# In-memory login brute-force protection: max 5 failed attempts per 15 minutes per client IP
_FAILED_LOGINS: Dict[str, List[datetime]] = defaultdict(list)
_MAX_ATTEMPTS = 5
_WINDOW_MINUTES = 15


def _get_client_ip(request: Request) -> str:
    cf_ip = request.headers.get("cf-connecting-ip")
    if cf_ip:
        return cf_ip.strip()
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _prune_and_check_rate_limit(ip: str) -> None:
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=_WINDOW_MINUTES)
    recent = [ts for ts in _FAILED_LOGINS[ip] if ts > cutoff]
    _FAILED_LOGINS[ip] = recent
    if len(recent) >= _MAX_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"登入失敗次數過多，基於安全考量已暫時鎖定 {_WINDOW_MINUTES} 分鐘，請稍後再試",
        )


@router.post("/login", response_model=LoginResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    client_ip = _get_client_ip(request)
    _prune_and_check_rate_limit(client_ip)

    user = db.query(User).filter(User.username == payload.username.strip()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        _FAILED_LOGINS[client_ip].append(datetime.now(timezone.utc))
        log_audit(db, None, "auth.login_failed", f"ip:{client_ip}", f"嘗試登入帳號 {payload.username.strip()} 失敗")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="帳號或密碼錯誤")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="此帳號已被管理員停用，請聯繫診所管理員")

    _FAILED_LOGINS.pop(client_ip, None)
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(user)
    log_audit(db, user, "auth.login", f"user:{user.username}", f"成功登入後台系統（IP: {client_ip}）")
    token = create_access_token(user)
    return LoginResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.patch("/me", response_model=UserOut)
def update_my_profile(
    payload: ProfileUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    before = {"display_name": current_user.display_name}
    current_user.display_name = payload.display_name.strip()
    db.commit()
    db.refresh(current_user)
    log_audit(
        db,
        current_user,
        "auth.update_profile",
        f"user:{current_user.username}",
        f"更新個人顯示名稱為「{current_user.display_name}」",
        before_data=before,
        after_data={"display_name": current_user.display_name},
    )
    return current_user


@router.post("/change-password")
def change_my_password(
    payload: ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="目前密碼輸入不正確")
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="新密碼不可與舊密碼相同")
    current_user.password_hash = hash_password(payload.new_password)
    db.commit()
    log_audit(
        db,
        current_user,
        "auth.change_password",
        f"user:{current_user.username}",
        "使用者自行變更登入密碼",
        before_data={"password": "******"},
        after_data={"password": "******（已自行變更）"},
    )
    return {"ok": True}


@router.get("/users", response_model=List[UserOut])
def list_users(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("admin")),
):
    return db.query(User).order_by(User.id.asc()).all()


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(
    payload: UserCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("admin")),
):
    existing = db.query(User).filter(User.username == payload.username.strip()).first()
    if existing:
        raise HTTPException(status_code=400, detail="此帳號名稱已存在")
    user = User(
        username=payload.username.strip(),
        display_name=payload.display_name.strip(),
        role=payload.role,
        password_hash=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    log_audit(
        db,
        admin,
        "user.create",
        f"user:{user.username}",
        f"新增角色 {user.role} 帳號（{user.display_name}）",
        before_data=None,
        after_data={"username": user.username, "display_name": user.display_name, "role": user.role, "is_active": True},
    )
    return user


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: int,
    payload: UserUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_roles("admin")),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="找不到此帳號")
    if user.id == admin.id and payload.is_active is False:
        raise HTTPException(status_code=400, detail="不可停用目前登入中的管理員帳號")

    before = {"display_name": user.display_name, "role": user.role, "is_active": user.is_active}
    changes = []
    if payload.display_name is not None:
        user.display_name = payload.display_name.strip()
        changes.append(f"名稱={user.display_name}")
    if payload.role is not None:
        user.role = payload.role
        changes.append(f"角色={user.role}")
    if payload.is_active is not None:
        user.is_active = payload.is_active
        changes.append(f"啟用={user.is_active}")
    if payload.password:
        user.password_hash = hash_password(payload.password)
        changes.append("重設密碼")

    after = {"display_name": user.display_name, "role": user.role, "is_active": user.is_active}
    if payload.password:
        before["password"] = "******"
        after["password"] = "******（管理員已重設）"

    db.commit()
    db.refresh(user)
    log_audit(
        db,
        admin,
        "user.update",
        f"user:{user.username}",
        "、".join(changes) or "更新帳號",
        before_data=before,
        after_data=after,
    )
    return user


@router.get("/audit-logs", response_model=List[AuditLogOut])
def list_audit_logs(
    limit: int = 100,
    username: Optional[str] = None,
    action: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("admin")),
):
    q = db.query(AuditLog)
    if username and username != "all":
        q = q.filter(AuditLog.username == username.strip())
    if action and action != "all":
        q = q.filter(AuditLog.action.contains(action.strip()))
    if date_from:
        iso_from = date_from.replace("Z", "+00:00") if "T" in date_from else f"{date_from}T00:00:00+00:00"
        try:
            q = q.filter(AuditLog.created_at >= datetime.fromisoformat(iso_from))
        except ValueError:
            pass
    if date_to:
        iso_to = date_to.replace("Z", "+00:00") if "T" in date_to else f"{date_to}T23:59:59.999999+00:00"
        try:
            q = q.filter(AuditLog.created_at <= datetime.fromisoformat(iso_to))
        except ValueError:
            pass
    return q.order_by(AuditLog.id.desc()).limit(min(limit, 500)).all()
