import bcrypt
import hashlib
import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session
from .config import settings
from .database import get_db
from .models import ApiKeyModel, UserModel
from .sso_workspace import verify_sso_grant_cached

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)

# Endpoints that API keys are NEVER allowed to access (prevents key self-minting / credential leakage)
API_KEY_BLOCKED_PREFIXES = (
    "/api/api-keys",
    "/api/auth/",
    "/api/telegram/config",
    "/api/gsheets/config",
)

# Maps URL path segments after /api/ to scope names
API_KEY_SCOPE_MAP = {
    "employees": "employees",
    "schedules": "schedules",
    "shifts": "shifts",
    "jobdesks": "jobdesks",
    "requests": "requests",
    "leaves": "leaves",
    "announcements": "announcements",
    "holidays": "holidays",
    "activity-logs": "logs",
    "schedule-histories": "logs",
    "sync": "all",
    "permissions": "all",
}


def hash_api_key(raw_key: str) -> str:
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


def generate_api_key() -> tuple[str, str, str]:
    raw = f"ctso_live_{secrets.token_urlsafe(32)}"
    prefix = raw[:18]
    return raw, prefix, hash_api_key(raw)


def _resolve_api_key_user(request: Request, raw_key: str, db: Session) -> UserModel:
    clean_key = (raw_key or "").strip()
    if not clean_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="API Key tidak valid.",
        )

    path = request.url.path or ""
    for blocked in API_KEY_BLOCKED_PREFIXES:
        if blocked in path:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="API Key tidak diizinkan mengakses endpoint manajemen autentikasi/konfigurasi.",
            )

    key_hash = hash_api_key(clean_key)
    key_row = db.query(ApiKeyModel).filter(ApiKeyModel.key_hash == key_hash).first()
    if not key_row:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="API Key tidak ditemukan atau tidak valid.",
        )
    if not key_row.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="API Key sudah dinonaktifkan.",
        )
    now_utc = datetime.utcnow()
    if key_row.expires_at and key_row.expires_at < now_utc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="API Key sudah kedaluwarsa.",
        )

    # Enforce Read-Only vs Read & Write
    method = (request.method or "GET").upper()
    if key_row.access_mode != "read_write" and method not in ("GET", "HEAD", "OPTIONS"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="API Key ini hanya memiliki akses Read-Only.",
        )

    # Enforce resource scopes
    try:
        scopes = json.loads(key_row.scopes_json or '["all"]')
        if not isinstance(scopes, list):
            scopes = ["all"]
    except Exception:
        scopes = ["all"]

    if "all" not in scopes:
        # Extract resource segment after /api/
        api_idx = path.find("/api/")
        segment = path[api_idx + 5 :].split("/", 1)[0] if api_idx != -1 else ""
        required_scope = API_KEY_SCOPE_MAP.get(segment)
        if not required_scope or (required_scope not in scopes):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"API Key tidak memiliki izin scope untuk resource '{segment or path}'.",
            )

    # Update last_used_at (throttled to 5s to keep timestamp responsive without tight-loop write contention)
    if not key_row.last_used_at or (now_utc - key_row.last_used_at).total_seconds() >= 5:
        try:
            key_row.last_used_at = now_utc
            db.commit()
        except Exception:
            db.rollback()

    return UserModel(
        id=f"apikey:{key_row.id}",
        email=f"apikey-{key_row.id}@system.local",
        name=f"API Key: {key_row.name}",
        password_hash="",
        role="Admin",
        status="active",
    )


def get_password_hash(password: str) -> str:
    pwd_bytes = password.encode("utf-8")[:72]
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(pwd_bytes, salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        pwd_bytes = plain_password.encode("utf-8")[:72]
        hashed_bytes = hashed_password.encode("utf-8")
        return bcrypt.checkpw(pwd_bytes, hashed_bytes)
    except Exception:
        return False


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded_jwt


def decode_token(token: str) -> Optional[dict]:
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        return payload
    except JWTError:
        return None


def get_current_user_optional(token: Optional[str] = Depends(oauth2_scheme), db: Session = Depends(get_db)) -> Optional[UserModel]:
    if not token:
        return None
    payload = decode_token(token)
    if not payload:
        return None
    sso_grant = payload.get("sso_grant")
    if sso_grant and not verify_sso_grant_cached(sso_grant):
        return None
    user_id = payload.get("sub")
    if not user_id:
        return None
    user = db.query(UserModel).filter(UserModel.id == user_id).first()
    if not user:
        return None
    if (getattr(user, "status", None) or "active").strip().lower() != "active":
        return None
    current_tv = int(getattr(user, "token_version", 1) or 1)
    token_tv = payload.get("tv")
    try:
        if token_tv is None or int(token_tv) != current_tv:
            return None
    except (TypeError, ValueError):
        return None
    return user


def get_current_user(
    request: Request,
    token: Optional[str] = Depends(oauth2_scheme),
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
    db: Session = Depends(get_db),
) -> UserModel:
    if x_api_key:
        return _resolve_api_key_user(request, x_api_key, db)

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Autentikasi diperlukan. Silakan login terlebih dahulu atau kirim header X-API-Key.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user = get_current_user_optional(token, db)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi login tidak valid atau telah berakhir.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def require_admin(current_user: UserModel = Depends(get_current_user)) -> UserModel:
    if current_user.role not in ("Admin", "Administrator"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akses ditolak: Operasi ini membutuhkan hak akses Administrator."
        )
    return current_user


def require_admin_or_spv(current_user: UserModel = Depends(get_current_user)) -> UserModel:
    if current_user.role not in ("Admin", "SPV", "Administrator"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akses ditolak: Operasi ini membutuhkan hak akses Administrator atau SPV."
        )
    return current_user
