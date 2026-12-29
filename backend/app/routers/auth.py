from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session
from sqlalchemy import func, or_
from collections import defaultdict
from datetime import datetime
from typing import Optional
import ipaddress
import secrets
import time
import uuid
from ..config import settings
from ..database import get_db
from ..models import UserModel, EmployeeModel, ScheduleModel, ActivityLogModel
from ..schemas import LoginRequest, SsoCallbackRequest, TokenResponse, UserCreate, UserUpdate, PasswordUpdate
from ..security import (
    verify_password,
    get_password_hash,
    create_access_token,
    decode_token,
    oauth2_scheme,
    get_current_user,
    require_admin,
    require_admin_or_spv
)
from ..sso_workspace import (
    WorkspaceSsoError,
    exchange_sso_code,
    verify_sso_grant,
    revoke_sso_grant,
    pull_workspace_identities,
)

router = APIRouter(prefix="/auth", tags=["auth"])

# Lightweight in-memory sliding-window rate limiter (per worker)
_RATE_BUCKETS: dict[str, list[float]] = defaultdict(list)
_MAX_RATE_BUCKETS = 2000


def _clean_ip_candidate(raw: str) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    if val.startswith("[") and "]" in val:
        val = val[1:val.index("]")]
    elif val.count(":") == 1 and "." in val:
        val = val.split(":", 1)[0]
    return val.strip()


def _client_ip(request: Request) -> str:
    candidates: list[str] = []
    for hdr in ("cf-connecting-ip", "true-client-ip"):
        v = _clean_ip_candidate(request.headers.get(hdr) or "")
        if v:
            candidates.append(v)

    xff = (request.headers.get("x-forwarded-for") or "").strip()
    if xff:
        for part in xff.split(","):
            v = _clean_ip_candidate(part)
            if v:
                candidates.append(v)

    x_real = _clean_ip_candidate(request.headers.get("x-real-ip") or "")
    if x_real:
        candidates.append(x_real)

    if request.client and request.client.host:
        v = _clean_ip_candidate(request.client.host)
        if v:
            candidates.append(v)

    # Prefer the first public (globally routable) device IP, avoiding internal proxy/server IPs
    first_valid = ""
    for cand in candidates:
        try:
            ip_obj = ipaddress.ip_address(cand)
            if not first_valid:
                first_valid = str(ip_obj)
            if ip_obj.is_global:
                return str(ip_obj)
        except ValueError:
            continue

    return first_valid or (candidates[0] if candidates else "unknown")


def _check_rate_limit(bucket: str, key: str, max_requests: int, window_seconds: int) -> None:
    # shortcut: per-worker memory (4 workers = 4x limit), upgrade to Redis if traffic grows
    now = time.monotonic()
    cutoff = now - window_seconds
    full_key = f"{bucket}:{key}"
    if len(_RATE_BUCKETS) > _MAX_RATE_BUCKETS:
        stale = [k for k, v in _RATE_BUCKETS.items() if not v or v[-1] <= cutoff]
        for k in stale:
            del _RATE_BUCKETS[k]
    hits = [ts for ts in _RATE_BUCKETS.get(full_key, []) if ts > cutoff]
    if len(hits) >= max_requests:
        _RATE_BUCKETS[full_key] = hits
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Terlalu banyak percobaan. Silakan coba lagi dalam beberapa menit.",
        )
    hits.append(now)
    _RATE_BUCKETS[full_key] = hits


@router.post("/login", response_model=TokenResponse)
def login(req: LoginRequest, request: Request, db: Session = Depends(get_db)):
    _check_rate_limit("login", _client_ip(request), max_requests=10, window_seconds=60)
    clean_input = (req.email or "").strip()
    clean_lower = clean_input.lower()
    if not clean_input:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email atau User ID wajib diisi."
        )

    # 1. Direct email match
    user = db.query(UserModel).filter(func.lower(func.trim(UserModel.email)) == clean_lower).first()

    # 2. If not found by email, lookup via EmployeeModel (by employee_no or id)
    emp = None
    if not user:
        emp = db.query(EmployeeModel).filter(
            (func.lower(func.trim(EmployeeModel.employee_no)) == clean_lower) |
            (EmployeeModel.id == clean_input)
        ).first()

        if emp:
            if emp.email:
                user = db.query(UserModel).filter(func.lower(func.trim(UserModel.email)) == emp.email.strip().lower()).first()
            if not user:
                user = db.query(UserModel).filter(
                    (UserModel.employee_id == emp.id) |
                    (UserModel.employee_id == emp.employee_no)
                ).first()

    # 3. Direct lookup by UserModel.employee_id
    if not user:
        user = db.query(UserModel).filter(UserModel.employee_id.ilike(clean_input)).first()

    if not user or not verify_password(req.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Email / Username atau password salah."
        )

    user_status = (getattr(user, "status", None) or "active").strip().lower()
    if user_status == "pending":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun Anda sedang menunggu persetujuan (ACC) dari Admin. Silakan hubungi Admin untuk aktivasi."
        )
    if user_status != "active":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun Anda saat ini tidak aktif. Silakan hubungi Admin."
        )

    # Record real-time login timestamp & login history entry
    user.last_login = datetime.utcnow()
    db.commit()
    db.refresh(user)
    _record_login_log(db, user, request, "Password", req.client_ip)

    token = create_access_token({
        "sub": user.id,
        "email": user.email,
        "role": user.role,
        "name": user.name,
        "tv": int(getattr(user, "token_version", 1) or 1),
    })

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "role": user.role,
            "status": user.status or "active",
            "employeeId": user.employee_id,
            "lastLogin": user.last_login.isoformat() + "Z" if user.last_login else None
        }
    }


def _resolve_login_ip(request: Request, reported_client_ip: Optional[str] = None) -> str:
    server_ip = _client_ip(request)
    try:
        if ipaddress.ip_address(server_ip).is_global:
            return server_ip
    except ValueError:
        pass
    cleaned = _clean_ip_candidate(reported_client_ip or "")
    if cleaned:
        try:
            ip_obj = ipaddress.ip_address(cleaned)
            if ip_obj.is_global:
                return str(ip_obj)
        except ValueError:
            pass
    return server_ip


def _record_login_log(
    db: Session,
    user: UserModel,
    request: Request,
    method: str = "Password",
    reported_client_ip: Optional[str] = None,
) -> None:
    try:
        log = ActivityLogModel(
            user_name=user.name,
            user_role=user.role,
            action="USER_LOGIN",
            details=f"uid:{user.id} | Login via {method}",
            ip_address=_resolve_login_ip(request, reported_client_ip),
            timestamp=datetime.utcnow(),
        )
        db.add(log)
        db.commit()
    except Exception:
        db.rollback()


def _record_role_change_log(
    db: Session,
    target_user: UserModel,
    old_role: Optional[str],
    new_role: str,
    source: str,
    actor: Optional[UserModel] = None,
) -> None:
    if old_role == new_role:
        return
    try:
        actor_name = actor.name if actor else "System"
        actor_role = actor.role if actor else "System"
        log = ActivityLogModel(
            user_name=actor_name,
            user_role=actor_role,
            action="ROLE_CHANGE",
            details=(
                f"Target: {target_user.name} ({target_user.email}) | "
                f"Role: {old_role or '(new)'} -> {new_role} | Source: {source}"
            ),
            timestamp=datetime.utcnow(),
        )
        db.add(log)
    except Exception:
        pass


def _map_workspace_role(ws_user: dict, sso_role: str, existing_role: Optional[str] = None) -> str:
    ctso_role = (ws_user.get("ctsoRole") or "").strip().lower()
    if ws_user.get("isAdmin") or ctso_role == "admin":
        return "Admin"
    if ctso_role == "spv":
        return "SPV"
    if ctso_role == "staff":
        return "SPV" if sso_role == "editor" else "Employee"
    if sso_role == "editor":
        if existing_role in ("Admin", "SPV"):
            return existing_role
        return "SPV"
    return "Employee"


def _norm_spaces(val: Optional[str]) -> str:
    return " ".join((val or "").strip().split())


def _extract_ws_identity_fields(ws_user: dict) -> dict:
    person = ws_user.get("person") or {}
    return {
        "username": (ws_user.get("username") or "").strip().lower(),
        "display_name": _norm_spaces(ws_user.get("displayName")),
        "ctso_name": _norm_spaces(ws_user.get("ctsoName") or person.get("ctsoName")),
        "full_name": _norm_spaces(ws_user.get("fullName") or person.get("fullName")),
        "nickname": _norm_spaces(person.get("nickname")),
        "nik": (person.get("nik") or "").strip(),
    }


def _find_matching_employee(db: Session, ws_user: dict) -> Optional[EmployeeModel]:
    f = _extract_ws_identity_fields(ws_user)

    if f["nik"]:
        emp = db.query(EmployeeModel).filter(func.lower(func.trim(EmployeeModel.employee_no)) == f["nik"].lower()).first()
        if emp:
            return emp

    # Prioritaskan nama lengkap (fullName) lebih dulu agar validasi nama akurat
    for candidate in (f["full_name"], f["ctso_name"], f["display_name"]):
        if not candidate:
            continue
        emp = db.query(EmployeeModel).filter(func.lower(func.trim(EmployeeModel.name)) == candidate.lower()).first()
        if emp:
            return emp

    for candidate in (f["nickname"], f["ctso_name"], f["display_name"]):
        if not candidate:
            continue
        emp = db.query(EmployeeModel).filter(func.lower(func.trim(EmployeeModel.nickname)) == candidate.lower()).first()
        if emp:
            return emp

    if f["username"]:
        emp = db.query(EmployeeModel).filter(func.lower(func.trim(EmployeeModel.email)) == f["username"]).first()
        if emp:
            return emp
    return None


def _locate_user_and_emp(db: Session, ws_user: dict) -> tuple[Optional[UserModel], Optional[EmployeeModel], dict]:
    f = _extract_ws_identity_fields(ws_user)
    emp = _find_matching_employee(db, ws_user)

    email_candidates = []
    if f["username"]:
        email_candidates.append(f["username"])
        if "@" not in f["username"]:
            email_candidates.append(f"{f['username']}@workspace.ctso")

    user = None
    if email_candidates:
        user = db.query(UserModel).filter(func.lower(func.trim(UserModel.email)).in_(email_candidates)).first()

    if not user and emp:
        user = db.query(UserModel).filter(
            (UserModel.employee_id == emp.employee_no) | (UserModel.employee_id == emp.id)
        ).first()
        if not user and emp.email:
            user = db.query(UserModel).filter(func.lower(func.trim(UserModel.email)) == emp.email.strip().lower()).first()

    if not user:
        for candidate in (f["full_name"], f["ctso_name"]):
            if not candidate:
                continue
            user = db.query(UserModel).filter(func.lower(func.trim(UserModel.name)) == candidate.lower()).first()
            if user:
                break

    return user, emp, f


def _sync_single_sso_user(
    db: Session,
    ws_user: dict,
    sso_role: str,
    *,
    is_allowed: bool = True,
    touch_login: bool = False,
    create_if_missing: bool = True,
) -> tuple[Optional[UserModel], str]:
    user, emp, f = _locate_user_and_emp(db, ws_user)
    target_role = _map_workspace_role(ws_user, sso_role, user.role if user else None)
    preferred_name = f["full_name"] or f["ctso_name"] or f["display_name"] or f["username"] or "User CTSO"

    outcome = "unchanged"
    if user:
        target_status = "active" if is_allowed else "inactive"
        changed = False
        # Preserve role managed manually inside CMS; only assign mapped Workspace role on initial creation
        if (user.status or "active") != target_status:
            user.status = target_status
            changed = True
        if emp and not user.employee_id:
            user.employee_id = emp.employee_no
            changed = True
        if preferred_name and user.name != preferred_name:
            user.name = preferred_name
            changed = True
        if touch_login:
            user.last_login = datetime.utcnow()
            changed = True
        outcome = "deactivated" if not is_allowed else ("updated" if changed else "unchanged")
    elif create_if_missing and is_allowed and f["username"]:
        chosen_email = f["username"] if "@" in f["username"] else f"{f['username']}@workspace.ctso"
        if emp and emp.email and "@" not in f["username"]:
            emp_email = emp.email.strip().lower()
            taken = db.query(UserModel).filter(func.lower(func.trim(UserModel.email)) == emp_email).first()
            if not taken:
                chosen_email = emp_email
        user = UserModel(
            email=chosen_email,
            name=preferred_name,
            password_hash=get_password_hash(secrets.token_urlsafe(32)),
            role=target_role,
            status="active",
            employee_id=emp.employee_no if emp else (f["nik"] or None),
            last_login=datetime.utcnow() if touch_login else None,
        )
        db.add(user)
        _record_role_change_log(db, user, None, target_role, "SSO Initial Provision")
        if emp and emp.role != target_role:
            emp.role = target_role
        outcome = "created"

    return user, outcome


def _resolve_or_provision_sso_user(db: Session, ws_user: dict, sso_role: str) -> UserModel:
    user, _ = _sync_single_sso_user(db, ws_user, sso_role, is_allowed=True, touch_login=True, create_if_missing=True)
    db.commit()
    db.refresh(user)
    return user


def sync_workspace_identities(db: Session) -> dict:
    """Pull /api/directory/identities (v5.2) and align CMS users/roles/status."""
    data = pull_workspace_identities()
    people = data.get("people") or []
    counts = {"total": len(people), "created": 0, "updated": 0, "deactivated": 0, "unchanged": 0}

    for p in people:
        username = (p.get("username") or "").strip().lower()
        if not username:
            continue
        role_key = (p.get("role") or "staff").strip().lower()
        perm = (p.get("permission") or "read").strip().lower()
        is_allowed = bool(p.get("active")) and bool(p.get("hasAccount")) and (role_key == "admin" or perm != "none")
        ws_user = {
            "username": username,
            "fullName": p.get("fullName"),
            "ctsoName": p.get("ctsoName"),
            "displayName": p.get("fullName") or p.get("ctsoName") or username,
            "ctsoRole": role_key,
            "isAdmin": role_key == "admin",
            "person": {
                "fullName": p.get("fullName"),
                "ctsoName": p.get("ctsoName"),
            },
        }
        _, outcome = _sync_single_sso_user(
            db,
            ws_user,
            perm,
            is_allowed=is_allowed,
            touch_login=False,
            create_if_missing=is_allowed,
        )
        counts[outcome] = counts.get(outcome, 0) + 1

    db.commit()
    return counts


@router.get("/sso/config")
def get_sso_config():
    public_base = settings.WORKSPACE_PUBLIC_URL.strip().rstrip("/")
    return {
        "enabled": settings.sso_enabled,
        "app": settings.SSO_APP,
        "authorizeUrl": f"{public_base}/sso/authorize?app={settings.SSO_APP}",
    }


@router.post("/sso/callback")
def sso_callback(req: SsoCallbackRequest, request: Request, db: Session = Depends(get_db)):
    if not settings.sso_enabled:
        raise HTTPException(status_code=503, detail="SSO CTSO WorkSpace belum dikonfigurasi di server.")
    code = (req.code or "").strip()
    if not code:
        raise HTTPException(status_code=400, detail="Kode login SSO tidak ditemukan.")

    try:
        data = exchange_sso_code(code)
    except WorkspaceSsoError as e:
        code_status = 401 if e.status_code == 401 else (503 if e.status_code >= 500 else 400)
        raise HTTPException(status_code=code_status, detail=e.message)

    ws_user = data.get("user") or {}
    sso_role = data.get("role") or (ws_user.get("apps") or {}).get(settings.SSO_APP) or "none"
    if sso_role == "none" and not ws_user.get("isAdmin"):
        raise HTTPException(status_code=403, detail="Akun Anda belum memiliki akses ke aplikasi CMS di CTSO WorkSpace.")

    grant = data.get("grant")
    if not grant:
        raise HTTPException(status_code=502, detail="Respons grant SSO dari CTSO WorkSpace tidak valid.")

    user = _resolve_or_provision_sso_user(db, ws_user, sso_role)
    _record_login_log(db, user, request, "SSO", req.client_ip)
    token = create_access_token({
        "sub": user.id,
        "email": user.email,
        "role": user.role,
        "name": user.name,
        "sso_grant": grant,
        "tv": int(getattr(user, "token_version", 1) or 1),
    })

    return {
        "access_token": token,
        "token_type": "bearer",
        "sso": True,
        "user": {
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "role": user.role,
            "status": user.status or "active",
            "employeeId": user.employee_id,
            "lastLogin": user.last_login.isoformat() + "Z" if user.last_login else None,
            "ctsoName": ws_user.get("ctsoName"),
        },
    }


@router.get("/me/login-history")
def get_my_login_history(
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user),
):
    rows = (
        db.query(ActivityLogModel)
        .filter(
            ActivityLogModel.action == "USER_LOGIN",
            or_(
                ActivityLogModel.details.like(f"uid:{current_user.id} |%"),
                func.lower(func.trim(ActivityLogModel.user_name)) == (current_user.name or "").strip().lower(),
            ),
        )
        .order_by(ActivityLogModel.timestamp.desc())
        .limit(10)
        .all()
    )
    items = [
        {
            "id": r.id,
            "timestamp": (r.timestamp.isoformat() + "Z") if r.timestamp else None,
            "ipAddress": r.ip_address or "-",
            "method": "SSO" if "SSO" in (r.details or "") else "Password",
        }
        for r in rows
    ]
    return {"success": True, "items": items}


@router.post("/sso/verify")
def sso_verify(
    token: Optional[str] = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user),
):
    payload = decode_token(token) if token else None
    grant = (payload or {}).get("sso_grant")
    if not grant:
        return {"ok": True, "sso": False, "role": current_user.role}

    try:
        data = verify_sso_grant(grant)
    except WorkspaceSsoError as e:
        if e.status_code in (401, 403) or e.ended:
            raise HTTPException(status_code=401, detail="Sesi CTSO WorkSpace telah berakhir.", headers={"WWW-Authenticate": "Bearer"})
        return {"ok": True, "sso": True, "degraded": True, "role": current_user.role}

    ws_user = data.get("user") or {}
    sso_role = data.get("role") or (ws_user.get("apps") or {}).get(settings.SSO_APP) or "none"
    if sso_role == "none" and not ws_user.get("isAdmin"):
        raise HTTPException(status_code=401, detail="Akses CMS di CTSO WorkSpace dicabut.", headers={"WWW-Authenticate": "Bearer"})

    # Preserve CMS-managed role during periodic SSO session verification
    return {
        "ok": True,
        "sso": True,
        "role": current_user.role,
        "user": {
            "id": current_user.id,
            "email": current_user.email,
            "name": current_user.name,
            "role": current_user.role,
            "status": current_user.status or "active",
            "employeeId": current_user.employee_id,
        },
    }


@router.post("/logout")
def logout_session(
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user),
):
    db_user = db.query(UserModel).filter(UserModel.id == current_user.id).first()
    if db_user:
        db_user.token_version = int(getattr(db_user, "token_version", 1) or 1) + 1
        db.commit()
    return {"success": True}


@router.post("/sso/logout")
def sso_logout(
    token: Optional[str] = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
):
    payload = decode_token(token) if token else None
    grant = (payload or {}).get("sso_grant")
    if grant:
        revoke_sso_grant(grant)
    user_id = (payload or {}).get("sub")
    token_tv = (payload or {}).get("tv")
    if user_id and token_tv is not None:
        db_user = db.query(UserModel).filter(UserModel.id == user_id).first()
        if db_user:
            current_tv = int(getattr(db_user, "token_version", 1) or 1)
            try:
                if int(token_tv) == current_tv:
                    db_user.token_version = current_tv + 1
                    db.commit()
            except (TypeError, ValueError):
                pass
    return {"ok": True}


@router.post("/sso/sync-identities")
def trigger_sso_identity_sync(
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(require_admin_or_spv),
):
    if not settings.sso_enabled:
        raise HTTPException(status_code=503, detail="SSO CTSO WorkSpace belum dikonfigurasi di server.")
    try:
        counts = sync_workspace_identities(db)
        return {"success": True, **counts}
    except WorkspaceSsoError as e:
        code_status = 401 if e.status_code == 401 else (503 if e.status_code >= 500 else 400)
        raise HTTPException(status_code=code_status, detail=e.message)

@router.get("/users")
def get_users(db: Session = Depends(get_db), current_user: UserModel = Depends(get_current_user)):
    users = db.query(UserModel).all()
    return [
        {
            "id": u.id,
            "email": u.email,
            "name": u.name,
            "role": u.role,
            "status": getattr(u, "status", None) or "active",
            "employeeId": u.employee_id,
            "lastLogin": u.last_login.isoformat() + "Z" if u.last_login else None,
            "createdAt": u.created_at.isoformat() if u.created_at else None
        }
        for u in users
    ]

@router.post("/register")
def register(req: UserCreate, request: Request, db: Session = Depends(get_db)):
    _check_rate_limit("register", _client_ip(request), max_requests=5, window_seconds=300)
    clean_email = (req.email or "").strip().lower()
    clean_name = (req.name or "").strip()
    clean_name_lower = clean_name.lower()

    if not clean_email or not clean_name:
        raise HTTPException(status_code=400, detail="Nama lengkap dan email wajib diisi.")

    if not req.password or len(req.password) < 8:
        raise HTTPException(status_code=400, detail="Kata sandi minimal 8 karakter.")

    # Check duplicate email in users and employees
    if db.query(UserModel).filter(func.lower(func.trim(UserModel.email)) == clean_email).first():
        raise HTTPException(status_code=400, detail="Email sudah terdaftar. Tidak boleh menggunakan email yang sama.")
    if db.query(EmployeeModel).filter(func.lower(func.trim(EmployeeModel.email)) == clean_email).first():
        raise HTTPException(status_code=400, detail="Email sudah digunakan pada data employee lain.")

    # Check duplicate name in users and employees
    if db.query(UserModel).filter(func.lower(func.trim(UserModel.name)) == clean_name_lower).first():
        raise HTTPException(status_code=400, detail="Nama sudah terdaftar. Tidak boleh menggunakan nama employee yang sama.")
    if db.query(EmployeeModel).filter(func.lower(func.trim(EmployeeModel.name)) == clean_name_lower).first():
        raise HTTPException(status_code=400, detail="Nama employee sudah terdaftar. Tidak boleh menggunakan nama yang sama.")

    emp_no = (req.employee_id or "").strip() or f"CTSO-{uuid.uuid4().hex[:4].upper()}"
    clean_nickname = (req.nickname or "").strip() or None
    clean_gender = "female" if (req.gender or "").strip().lower() == "female" else "male"
    clean_religion = (req.religion or "").strip() or None

    # Check duplicate employee_no
    if db.query(EmployeeModel).filter(func.lower(func.trim(EmployeeModel.employee_no)) == emp_no.lower()).first():
        raise HTTPException(status_code=400, detail="ID Employee sudah terdaftar. Gunakan ID Employee lain.")
    if db.query(UserModel).filter(func.lower(func.trim(UserModel.employee_id)) == emp_no.lower()).first():
        raise HTTPException(status_code=400, detail="ID Employee sudah digunakan pada akun lain.")

    # Public self-registration defaults: level = Training, role = Employee
    safe_role = "Employee"
    safe_level = "Training"

    from .api_router import pick_next_avatar_color

    emp = EmployeeModel(
        employee_no=emp_no,
        name=clean_name,
        nickname=clean_nickname,
        gender=clean_gender,
        religion=clean_religion,
        role=safe_role,
        level=safe_level,
        status="inactive",
        default_location="Badung",
        email=clean_email,
        avatar_color=pick_next_avatar_color(db),
    )
    db.add(emp)
    db.commit()
    db.refresh(emp)

    user = UserModel(
        email=clean_email,
        name=clean_name,
        password_hash=get_password_hash(req.password),
        role=safe_role,
        status="pending",
        employee_id=emp.employee_no
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    return {
        "success": True,
        "pendingApproval": True,
        "message": "Pendaftaran berhasil! Akun Anda menunggu persetujuan (ACC) dari Admin sebelum dapat login.",
        "user": {
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "role": user.role,
            "status": user.status,
            "employeeId": user.employee_id
        }
    }

@router.post("/users")
def create_user_by_admin(
    req: UserCreate,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user)
):
    if current_user.role not in ("Admin", "SPV", "Administrator"):
        raise HTTPException(status_code=403, detail="Tidak memiliki hak akses.")

    is_admin = current_user.role in ("Admin", "Administrator")
    requested_role = req.role or "Employee"
    if not is_admin and requested_role in ("Admin", "Administrator"):
        raise HTTPException(status_code=403, detail="Hanya Administrator yang dapat menetapkan role Admin.")

    clean_email = req.email.strip().lower()
    clean_name = req.name.strip()
    clean_emp_id = (req.employee_id or "").strip()

    existing = db.query(UserModel).filter(func.lower(func.trim(UserModel.email)) == clean_email).first()
    if not existing and clean_emp_id:
        existing = db.query(UserModel).filter(func.lower(func.trim(UserModel.employee_id)) == clean_emp_id.lower()).first()
    if not existing and clean_name:
        existing = db.query(UserModel).filter(func.lower(func.trim(UserModel.name)) == clean_name.lower()).first()
    if existing:
        if not is_admin and existing.role in ("Admin", "Administrator"):
            raise HTTPException(status_code=403, detail="Tidak memiliki izin untuk mengubah akun Administrator.")
        old_role = existing.role
        new_role = requested_role or existing.role
        existing.name = clean_name
        existing.email = clean_email
        existing.role = new_role
        if old_role != new_role:
            _record_role_change_log(db, existing, old_role, new_role, "Admin Create/Upsert User", current_user)
        if req.status in ("active", "inactive", "pending"):
            existing.status = req.status
        if clean_emp_id:
            existing.employee_id = clean_emp_id
        if req.password:
            if len(req.password) < 8:
                raise HTTPException(status_code=400, detail="Kata sandi minimal 8 karakter.")
            existing.password_hash = get_password_hash(req.password)
        db.commit()
        db.refresh(existing)
        return {
            "success": True,
            "user": {
                "id": existing.id,
                "email": existing.email,
                "name": existing.name,
                "role": existing.role,
                "employeeId": existing.employee_id
            }
        }

    if not req.password or len(req.password) < 8:
        raise HTTPException(status_code=400, detail="Kata sandi minimal 8 karakter.")

    resolved_status = req.status if req.status in ("active", "inactive", "pending") else "active"

    user = UserModel(
        email=clean_email,
        name=clean_name,
        password_hash=get_password_hash(req.password),
        role=requested_role,
        status=resolved_status,
        employee_id=clean_emp_id or None
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    return {
        "success": True,
        "user": {
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "role": user.role,
            "status": user.status or "active",
            "employeeId": user.employee_id
        }
    }

@router.put("/users/{user_id}")
def update_user_by_admin(
    user_id: str,
    req: UserUpdate,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(require_admin)
):
    user = db.query(UserModel).filter(UserModel.id == user_id).first()
    clean_email = (req.email or "").strip().lower()
    clean_emp_id = (req.employee_id or "").strip()
    clean_name = (req.name or "").strip()

    if not user and clean_email:
        user = db.query(UserModel).filter(func.lower(func.trim(UserModel.email)) == clean_email).first()
    if not user and clean_emp_id:
        user = db.query(UserModel).filter(func.lower(func.trim(UserModel.employee_id)) == clean_emp_id.lower()).first()
    if not user:
        raise HTTPException(status_code=404, detail="User tidak ditemukan.")

    prev_email = (user.email or "").strip().lower()
    prev_emp_id = (user.employee_id or "").strip()
    prev_name = (user.name or "").strip()

    if clean_email and clean_email != prev_email:
        dup = db.query(UserModel).filter(
            UserModel.id != user.id,
            func.lower(func.trim(UserModel.email)) == clean_email
        ).first()
        if dup:
            raise HTTPException(status_code=400, detail="Email sudah digunakan oleh akun lain.")
        user.email = clean_email

    if clean_name:
        user.name = clean_name
    if req.role in ("Admin", "SPV", "Employee"):
        old_role = user.role
        user.role = req.role
        if old_role != req.role:
            _record_role_change_log(db, user, old_role, req.role, "Admin Update User", current_user)
    if req.status in ("active", "inactive", "pending"):
        user.status = req.status
    if clean_emp_id:
        user.employee_id = clean_emp_id

    # Cascade all shared fields back to the linked EmployeeModel
    linked_emp = None
    if prev_email:
        linked_emp = db.query(EmployeeModel).filter(func.lower(func.trim(EmployeeModel.email)) == prev_email).first()
    if not linked_emp and prev_emp_id:
        linked_emp = db.query(EmployeeModel).filter(func.lower(func.trim(EmployeeModel.employee_no)) == prev_emp_id.lower()).first()
    if not linked_emp and prev_name:
        linked_emp = db.query(EmployeeModel).filter(func.lower(func.trim(EmployeeModel.name)) == prev_name.lower()).first()

    if linked_emp:
        if clean_name:
            linked_emp.name = clean_name
        if clean_email:
            dup_e_email = db.query(EmployeeModel).filter(
                EmployeeModel.id != linked_emp.id,
                func.lower(func.trim(EmployeeModel.email)) == clean_email
            ).first()
            if not dup_e_email:
                linked_emp.email = clean_email
        if clean_emp_id:
            dup_e_no = db.query(EmployeeModel).filter(
                EmployeeModel.id != linked_emp.id,
                func.lower(func.trim(EmployeeModel.employee_no)) == clean_emp_id.lower()
            ).first()
            if not dup_e_no:
                linked_emp.employee_no = clean_emp_id
        if req.role in ("Admin", "SPV", "Employee"):
            linked_emp.role = req.role
        if req.status in ("active", "inactive", "pending"):
            linked_emp.status = "active" if req.status == "active" else "inactive"

    db.commit()
    db.refresh(user)
    return {
        "success": True,
        "user": {
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "role": user.role,
            "status": user.status or "active",
            "employeeId": user.employee_id
        }
    }

@router.put("/profile")
def update_own_profile(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(require_admin)
):
    new_name = (payload.get("name") or "").strip()
    new_email = (payload.get("email") or "").strip().lower()

    if not new_name or not new_email:
        raise HTTPException(status_code=400, detail="Nama dan email wajib diisi.")

    user = db.query(UserModel).filter(UserModel.id == current_user.id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Akun pengguna tidak ditemukan.")

    if new_email != (user.email or "").strip().lower():
        conflict = db.query(UserModel).filter(
            func.lower(func.trim(UserModel.email)) == new_email,
            UserModel.id != user.id
        ).first()
        if conflict:
            raise HTTPException(status_code=400, detail="Email sudah digunakan akun lain.")
        user.email = new_email

    user.name = new_name

    if user.employee_id:
        emp = db.query(EmployeeModel).filter(
            (EmployeeModel.id == user.employee_id) |
            (EmployeeModel.employee_no == user.employee_id)
        ).first()
        if emp:
            emp.name = new_name
            emp.email = new_email

    db.commit()
    db.refresh(user)
    return {
        "success": True,
        "message": "Profil Anda berhasil diperbarui.",
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email
        }
    }

@router.put("/change-password")
def change_own_password(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user)
):
    current_password = (payload.get("current_password") or payload.get("currentPassword") or "")
    new_password = (payload.get("new_password") or payload.get("newPassword") or "")

    if not current_password:
        raise HTTPException(status_code=400, detail="Masukkan password saat ini.")
    if not new_password or len(new_password) < 8:
        raise HTTPException(status_code=400, detail="Password baru minimal 8 karakter.")

    user = db.query(UserModel).filter(UserModel.id == current_user.id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Akun pengguna tidak ditemukan.")

    if not verify_password(current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Password saat ini tidak sesuai.")

    user.password_hash = get_password_hash(new_password)
    user.token_version = int(getattr(user, "token_version", 1) or 1) + 1
    db.commit()
    db.refresh(user)

    new_token = create_access_token({
        "sub": user.id,
        "email": user.email,
        "role": user.role,
        "name": user.name,
        "tv": int(user.token_version or 1),
    })
    return {
        "success": True,
        "access_token": new_token,
        "message": "Password berhasil diubah. Silakan gunakan password baru saat login berikutnya."
    }

@router.put("/users/{user_id}/password")
def update_user_password(
    user_id: str,
    req: PasswordUpdate,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user)
):
    is_admin = current_user.role in ("Admin", "Administrator")
    if not is_admin and current_user.id != user_id:
        raise HTTPException(status_code=403, detail="Tidak memiliki izin untuk mengubah password pengguna ini.")
    if not req.new_password or len(req.new_password) < 8:
        raise HTTPException(status_code=400, detail="Kata sandi baru minimal 8 karakter.")

    user = db.query(UserModel).filter(UserModel.id == user_id).first()
    clean_email = (req.email or "").strip().lower()
    clean_emp_id = (req.employee_id or "").strip()
    clean_name = (req.name or "").strip()
    if not user and clean_email:
        user = db.query(UserModel).filter(func.lower(func.trim(UserModel.email)) == clean_email).first()
    if not user and clean_emp_id:
        user = db.query(UserModel).filter(func.lower(func.trim(UserModel.employee_id)) == clean_emp_id.lower()).first()
    if not user and clean_name:
        user = db.query(UserModel).filter(func.lower(func.trim(UserModel.name)) == clean_name.lower()).first()

    if not user:
        if is_admin and clean_email:
            safe_role = req.role if req.role in ("Admin", "SPV", "Employee") else "Employee"
            user = UserModel(
                email=clean_email,
                name=(req.name or clean_email.split("@")[0]).strip(),
                password_hash=get_password_hash(req.new_password),
                role=safe_role,
                employee_id=req.employee_id
            )
            db.add(user)
            db.commit()
            db.refresh(user)
            return {
                "success": True,
                "message": "Akun dibuat dan password berhasil disimpan.",
                "user": {"id": user.id, "email": user.email}
            }
        raise HTTPException(status_code=404, detail="User tidak ditemukan di database server.")

    user.password_hash = get_password_hash(req.new_password)
    user.token_version = int(getattr(user, "token_version", 1) or 1) + 1
    db.commit()
    return {
        "success": True,
        "message": "Password berhasil diperbarui.",
        "user": {"id": user.id, "email": user.email}
    }

@router.delete("/users/{user_id}")
def delete_user(user_id: str, db: Session = Depends(get_db), admin: UserModel = Depends(require_admin)):
    user = db.query(UserModel).filter(UserModel.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User tidak ditemukan.")
    if user.id == admin.id:
        raise HTTPException(status_code=400, detail="Akun yang sedang aktif login tidak dapat dihapus.")

    emp_filters = []
    uid_ref = (user.employee_id or "").strip().lower()
    u_email = (user.email or "").strip().lower()
    u_name = (user.name or "").strip().lower()
    if uid_ref:
        emp_filters.append(func.lower(func.trim(EmployeeModel.id)) == uid_ref)
        emp_filters.append(func.lower(func.trim(EmployeeModel.employee_no)) == uid_ref)
    if u_email:
        emp_filters.append(func.lower(func.trim(EmployeeModel.email)) == u_email)
    if u_name:
        emp_filters.append(func.lower(func.trim(EmployeeModel.name)) == u_name)

    linked_emps = db.query(EmployeeModel).filter(or_(*emp_filters)).all() if emp_filters else []
    for le in linked_emps:
        id_refs = [x for x in (le.id, le.employee_no) if x]
        if id_refs:
            db.query(ScheduleModel).filter(
                (ScheduleModel.employee_id.in_(id_refs)) |
                (ScheduleModel.employee_code.in_(id_refs))
            ).delete(synchronize_session=False)
        db.delete(le)

    db.delete(user)
    db.commit()
    return {"success": True}
