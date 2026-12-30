from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from sqlalchemy import func, or_
from typing import Optional
from urllib.parse import urlparse
from datetime import datetime, timedelta, timezone
import hashlib
from ..database import get_db
from ..models import (
    EmployeeModel, ShiftModel, JobdeskModel, ScheduleModel,
    ScheduleHistoryModel, RosterRequestModel, LeaveModel,
    AnnouncementModel, ActivityLogModel, HolidayModel, PermissionModel, UserModel, ApiKeyModel
)
from ..security import get_current_user, require_admin, require_admin_or_spv, generate_api_key
from ..web_push import get_or_create_vapid_keys, upsert_subscription, remove_subscription, send_web_push
from ..schemas import (
    EmployeeCreate, EmployeeUpdate,
    ShiftCreate, ShiftUpdate,
    JobdeskCreate, JobdeskUpdate,
    ScheduleCreate, ScheduleUpdate, BulkScheduleCreate,
    RosterRequestCreate, LeaveCreate,
    AnnouncementCreate, AnnouncementUpdate, ActivityLogCreate, HolidayCreate
)

import re
import json

router = APIRouter(dependencies=[Depends(get_current_user)])
public_router = APIRouter()

MAX_LOG_ROWS = 1000
RETENTION_YEARS = 2
_ISO_DATE_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})")


def _prune_oldest_rows(db: Session, model, order_col, max_rows: int = MAX_LOG_ROWS):
    """Keep only the newest `max_rows` records and delete any older ones."""
    try:
        total = db.query(func.count(model.id)).scalar() or 0
        if total > max_rows:
            cutoff_rows = (
                db.query(model.id)
                .order_by(order_col.desc())
                .offset(max_rows)
                .all()
            )
            old_ids = [row[0] for row in cutoff_rows]
            if old_ids:
                db.query(model).filter(model.id.in_(old_ids)).delete(synchronize_session=False)
                db.commit()
    except Exception:
        db.rollback()


def _two_year_cutoff_wita(years: int = RETENTION_YEARS) -> tuple[str, datetime]:
    """Return (cutoff_iso_date, cutoff_utc_naive) representing `years` calendar years ago in WITA."""
    now_utc = datetime.utcnow()
    now_wita = now_utc + timedelta(hours=8)
    try:
        cutoff_wita = now_wita.replace(year=now_wita.year - years, hour=0, minute=0, second=0, microsecond=0)
    except ValueError:
        cutoff_wita = now_wita.replace(year=now_wita.year - years, month=2, day=28, hour=0, minute=0, second=0, microsecond=0)
    return cutoff_wita.strftime("%Y-%m-%d"), cutoff_wita - timedelta(hours=8)


def _extract_iso_date(value) -> Optional[str]:
    if value is None:
        return None
    m = _ISO_DATE_RE.match(str(value).strip())
    return m.group(1) if m else None


def _is_within_retention(date_val, cutoff_iso: str) -> bool:
    iso = _extract_iso_date(date_val)
    if iso and iso < cutoff_iso:
        return False
    return True


def _filter_gsheets_payload_retention(payload: dict, cutoff_iso: str) -> dict:
    """Drop time-series rows older than cutoff_iso from a Google Sheets backup payload."""
    out = dict(payload)
    out["retentionYears"] = RETENTION_YEARS
    out["retentionCutoffDate"] = cutoff_iso

    if isinstance(payload.get("schedules"), list):
        out["schedules"] = [
            row for row in payload["schedules"]
            if not (isinstance(row, list) and len(row) > 1) or _is_within_retention(row[1], cutoff_iso)
        ]

    if isinstance(payload.get("requests"), list):
        filtered_reqs = []
        for row in payload["requests"]:
            if not isinstance(row, list):
                filtered_reqs.append(row)
                continue
            primary = row[7] if len(row) > 7 and str(row[7] or "").strip() else (row[6] if len(row) > 6 else "")
            swap_d = row[9] if len(row) > 9 else ""
            if _is_within_retention(primary, cutoff_iso) or (
                str(swap_d or "").strip() and _is_within_retention(swap_d, cutoff_iso)
            ):
                filtered_reqs.append(row)
        out["requests"] = filtered_reqs

    if isinstance(payload.get("leaves"), list):
        filtered_leaves = []
        for row in payload["leaves"]:
            if not isinstance(row, list):
                filtered_leaves.append(row)
                continue
            eff = row[5] if len(row) > 5 and str(row[5] or "").strip() else (row[4] if len(row) > 4 else "")
            if _is_within_retention(eff, cutoff_iso):
                filtered_leaves.append(row)
        out["leaves"] = filtered_leaves

    if isinstance(payload.get("announcements"), list):
        out["announcements"] = [
            row for row in payload["announcements"]
            if not (isinstance(row, list) and len(row) > 6) or _is_within_retention(row[6], cutoff_iso)
        ]

    if isinstance(payload.get("holidays"), list):
        out["holidays"] = [
            row for row in payload["holidays"]
            if not (isinstance(row, list) and len(row) > 0) or _is_within_retention(row[0], cutoff_iso)
        ]

    return out


def purge_expired_operational_data(
    db: Session,
    actor_name: str = "System",
    actor_role: str = "System",
    log_if_deleted: bool = True,
) -> dict:
    """Delete operational/historical records older than RETENTION_YEARS. Master tables are untouched."""
    cutoff_iso, cutoff_utc = _two_year_cutoff_wita(RETENTION_YEARS)
    counts: dict[str, int] = {}
    try:
        counts["schedules"] = (
            db.query(ScheduleModel)
            .filter(func.length(ScheduleModel.date) == 10, ScheduleModel.date < cutoff_iso)
            .delete(synchronize_session=False)
        )

        req_eff_end = func.coalesce(func.nullif(RosterRequestModel.end_date, ""), RosterRequestModel.work_date)
        counts["requests"] = (
            db.query(RosterRequestModel)
            .filter(
                func.length(req_eff_end) == 10,
                req_eff_end < cutoff_iso,
                or_(
                    RosterRequestModel.swap_date.is_(None),
                    RosterRequestModel.swap_date == "",
                    (func.length(RosterRequestModel.swap_date) == 10) & (RosterRequestModel.swap_date < cutoff_iso),
                ),
            )
            .delete(synchronize_session=False)
        )

        leave_eff_end = func.coalesce(func.nullif(LeaveModel.end_date, ""), LeaveModel.start_date)
        counts["leaves"] = (
            db.query(LeaveModel)
            .filter(func.length(leave_eff_end) == 10, leave_eff_end < cutoff_iso)
            .delete(synchronize_session=False)
        )

        counts["holidays"] = (
            db.query(HolidayModel)
            .filter(func.length(HolidayModel.date) == 10, HolidayModel.date < cutoff_iso)
            .delete(synchronize_session=False)
        )

        counts["announcements"] = (
            db.query(AnnouncementModel)
            .filter(AnnouncementModel.created_at.isnot(None), AnnouncementModel.created_at < cutoff_utc)
            .delete(synchronize_session=False)
        )

        counts["schedule_histories"] = (
            db.query(ScheduleHistoryModel)
            .filter(ScheduleHistoryModel.timestamp.isnot(None), ScheduleHistoryModel.timestamp < cutoff_utc)
            .delete(synchronize_session=False)
        )

        counts["activity_logs"] = (
            db.query(ActivityLogModel)
            .filter(ActivityLogModel.timestamp.isnot(None), ActivityLogModel.timestamp < cutoff_utc)
            .delete(synchronize_session=False)
        )

        total_deleted = sum(counts.values())
        db.commit()

        if total_deleted > 0 and log_if_deleted:
            summary = ", ".join(f"{k}={v}" for k, v in counts.items() if v > 0)
            db.add(ActivityLogModel(
                user_name=actor_name,
                user_role=actor_role,
                action="RETENTION_PURGE",
                details=f"Auto-delete data > {RETENTION_YEARS} tahun (sebelum {cutoff_iso}): {summary}",
                ip_address="server",
                timestamp=datetime.utcnow(),
            ))
            db.commit()

        return {
            "cutoffDate": cutoff_iso,
            "retentionYears": RETENTION_YEARS,
            "deleted": counts,
            "totalDeleted": total_deleted,
        }
    except Exception:
        db.rollback()
        raise


def _parse_json_safe(raw: Optional[str]):
    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        return None


def _serialize_schedule_history(h: ScheduleHistoryModel) -> dict:
    meta = _parse_json_safe(h.reason)
    if not isinstance(meta, dict):
        meta = {}
    ts_ms = int(h.timestamp.timestamp() * 1000) if h.timestamp else 0
    return {
        "id": h.id,
        "assignmentId": h.schedule_id,
        "employeeId": meta.get("employeeId") or "",
        "employeeName": h.employee_name,
        "workDate": h.date,
        "action": h.action_type,
        "beforeData": _parse_json_safe(h.old_value),
        "afterData": _parse_json_safe(h.new_value),
        "changedByUserId": meta.get("changedByUserId") or "srv",
        "changedByName": h.modified_by,
        "changedAt": meta.get("changedAt") or (h.timestamp.isoformat() if h.timestamp else ""),
        "timestamp": meta.get("timestamp") or ts_ms,
    }

_TELEGRAM_TOKEN_REGEX = re.compile(r"^[0-9]{6,15}:[A-Za-z0-9_-]{20,64}$")
_ALLOWED_GSHEETS_HOSTS = {"script.google.com", "script.googleusercontent.com"}

AVATAR_PALETTE = [
    "#2563EB", "#DC2626", "#059669", "#7C3AED", "#EA580C", "#0891B2",
    "#DB2777", "#4F46E5", "#65A30D", "#0D9488", "#9333EA", "#B45309",
    "#1D4ED8", "#BE123C", "#15803D", "#6D28D9", "#C2410C", "#0E7490",
    "#A21CAF", "#334155", "#047857", "#4338CA", "#9F1239", "#0369A1",
]
_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def _normalize_avatar_color(val: Optional[str]) -> Optional[str]:
    clean = str(val or "").strip()
    return clean.upper() if _HEX_COLOR_RE.match(clean) else None


def pick_next_avatar_color(db: Session, requested: Optional[str] = None) -> str:
    norm = _normalize_avatar_color(requested)
    if norm:
        return norm
    counts = {c: 0 for c in AVATAR_PALETTE}
    for (raw,) in db.query(EmployeeModel.avatar_color).all():
        nc = _normalize_avatar_color(raw)
        if nc in counts:
            counts[nc] += 1
    return min(AVATAR_PALETTE, key=lambda c: counts[c])


def _natural_code_key(code: str):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", (code or "").strip())]

# ==========================================
# EMPLOYEES
# ==========================================
@router.get("/employees")
def get_employees(db: Session = Depends(get_db)):
    items = db.query(EmployeeModel).all()
    return [
        {
            "id": e.id,
            "employeeNo": e.employee_no,
            "name": e.name,
            "nickname": e.nickname or "",
            "gender": e.gender or "male",
            "religion": e.religion or "",
            "role": e.role,
            "level": e.level or "Junior",
            "status": e.status,
            "defaultLocation": e.default_location,
            "email": e.email,
            "avatarColor": e.avatar_color or ""
        }
        for e in items
    ]

@router.post("/employees")
def create_employee(
    req: EmployeeCreate,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    clean_no = (req.employee_no or "").strip()
    clean_name = (req.name or "").strip()
    clean_nickname = (req.nickname or "").strip() or None
    clean_email = (req.email or "").strip().lower() if req.email else ""

    if db.query(EmployeeModel).filter(EmployeeModel.employee_no == clean_no).first():
        raise HTTPException(status_code=400, detail="Nomor Induk Karyawan sudah digunakan.")

    if clean_name and db.query(EmployeeModel).filter(EmployeeModel.name.ilike(clean_name)).first():
        raise HTTPException(status_code=400, detail="Nama employee sudah terdaftar. Tidak boleh menggunakan nama yang sama.")

    if clean_email and db.query(EmployeeModel).filter(EmployeeModel.email.ilike(clean_email)).first():
        raise HTTPException(status_code=400, detail="Email sudah terdaftar. Tidak boleh menggunakan email yang sama.")

    data = req.dict()
    data["employee_no"] = clean_no
    data["name"] = clean_name
    data["nickname"] = clean_nickname
    data["gender"] = (req.gender or "male").strip().lower() if req.gender else "male"
    data["religion"] = (req.religion or "").strip() or None
    if clean_email:
        data["email"] = clean_email
    data["avatar_color"] = pick_next_avatar_color(db, req.avatar_color)
    emp = EmployeeModel(**data)
    db.add(emp)
    db.commit()
    db.refresh(emp)
    return {"success": True, "data": emp}

@router.put("/employees/{emp_id}")
def update_employee(
    emp_id: str,
    req: EmployeeUpdate,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(require_admin_or_spv)
):
    emp = db.query(EmployeeModel).filter(EmployeeModel.id == emp_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Karyawan tidak ditemukan.")

    updates = req.dict(exclude_unset=True)
    prev_email = (emp.email or "").strip().lower()
    prev_emp_no = (emp.employee_no or "").strip()
    prev_name = (emp.name or "").strip()

    if "employee_no" in updates and updates["employee_no"]:
        clean_no = updates["employee_no"].strip()
        dup_no = db.query(EmployeeModel).filter(
            EmployeeModel.id != emp_id,
            func.lower(func.trim(EmployeeModel.employee_no)) == clean_no.lower()
        ).first()
        if dup_no:
            raise HTTPException(status_code=400, detail="Employee ID sudah digunakan oleh karyawan lain.")
        updates["employee_no"] = clean_no

    if "nickname" in updates:
        updates["nickname"] = (updates["nickname"] or "").strip() or None
    if "name" in updates and updates["name"]:
        clean_name = updates["name"].strip()
        dup_name = db.query(EmployeeModel).filter(
            EmployeeModel.id != emp_id,
            EmployeeModel.name.ilike(clean_name)
        ).first()
        if dup_name:
            raise HTTPException(status_code=400, detail="Nama employee sudah digunakan oleh karyawan lain.")
        updates["name"] = clean_name

    if "email" in updates and updates["email"]:
        clean_email = updates["email"].strip().lower()
        dup_email = db.query(EmployeeModel).filter(
            EmployeeModel.id != emp_id,
            EmployeeModel.email.ilike(clean_email)
        ).first()
        if dup_email:
            raise HTTPException(status_code=400, detail="Email sudah digunakan oleh karyawan lain.")
        updates["email"] = clean_email

    if "avatar_color" in updates:
        norm_color = _normalize_avatar_color(updates["avatar_color"])
        if norm_color:
            updates["avatar_color"] = norm_color
        else:
            updates["avatar_color"] = emp.avatar_color or pick_next_avatar_color(db)

    for k, v in updates.items():
        setattr(emp, k, v)

    # Keep linked UserModel synchronized so editing employee email/name/employee_no never leaves stale duplicate accounts
    linked_user = None
    if prev_email:
        linked_user = db.query(UserModel).filter(func.lower(func.trim(UserModel.email)) == prev_email).first()
    if not linked_user and prev_emp_no:
        linked_user = db.query(UserModel).filter(func.lower(func.trim(UserModel.employee_id)) == prev_emp_no.lower()).first()
    if not linked_user and prev_name:
        linked_user = db.query(UserModel).filter(func.lower(func.trim(UserModel.name)) == prev_name.lower()).first()

    if linked_user:
        if "name" in updates and updates["name"]:
            linked_user.name = updates["name"]
        if "employee_no" in updates and updates["employee_no"]:
            linked_user.employee_id = updates["employee_no"]
        if "role" in updates and updates["role"]:
            old_role = linked_user.role
            linked_user.role = updates["role"]
            if old_role != updates["role"]:
                db.add(ActivityLogModel(
                    user_name=current_user.name,
                    user_role=current_user.role,
                    action="ROLE_CHANGE",
                    details=(
                        f"Target: {linked_user.name} ({linked_user.email}) | "
                        f"Role: {old_role} -> {updates['role']} | Source: Employee Update Sync (emp:{emp.employee_no})"
                    ),
                    timestamp=datetime.utcnow(),
                ))
        if "email" in updates and updates["email"]:
            dup_u_email = db.query(UserModel).filter(
                UserModel.id != linked_user.id,
                func.lower(func.trim(UserModel.email)) == updates["email"]
            ).first()
            if not dup_u_email:
                linked_user.email = updates["email"]

    db.commit()
    return {"success": True}

@router.delete("/employees/{emp_id}")
def delete_employee(
    emp_id: str,
    db: Session = Depends(get_db),
    admin: UserModel = Depends(require_admin)
):
    emp = db.query(EmployeeModel).filter(EmployeeModel.id == emp_id).first()
    if not emp:
        raise HTTPException(status_code=404, detail="Karyawan tidak ditemukan.")

    user_filters = []
    emp_id_clean = (emp.id or "").strip().lower()
    emp_no_clean = (emp.employee_no or "").strip().lower()
    emp_email_clean = (emp.email or "").strip().lower()
    emp_name_clean = (emp.name or "").strip().lower()
    if emp_id_clean:
        user_filters.append(func.lower(func.trim(UserModel.employee_id)) == emp_id_clean)
    if emp_no_clean:
        user_filters.append(func.lower(func.trim(UserModel.employee_id)) == emp_no_clean)
    if emp_email_clean:
        user_filters.append(func.lower(func.trim(UserModel.email)) == emp_email_clean)
    if emp_name_clean:
        user_filters.append(func.lower(func.trim(UserModel.name)) == emp_name_clean)

    linked_users = db.query(UserModel).filter(or_(*user_filters)).all() if user_filters else []
    if any(u.id == admin.id for u in linked_users):
        raise HTTPException(status_code=400, detail="Akun yang sedang aktif login tidak dapat dihapus.")

    for u in linked_users:
        db.delete(u)

    id_refs = [x for x in (emp.id, emp.employee_no) if x]
    if id_refs:
        db.query(ScheduleModel).filter(
            (ScheduleModel.employee_id.in_(id_refs)) |
            (ScheduleModel.employee_code.in_(id_refs))
        ).delete(synchronize_session=False)

    db.delete(emp)
    db.commit()
    return {"success": True}

# ==========================================
# SHIFTS
# ==========================================
@router.get("/shifts")
def get_shifts(db: Session = Depends(get_db)):
    items = db.query(ShiftModel).all()
    return [
        {
            "id": s.id,
            "code": s.code,
            "name": s.name,
            "startTime": s.start_time,
            "endTime": s.end_time,
            "endDayOffset": s.end_day_offset,
            "color": s.color,
            "isOff": s.is_off,
            "isActive": s.is_active
        }
        for s in items
    ]

@router.post("/shifts")
def create_shift(
    req: ShiftCreate,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    exist = db.query(ShiftModel).filter(ShiftModel.code == req.code).first()
    if exist:
        raise HTTPException(status_code=400, detail="Kode Shift sudah ada.")
    shift = ShiftModel(**req.dict())
    db.add(shift)
    db.commit()
    db.refresh(shift)
    return {"success": True, "data": shift}

@router.put("/shifts/{shift_id}")
def update_shift(
    shift_id: str,
    req: ShiftUpdate,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    shift = db.query(ShiftModel).filter(
        (ShiftModel.id == shift_id) | (ShiftModel.code == shift_id)
    ).first()
    if not shift and req.code:
        shift = db.query(ShiftModel).filter(ShiftModel.code == req.code).first()
    if not shift:
        raise HTTPException(status_code=404, detail="Shift tidak ditemukan.")
    for k, v in req.dict(exclude_unset=True).items():
        setattr(shift, k, v)
    db.commit()
    db.refresh(shift)
    return {"success": True, "id": shift.id, "color": shift.color}

@router.delete("/shifts/{shift_id}")
def delete_shift(
    shift_id: str,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    shift = db.query(ShiftModel).filter(
        (ShiftModel.id == shift_id) | (ShiftModel.code == shift_id)
    ).first()
    if not shift:
        raise HTTPException(status_code=404, detail="Shift tidak ditemukan.")
    db.delete(shift)
    db.commit()
    return {"success": True}

# ==========================================
# JOBDESKS
# ==========================================
@router.get("/jobdesks")
def get_jobdesks(db: Session = Depends(get_db)):
    items = sorted(db.query(JobdeskModel).all(), key=lambda j: _natural_code_key(j.code))
    return [
        {
            "id": j.id,
            "code": j.code,
            "name": j.name,
            "description": j.description,
            "color": j.color,
            "isActive": j.is_active
        }
        for j in items
    ]

@router.post("/jobdesks")
def create_jobdesk(
    req: JobdeskCreate,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    exist = db.query(JobdeskModel).filter(JobdeskModel.code == req.code).first()
    if exist:
        raise HTTPException(status_code=400, detail="Kode Jobdesk sudah ada.")
    j = JobdeskModel(**req.dict())
    db.add(j)
    db.commit()
    db.refresh(j)
    return {"success": True, "data": j}

@router.put("/jobdesks/{jobdesk_id}")
def update_jobdesk(
    jobdesk_id: str,
    req: JobdeskUpdate,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    j = db.query(JobdeskModel).filter(
        (JobdeskModel.id == jobdesk_id) | (JobdeskModel.code == jobdesk_id)
    ).first()
    if not j and req.code:
        j = db.query(JobdeskModel).filter(JobdeskModel.code == req.code).first()
    if not j:
        raise HTTPException(status_code=404, detail="Jobdesk tidak ditemukan.")
    for k, v in req.dict(exclude_unset=True).items():
        setattr(j, k, v)
    db.commit()
    db.refresh(j)
    return {"success": True, "id": j.id, "color": j.color}

@router.delete("/jobdesks/{jobdesk_id}")
def delete_jobdesk(
    jobdesk_id: str,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    j = db.query(JobdeskModel).filter(
        (JobdeskModel.id == jobdesk_id) | (JobdeskModel.code == jobdesk_id)
    ).first()
    if not j:
        raise HTTPException(status_code=404, detail="Jobdesk tidak ditemukan.")
    db.delete(j)
    db.commit()
    return {"success": True}

# ==========================================
# SCHEDULES
# ==========================================
@router.get("/schedules")
def get_schedules(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    db: Session = Depends(get_db)
):
    q = db.query(ScheduleModel)
    if start_date:
        q = q.filter(ScheduleModel.date >= start_date)
    if end_date:
        q = q.filter(ScheduleModel.date <= end_date)
    items = q.all()
    return [
        {
            "id": s.id,
            "employeeId": s.employee_id,
            "employeeName": s.employee_name,
            "employeeCode": s.employee_code,
            "date": s.date,
            "shiftCode": s.shift_code,
            "jobdeskCode": s.jobdesk_code,
            "location": s.location,
            "agent": s.agent,
            "publicationStatus": s.publication_status,
            "note": s.note,
            "updatedAt": s.updated_at.isoformat() if s.updated_at else None
        }
        for s in items
    ]

_OFF_SHIFT_REGEX = re.compile(r"\b(OFF|WEEKOFF|LIBUR|CUTI|IJIN|IZIN|SAKIT|LEAVE|SICK)\b", re.IGNORECASE)

def _is_off_shift_code(shift_code: str, db: Session) -> bool:
    if not shift_code:
        return False
    clean = shift_code.strip()
    if not clean:
        return False
    shift = db.query(ShiftModel).filter(ShiftModel.code.ilike(clean)).first()
    if shift and shift.is_off:
        return True
    if _OFF_SHIFT_REGEX.search(clean):
        return True
    if shift and shift.name and _OFF_SHIFT_REGEX.search(shift.name):
        return True
    return False

@router.post("/schedules")
def create_schedule(
    req: ScheduleCreate,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    payload = req.dict(exclude_none=True)
    is_off = _is_off_shift_code(payload.get("shift_code", ""), db)
    if is_off:
        payload["location"] = None
        payload["jobdesk_code"] = None
        payload["agent"] = None

    effective_jobdesk = (payload.get("jobdesk_code") or "").strip().upper()
    if effective_jobdesk == "CT1":
        if (payload.get("agent") or "").strip():
            raise HTTPException(
                status_code=400,
                detail="Aturan operasional: Jobdesk CT1 tidak dapat diberikan Agent."
            )
        payload["agent"] = None

    exist = None
    if payload.get("id"):
        exist = db.query(ScheduleModel).filter(ScheduleModel.id == payload["id"]).first()
    if not exist:
        exist = db.query(ScheduleModel).filter(
            ScheduleModel.employee_id == req.employee_id,
            ScheduleModel.date == req.date
        ).first()
    if not exist and req.employee_code:
        exist = db.query(ScheduleModel).filter(
            ScheduleModel.employee_code == req.employee_code,
            ScheduleModel.date == req.date
        ).first()

    if exist:
        exist.employee_id = req.employee_id or exist.employee_id
        exist.employee_name = req.employee_name or exist.employee_name
        exist.employee_code = req.employee_code or exist.employee_code
        exist.shift_code = req.shift_code
        exist.jobdesk_code = None if is_off else (req.jobdesk_code or None)
        exist.location = None if is_off else (req.location or None)
        exist.agent = None if (is_off or effective_jobdesk == "CT1") else (req.agent or None)
        exist.publication_status = req.publication_status or exist.publication_status
        if req.note is not None:
            exist.note = req.note
        exist.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(exist)
        return {"success": True, "data": exist}

    sched = ScheduleModel(**payload)
    db.add(sched)
    try:
        db.commit()
        db.refresh(sched)
        return {"success": True, "data": sched}
    except IntegrityError:
        db.rollback()
        # Handle concurrent insert for the same (employee_id, date) cleanly
        exist = db.query(ScheduleModel).filter(
            ScheduleModel.employee_id == req.employee_id,
            ScheduleModel.date == req.date
        ).first()
        if not exist:
            raise HTTPException(status_code=409, detail="Konflik jadwal bersamaan. Silakan coba lagi.")
        exist.shift_code = req.shift_code
        exist.jobdesk_code = None if is_off else (req.jobdesk_code or None)
        exist.location = None if is_off else (req.location or None)
        exist.agent = None if (is_off or effective_jobdesk == "CT1") else (req.agent or None)
        exist.publication_status = req.publication_status or exist.publication_status
        if req.note is not None:
            exist.note = req.note
        exist.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(exist)
        return {"success": True, "data": exist}

@router.put("/schedules/{sched_id}")
def update_schedule(
    sched_id: str,
    req: ScheduleUpdate,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    data = req.dict(exclude_unset=True)
    sched = db.query(ScheduleModel).filter(ScheduleModel.id == sched_id).first()

    # Fallback lookup by (employee_id, date) or (employee_code, date) when local ID differs from DB UUID
    req_emp_id = (data.get("employee_id") or "").strip()
    req_emp_code = (data.get("employee_code") or "").strip()
    req_date = (data.get("date") or "").strip()

    if not sched and req_emp_id and req_date:
        sched = db.query(ScheduleModel).filter(
            ScheduleModel.employee_id == req_emp_id,
            ScheduleModel.date == req_date
        ).first()
    if not sched and req_emp_code and req_date:
        sched = db.query(ScheduleModel).filter(
            ScheduleModel.employee_code == req_emp_code,
            ScheduleModel.date == req_date
        ).first()

    # Auto-upsert if row does not yet exist in DB (e.g. created offline or dropped during bulk burst)
    if not sched:
        req_shift = data.get("shift_code") or data.get("shiftCode")
        if req_emp_id and req_date and req_shift:
            sched = ScheduleModel(
                id=sched_id,
                employee_id=req_emp_id,
                employee_name=(data.get("employee_name") or "Karyawan").strip(),
                employee_code=req_emp_code or req_emp_id,
                date=req_date,
                shift_code=req_shift,
                publication_status=data.get("publication_status") or data.get("publicationStatus") or "Published"
            )
            db.add(sched)
        else:
            raise HTTPException(status_code=404, detail="Jadwal tidak ditemukan.")

    if "shift_code" in data:
        sched.shift_code = data["shift_code"]
    elif "shiftCode" in data:
        sched.shift_code = data["shiftCode"]

    if "jobdesk_code" in data:
        sched.jobdesk_code = data["jobdesk_code"] or None
    elif "jobdeskCode" in data:
        sched.jobdesk_code = data["jobdeskCode"] or None

    if "location" in data:
        sched.location = data["location"] or None
    if "agent" in data:
        sched.agent = data["agent"] or None
    if "publication_status" in data:
        sched.publication_status = data["publication_status"]
    elif "publicationStatus" in data:
        sched.publication_status = data["publicationStatus"]
    if "note" in data:
        sched.note = data["note"]

    if _is_off_shift_code(sched.shift_code, db):
        sched.location = None
        sched.jobdesk_code = None
        sched.agent = None

    if (sched.jobdesk_code or "").strip().upper() == "CT1":
        if "agent" in data and (data.get("agent") or "").strip():
            raise HTTPException(
                status_code=400,
                detail="Aturan operasional: Jobdesk CT1 tidak dapat diberikan Agent."
            )
        sched.agent = None

    sched.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(sched)
    return {"success": True, "data": {"id": sched.id}}

@router.delete("/schedules/{sched_id}")
def delete_schedule(
    sched_id: str,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    sched = db.query(ScheduleModel).filter(ScheduleModel.id == sched_id).first()
    if not sched:
        raise HTTPException(status_code=404, detail="Jadwal tidak ditemukan.")
    db.delete(sched)
    db.commit()
    return {"success": True}

@router.post("/schedules/publish-all")
def publish_schedules(
    date_str: str = None,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    q = db.query(ScheduleModel).filter(ScheduleModel.publication_status == "Draft")
    if date_str:
        q = q.filter(ScheduleModel.date == date_str)
    updated = q.update({"publication_status": "Published"}, synchronize_session=False)
    db.commit()
    return {"success": True, "count": updated}

# ==========================================
# SCHEDULE HISTORIES
# ==========================================
@router.get("/schedule-histories")
def get_histories(db: Session = Depends(get_db)):
    items = (
        db.query(ScheduleHistoryModel)
        .order_by(ScheduleHistoryModel.timestamp.desc())
        .limit(MAX_LOG_ROWS)
        .all()
    )
    return [_serialize_schedule_history(h) for h in items]


@router.post("/schedule-histories")
def create_schedule_histories(
    payload: dict,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv),
):
    raw_items = payload.get("items") if isinstance(payload, dict) and isinstance(payload.get("items"), list) else [payload]
    inserted = 0
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        hist_id = item.get("id")
        if hist_id and db.query(ScheduleHistoryModel).filter(ScheduleHistoryModel.id == hist_id).first():
            continue
        meta = {
            "employeeId": item.get("employeeId") or "",
            "changedByUserId": item.get("changedByUserId") or "srv",
            "changedAt": item.get("changedAt") or "",
            "timestamp": item.get("timestamp") or 0,
        }
        h = ScheduleHistoryModel(
            id=hist_id or None,
            schedule_id=str(item.get("assignmentId") or item.get("scheduleId") or ""),
            employee_name=str(item.get("employeeName") or ""),
            date=str(item.get("workDate") or item.get("date") or ""),
            modified_by=str(item.get("changedByName") or item.get("modifiedBy") or "System"),
            action_type=str(item.get("action") or item.get("actionType") or "UPDATE"),
            old_value=json.dumps(item.get("beforeData")) if item.get("beforeData") is not None else None,
            new_value=json.dumps(item.get("afterData")) if item.get("afterData") is not None else None,
            reason=json.dumps(meta),
        )
        db.add(h)
        inserted += 1
    if inserted > 0:
        db.commit()
        _prune_oldest_rows(db, ScheduleHistoryModel, ScheduleHistoryModel.timestamp, MAX_LOG_ROWS)
    return {"success": True, "inserted": inserted}


@router.post("/schedule-histories/delete")
def delete_schedule_histories_endpoint(
    payload: dict,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin),
):
    if payload.get("all"):
        deleted = db.query(ScheduleHistoryModel).delete(synchronize_session=False)
        db.commit()
        return {"success": True, "deleted": deleted}

    q = db.query(ScheduleHistoryModel)
    emp_id = payload.get("employeeId")
    date_range = payload.get("dateRange") if isinstance(payload.get("dateRange"), dict) else None
    deleted = 0
    if emp_id:
        rows = q.all()
        ids = [
            h.id
            for h in rows
            if (_parse_json_safe(h.reason) or {}).get("employeeId") == emp_id
        ]
        if ids:
            deleted = db.query(ScheduleHistoryModel).filter(ScheduleHistoryModel.id.in_(ids)).delete(synchronize_session=False)
            db.commit()
    elif date_range and date_range.get("start") and date_range.get("end"):
        deleted = (
            q.filter(
                ScheduleHistoryModel.date >= date_range["start"],
                ScheduleHistoryModel.date <= date_range["end"],
            ).delete(synchronize_session=False)
        )
        db.commit()
    return {"success": True, "deleted": deleted}

# ==========================================
# ROSTER REQUESTS
# ==========================================
def _parse_days_of_week(raw: Optional[str]) -> Optional[list[int]]:
    if not raw:
        return None
    out: list[int] = []
    for part in str(raw).split(","):
        part = part.strip()
        if not part:
            continue
        try:
            d = int(part)
        except ValueError:
            continue
        if 0 <= d <= 6 and d not in out:
            out.append(d)
    return out if 0 < len(out) < 7 else None


def _serialize_days_of_week(days: Optional[list[int]]) -> Optional[str]:
    if not days:
        return None
    out: list[int] = []
    for d in days:
        try:
            di = int(d)
        except (TypeError, ValueError):
            continue
        if 0 <= di <= 6 and di not in out:
            out.append(di)
    return ",".join(str(d) for d in out) if 0 < len(out) < 7 else None


@router.get("/requests")
def get_requests(db: Session = Depends(get_db)):
    items = db.query(RosterRequestModel).order_by(RosterRequestModel.created_at.desc()).all()
    return [
        {
            "id": r.id,
            "requestType": r.request_type,
            "requesterEmployeeId": r.requester_employee_id,
            "requesterName": r.requester_name,
            "replacementEmployeeId": r.replacement_employee_id,
            "replacementName": r.replacement_name,
            "workDate": r.work_date,
            "endDate": r.end_date,
            "daysOfWeek": _parse_days_of_week(r.days_of_week),
            "swapDate": r.swap_date,
            "currentShift": r.current_shift,
            "replacementCurrentShift": r.replacement_current_shift,
            "swapCurrentShift": r.swap_current_shift,
            "swapReplacementCurrentShift": r.swap_replacement_current_shift,
            "requestedShift": r.requested_shift,
            "requestedJobdesk": r.requested_jobdesk,
            "reason": r.reason,
            "status": r.status,
            "rejectionReason": r.rejection_reason,
            "needReviewReason": r.need_review_reason,
            "createdAt": r.created_at.isoformat() if r.created_at else None
        }
        for r in items
    ]

def _resolve_linked_employee(db: Session, current_user: UserModel) -> Optional[EmployeeModel]:
    if current_user.employee_id:
        emp = db.query(EmployeeModel).filter(
            (EmployeeModel.id == current_user.employee_id) |
            (EmployeeModel.employee_no == current_user.employee_id)
        ).first()
        if emp:
            return emp
    if current_user.email:
        emp = db.query(EmployeeModel).filter(
            func.lower(func.trim(EmployeeModel.email)) == current_user.email.strip().lower()
        ).first()
        if emp:
            return emp
    if current_user.name:
        emp = db.query(EmployeeModel).filter(
            func.lower(func.trim(EmployeeModel.name)) == current_user.name.strip().lower()
        ).first()
        if emp:
            return emp
    return None


@router.post("/requests")
def create_request(
    req: RosterRequestCreate,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user),
):
    data = {k: v for k, v in req.dict().items() if v is not None}
    if "days_of_week" in data:
        data["days_of_week"] = _serialize_days_of_week(data.get("days_of_week"))
    if data.get("end_date") and data.get("work_date") and str(data["end_date"]) < str(data["work_date"]):
        raise HTTPException(status_code=400, detail="End Date tidak boleh lebih awal dari Start Date.")
    if data.get("request_type") == "Change Shift" and re.search(
        r"\b(cuti|leave|ijin|izin|permit|sakit|sick)\b",
        str(data.get("requested_shift") or ""),
        re.I,
    ):
        raise HTTPException(
            status_code=400,
            detail="Pengajuan Cuti, Ijin, atau Sakit harus melalui menu Time Off & Leaves.",
        )
    is_manager = current_user.role in ("Admin", "SPV", "Administrator")
    if not is_manager:
        linked = _resolve_linked_employee(db, current_user)
        data["requester_employee_id"] = (
            (linked.employee_no if linked else None)
            or (linked.id if linked else None)
            or current_user.employee_id
            or current_user.id
        )
        data["requester_name"] = (linked.name if linked else None) or current_user.name
        if data.get("request_type") == "Shift Exchange" and data.get("replacement_employee_id"):
            data["status"] = "Pending Replacement"
        else:
            data["status"] = "Pending Approval"
    elif not data.get("status"):
        data["status"] = "Pending Approval"
    r = RosterRequestModel(**data)
    db.add(r)
    db.commit()
    db.refresh(r)
    return {"success": True, "data": r}

def _user_matches_employee(db: Session, current_user: UserModel, emp_id: Optional[str], emp_name: Optional[str] = None) -> bool:
    """Check if current_user owns a record by employee_id, employee_no, or linked employee name."""
    id_candidates = set()
    if current_user.employee_id:
        id_candidates.add(current_user.employee_id)
        linked = db.query(EmployeeModel).filter(
            (EmployeeModel.id == current_user.employee_id) |
            (EmployeeModel.employee_no == current_user.employee_id)
        ).first()
        if linked:
            id_candidates.add(linked.id)
            if linked.employee_no:
                id_candidates.add(linked.employee_no)
    if emp_id and emp_id in id_candidates:
        return True
    if emp_name and current_user.name:
        if emp_name.strip().lower() == current_user.name.strip().lower():
            return True
    return False

@router.put("/requests/{req_id}/status")
def update_request_status(
    req_id: str,
    payload: dict = None,
    status: str = None,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user)
):
    r = db.query(RosterRequestModel).filter(RosterRequestModel.id == req_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Request tidak ditemukan.")
    next_status = ((payload or {}).get("status") if isinstance(payload, dict) else None) or status
    rej_reason = (payload.get("rejectionReason") or "").strip() or None if isinstance(payload, dict) else None
    nr_reason = (payload.get("needReviewReason") or "").strip() or None if isinstance(payload, dict) else None
    is_manager = current_user.role in ("Admin", "SPV", "Administrator")
    if not is_manager:
        if r.status == "Approved":
            raise HTTPException(status_code=403, detail="Hanya Admin atau SPV yang dapat membatalkan persetujuan (Need Review).")
        # Non-managers may cancel their own pending request or respond as pending replacement
        is_requester = _user_matches_employee(db, current_user, r.requester_employee_id, r.requester_name)
        is_replacement = _user_matches_employee(db, current_user, r.replacement_employee_id, r.replacement_name)
        is_owner = is_requester or is_replacement
        allowed_owner_statuses = ("Cancelled", "Pending Approval", "Rejected") if r.status == "Pending Replacement" else ("Cancelled",)
        if not is_owner or next_status not in allowed_owner_statuses:
            raise HTTPException(status_code=403, detail="Hanya Admin atau SPV yang dapat menyetujui/mengubah status request.")
    prev_status = r.status
    r.status = next_status or r.status
    if r.status == "Rejected":
        r.rejection_reason = rej_reason
        r.need_review_reason = None
    elif r.status in ("Pending Approval", "Pending") and (nr_reason is not None or prev_status == "Approved"):
        r.need_review_reason = nr_reason
        r.rejection_reason = None
    elif r.status == "Approved":
        r.rejection_reason = None
        r.need_review_reason = None
    db.commit()
    try:
        req_date = f"{r.work_date} s.d. {r.end_date}" if r.end_date and r.end_date != r.work_date else r.work_date
        targets = [r.requester_employee_id, r.requester_name, r.replacement_employee_id, r.replacement_name]
        if r.status == "Approved":
            send_web_push(
                db,
                "Request Shift Disetujui",
                f"Pengajuan {r.request_type} ({req_date}) telah disetujui.",
                url="/cms/requests",
                tag=f"req-{r.id}-approved",
                target_identities=targets,
            )
        elif r.status == "Rejected":
            send_web_push(
                db,
                "Request Shift Ditolak",
                f"Pengajuan {r.request_type} ({req_date}) ditolak." + (f" Alasan: {r.rejection_reason}" if r.rejection_reason else ""),
                url="/cms/requests",
                tag=f"req-{r.id}-rejected",
                target_identities=targets,
            )
        elif r.status in ("Pending Approval", "Pending Replacement") and r.need_review_reason:
            send_web_push(
                db,
                "Request Shift Perlu Review Ulang",
                f"Pengajuan {r.request_type} ({req_date}) dikembalikan ke Need Review. Alasan: {r.need_review_reason}",
                url="/cms/requests",
                tag=f"req-{r.id}-review",
                target_identities=targets,
            )
        elif r.status == "Pending Approval" and r.replacement_name:
            send_web_push(
                db,
                "Persetujuan Rekan Diterima",
                f"{r.replacement_name} menyetujui tukar shift tanggal {r.work_date}.",
                url="/cms/requests",
                tag=f"req-{r.id}-consent",
                target_identities=[r.requester_employee_id, r.requester_name],
            )
    except Exception:
        pass
    return {"success": True}

@router.delete("/requests/{req_id}")
def delete_request(
    req_id: str,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user)
):
    r = db.query(RosterRequestModel).filter(RosterRequestModel.id == req_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Request tidak ditemukan.")
    is_manager = current_user.role in ("Admin", "SPV", "Administrator")
    if not is_manager and not _user_matches_employee(db, current_user, r.requester_employee_id, r.requester_name):
        raise HTTPException(status_code=403, detail="Tidak memiliki izin untuk menghapus request ini.")
    db.delete(r)
    db.commit()
    return {"success": True}

# ==========================================
# LEAVE RECORDS
# ==========================================
@router.get("/leaves")
def get_leaves(db: Session = Depends(get_db)):
    items = db.query(LeaveModel).order_by(LeaveModel.created_at.desc()).all()
    return [
        {
            "id": l.id,
            "employeeId": l.employee_id,
            "employeeName": l.employee_name,
            "type": l.type,
            "startDate": l.start_date,
            "endDate": l.end_date,
            "reason": l.reason,
            "status": l.status,
            "rejectionReason": l.rejection_reason,
            "needReviewReason": l.need_review_reason,
            "createdAt": l.created_at.isoformat() if l.created_at else None
        }
        for l in items
    ]

@router.post("/leaves")
def create_leave(
    req: LeaveCreate,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user),
):
    data = {k: v for k, v in req.dict().items() if v is not None}
    if data.get("end_date") and data.get("start_date") and str(data["end_date"]) < str(data["start_date"]):
        raise HTTPException(status_code=400, detail="End Date tidak boleh lebih awal dari Start Date.")
    is_manager = current_user.role in ("Admin", "SPV", "Administrator")
    if not is_manager:
        linked = _resolve_linked_employee(db, current_user)
        data["employee_id"] = (
            (linked.employee_no if linked else None)
            or (linked.id if linked else None)
            or current_user.employee_id
            or current_user.id
        )
        data["employee_name"] = (linked.name if linked else None) or current_user.name
    data["status"] = "Pending"
    l = LeaveModel(**data)
    db.add(l)
    db.commit()
    db.refresh(l)
    return {"success": True, "data": l}

@router.put("/leaves/{leave_id}/status")
def update_leave_status(
    leave_id: str,
    payload: dict = None,
    status: str = None,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user)
):
    l = db.query(LeaveModel).filter(LeaveModel.id == leave_id).first()
    if not l:
        raise HTTPException(status_code=404, detail="Leave tidak ditemukan.")
    next_status = ((payload or {}).get("status") if isinstance(payload, dict) else None) or status
    rej_reason = (payload.get("rejectionReason") or "").strip() or None if isinstance(payload, dict) else None
    nr_reason = (payload.get("needReviewReason") or "").strip() or None if isinstance(payload, dict) else None
    is_manager = current_user.role in ("Admin", "SPV", "Administrator")
    if not is_manager:
        if l.status == "Approved" or not _user_matches_employee(db, current_user, l.employee_id, l.employee_name) or next_status != "Cancelled":
            raise HTTPException(status_code=403, detail="Hanya Admin atau SPV yang dapat menyetujui/menolak cuti.")
    prev_status = l.status
    l.status = next_status or l.status
    if l.status == "Rejected":
        l.rejection_reason = rej_reason
        l.need_review_reason = None
    elif l.status == "Pending" and (nr_reason is not None or prev_status == "Approved"):
        l.need_review_reason = nr_reason
        l.rejection_reason = None
    elif l.status == "Approved":
        l.rejection_reason = None
        l.need_review_reason = None
    db.commit()
    try:
        targets = [l.employee_id, l.employee_name]
        if l.status == "Approved":
            send_web_push(
                db,
                f"Pengajuan {l.type} Disetujui",
                f"{l.type} Anda ({l.start_date} s.d. {l.end_date}) telah disetujui.",
                url="/cms/requests",
                tag=f"leave-{l.id}-approved",
                target_identities=targets,
            )
        elif l.status == "Rejected":
            send_web_push(
                db,
                f"Pengajuan {l.type} Ditolak",
                f"{l.type} Anda ({l.start_date} s.d. {l.end_date}) ditolak." + (f" Alasan: {l.rejection_reason}" if l.rejection_reason else ""),
                url="/cms/requests",
                tag=f"leave-{l.id}-rejected",
                target_identities=targets,
            )
        elif l.status == "Pending" and l.need_review_reason:
            send_web_push(
                db,
                f"Pengajuan {l.type} Perlu Review Ulang",
                f"{l.type} Anda ({l.start_date} s.d. {l.end_date}) dikembalikan ke Need Review. Alasan: {l.need_review_reason}",
                url="/cms/requests",
                tag=f"leave-{l.id}-review",
                target_identities=targets,
            )
    except Exception:
        pass
    return {"success": True}

@router.delete("/leaves/{leave_id}")
def delete_leave(
    leave_id: str,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user)
):
    l = db.query(LeaveModel).filter(LeaveModel.id == leave_id).first()
    if not l:
        raise HTTPException(status_code=404, detail="Leave tidak ditemukan.")
    is_manager = current_user.role in ("Admin", "SPV", "Administrator")
    if not is_manager and not _user_matches_employee(db, current_user, l.employee_id, l.employee_name):
        raise HTTPException(status_code=403, detail="Tidak memiliki izin untuk menghapus leave ini.")
    db.delete(l)
    db.commit()
    return {"success": True}

# ==========================================
# ANNOUNCEMENTS
# ==========================================
@router.get("/announcements")
def get_announcements(db: Session = Depends(get_db)):
    items = db.query(AnnouncementModel).order_by(AnnouncementModel.created_at.desc()).all()
    return [
        {
            "id": a.id,
            "title": a.title,
            "content": a.content,
            "priority": a.priority,
            "status": a.status,
            "authorName": a.author_name,
            "publishDate": a.created_at.strftime("%Y-%m-%d") if a.created_at else "",
            "targetType": "all",
            "targetTeamIds": [],
            "createdAt": a.created_at.isoformat() if a.created_at else None
        }
        for a in items
    ]

@router.post("/announcements")
def create_announcement(
    req: AnnouncementCreate,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    payload = req.dict(exclude_none=True)
    if payload.get("id"):
        exist = db.query(AnnouncementModel).filter(AnnouncementModel.id == payload["id"]).first()
        if exist:
            exist.title = payload.get("title", exist.title)
            exist.content = payload.get("content", exist.content)
            exist.priority = payload.get("priority", exist.priority)
            exist.status = payload.get("status", exist.status)
            exist.author_name = payload.get("author_name", exist.author_name)
            db.commit()
            db.refresh(exist)
            return {"success": True, "data": exist}
    a = AnnouncementModel(**payload)
    db.add(a)
    db.commit()
    db.refresh(a)
    if (a.status or "Published") == "Published":
        try:
            send_web_push(
                db,
                f"Pengumuman: {a.title}",
                (a.content or "Ada pengumuman operasional baru.")[:140],
                url="/cms/dashboard",
                tag=f"ann-{a.id}",
                broadcast=True,
            )
        except Exception:
            pass
    return {"success": True, "data": a}

@router.put("/announcements/{ann_id}")
def update_announcement(
    ann_id: str,
    req: AnnouncementUpdate,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    a = db.query(AnnouncementModel).filter(AnnouncementModel.id == ann_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Pengumuman tidak ditemukan.")
    if req.title is not None:
        a.title = req.title
    if req.content is not None:
        a.content = req.content
    if req.priority is not None:
        a.priority = req.priority
    if req.status is not None:
        a.status = req.status
    db.commit()
    db.refresh(a)
    return {
        "success": True,
        "data": {
            "id": a.id,
            "title": a.title,
            "content": a.content,
            "priority": a.priority,
            "status": a.status,
            "authorName": a.author_name,
            "publishDate": a.created_at.strftime("%Y-%m-%d") if a.created_at else "",
            "targetType": "all",
            "targetTeamIds": [],
            "createdAt": a.created_at.isoformat() if a.created_at else None
        }
    }

@router.delete("/announcements/{ann_id}")
def delete_announcement(
    ann_id: str,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    a = db.query(AnnouncementModel).filter(AnnouncementModel.id == ann_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Pengumuman tidak ditemukan.")
    db.delete(a)
    db.commit()
    return {"success": True}

# ==========================================
# ACTIVITY LOGS
# ==========================================
@router.get("/activity-logs")
def get_activity_logs(db: Session = Depends(get_db)):
    items = db.query(ActivityLogModel).order_by(ActivityLogModel.timestamp.desc()).limit(MAX_LOG_ROWS).all()
    return [
        {
            "id": log.id,
            "userName": log.user_name,
            "userRole": log.user_role,
            "action": log.action,
            "details": log.details,
            "timestamp": log.timestamp.isoformat() if log.timestamp else None,
            "ipAddress": log.ip_address
        }
        for log in items
    ]

@router.post("/activity-logs")
def create_activity_log(req: ActivityLogCreate, db: Session = Depends(get_db)):
    data = {k: v for k, v in req.dict().items() if v is not None}
    log = ActivityLogModel(**data)
    db.add(log)
    db.commit()
    _prune_oldest_rows(db, ActivityLogModel, ActivityLogModel.timestamp, MAX_LOG_ROWS)
    return {"success": True}

# ==========================================
# HOLIDAYS (HARI BESAR)
# ==========================================
@router.get("/holidays")
def get_holidays(db: Session = Depends(get_db)):
    items = db.query(HolidayModel).all()
    return {h.date: h.name for h in items if (h.kind or "holiday") != "important"}

@router.post("/holidays")
def save_holiday(
    req: HolidayCreate,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    kind_val = "important" if (req.kind or "").strip().lower() == "important" else "holiday"
    exist = db.query(HolidayModel).filter(HolidayModel.date == req.date).first()
    if exist:
        exist.name = req.name
        exist.kind = kind_val
    else:
        h = HolidayModel(date=req.date, name=req.name, kind=kind_val)
        db.add(h)
    db.commit()
    return {"success": True}

@router.delete("/holidays/{date_str}")
def delete_holiday(
    date_str: str,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    h = db.query(HolidayModel).filter(HolidayModel.date == date_str).first()
    if h:
        db.delete(h)
        db.commit()
    return {"success": True}

# ==========================================
# PERMISSIONS
# ==========================================
@router.get("/permissions")
def get_permissions(db: Session = Depends(get_db)):
    items = db.query(PermissionModel).filter(
        PermissionModel.role.notin_(["telegram_config", "gsheets_config", "webpush_vapid", "webpush_subscriptions"])
    ).all()
    return {p.role: p.permissions_json for p in items}

@router.put("/permissions/{role}")
def update_permission(
    role: str,
    data: dict,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin)
):
    import json
    if role in ("telegram_config", "gsheets_config", "webpush_vapid", "webpush_subscriptions"):
        raise HTTPException(status_code=400, detail="Gunakan endpoint konfigurasi khusus untuk pengaturan ini.")
    p = db.query(PermissionModel).filter(PermissionModel.role == role).first()
    if p:
        p.permissions_json = json.dumps(data)
    else:
        p = PermissionModel(role=role, permissions_json=json.dumps(data))
        db.add(p)
    db.commit()
    return {"success": True}

# ==========================================
# FULL DATABASE SYNC (Multi-Device Hub)
# ==========================================
@router.get("/sync/pull")
def pull_all_data(request: Request, db: Session = Depends(get_db)):
    users_list = [
        {
            "id": u.id,
            "email": u.email,
            "name": u.name,
            "role": u.role,
            "employeeId": u.employee_id,
            "status": getattr(u, "status", None) or "active",
            "lastLogin": u.last_login.isoformat() + "Z" if u.last_login else None,
            "createdAt": u.created_at.isoformat() if u.created_at else None
        }
        for u in db.query(UserModel).all()
    ]
    employees = [
        {
            "id": e.id,
            "employeeNo": e.employee_no,
            "name": e.name,
            "nickname": e.nickname or "",
            "gender": e.gender or "male",
            "religion": e.religion or "",
            "role": e.role,
            "level": e.level or "Junior",
            "status": e.status,
            "defaultLocation": e.default_location,
            "email": e.email or "",
            "avatarColor": e.avatar_color or ""
        }
        for e in db.query(EmployeeModel).all()
    ]
    shifts = [
        {
            "id": s.id,
            "code": s.code,
            "name": s.name,
            "startTime": s.start_time,
            "endTime": s.end_time,
            "endDayOffset": s.end_day_offset,
            "color": s.color,
            "isOff": s.is_off,
            "isActive": s.is_active,
            "status": "active" if s.is_active else "inactive"
        }
        for s in db.query(ShiftModel).all()
    ]
    jobdesks = [
        {
            "id": j.id,
            "code": j.code,
            "name": j.name,
            "description": j.description or "",
            "color": j.color,
            "isActive": j.is_active,
            "status": "active" if j.is_active else "inactive"
        }
        for j in sorted(db.query(JobdeskModel).all(), key=lambda j: _natural_code_key(j.code))
    ]
    schedules = [
        {
            "id": s.id,
            "employeeId": s.employee_id,
            "employeeName": s.employee_name,
            "employeeCode": s.employee_code,
            "date": s.date,
            "shiftCode": s.shift_code,
            "jobdeskCode": s.jobdesk_code,
            "location": s.location,
            "agent": s.agent,
            "publicationStatus": s.publication_status,
            "note": s.note
        }
        for s in db.query(ScheduleModel).all()
    ]
    announcements = [
        {
            "id": a.id,
            "title": a.title,
            "content": a.content,
            "priority": a.priority,
            "status": a.status,
            "authorName": a.author_name,
            "publishDate": a.created_at.strftime("%Y-%m-%d") if a.created_at else "",
            "targetType": "all",
            "targetTeamIds": [],
            "createdAt": a.created_at.isoformat() if a.created_at else None
        }
        for a in db.query(AnnouncementModel).order_by(AnnouncementModel.created_at.desc()).all()
    ]
    all_holiday_rows = db.query(HolidayModel).all()
    holidays = {h.date: h.name for h in all_holiday_rows if (h.kind or "holiday") != "important"}
    important_days = {h.date: h.name for h in all_holiday_rows if (h.kind or "holiday") == "important"}
    requests_list = [
        {
            "id": r.id,
            "requestType": r.request_type,
            "requesterEmployeeId": r.requester_employee_id,
            "requesterName": r.requester_name,
            "replacementEmployeeId": r.replacement_employee_id,
            "replacementName": r.replacement_name,
            "workDate": r.work_date,
            "endDate": r.end_date,
            "daysOfWeek": _parse_days_of_week(r.days_of_week),
            "swapDate": r.swap_date,
            "currentShift": r.current_shift,
            "replacementCurrentShift": r.replacement_current_shift,
            "swapCurrentShift": r.swap_current_shift,
            "swapReplacementCurrentShift": r.swap_replacement_current_shift,
            "requestedShift": r.requested_shift,
            "requestedJobdesk": r.requested_jobdesk,
            "reason": r.reason,
            "status": r.status,
            "rejectionReason": r.rejection_reason,
            "needReviewReason": r.need_review_reason,
            "replacementConsentStatus": "Accepted" if r.request_type == "Shift Exchange" else "None",
            "createdAt": r.created_at.isoformat() if r.created_at else None
        }
        for r in db.query(RosterRequestModel).order_by(RosterRequestModel.created_at.desc()).all()
    ]
    leaves_list = [
        {
            "id": l.id,
            "employeeId": l.employee_id,
            "employeeName": l.employee_name,
            "type": l.type,
            "startDate": l.start_date,
            "endDate": l.end_date,
            "reason": l.reason,
            "status": l.status,
            "rejectionReason": l.rejection_reason,
            "needReviewReason": l.need_review_reason,
            "createdAt": l.created_at.isoformat() if l.created_at else None
        }
        for l in db.query(LeaveModel).order_by(LeaveModel.created_at.desc()).all()
    ]
    activity_logs = [
        {
            "id": log.id,
            "actorUserId": "srv",
            "actorName": log.user_name,
            "actorRole": log.user_role,
            "action": log.action,
            "entityType": "system",
            "description": log.details,
            "ipAddress": log.ip_address or "127.0.0.1",
            "status": "Success",
            "createdAt": log.timestamp.isoformat() if log.timestamp else "",
            "timestamp": int(log.timestamp.timestamp() * 1000) if log.timestamp else 0
        }
        for log in db.query(ActivityLogModel).order_by(ActivityLogModel.timestamp.desc()).limit(MAX_LOG_ROWS).all()
    ]
    schedule_histories = [
        _serialize_schedule_history(h)
        for h in db.query(ScheduleHistoryModel)
        .order_by(ScheduleHistoryModel.timestamp.desc())
        .limit(MAX_LOG_ROWS)
        .all()
    ]

    result = {
        "success": True,
        "users": users_list,
        "employees": employees,
        "shifts": shifts,
        "jobdesks": jobdesks,
        "schedules": schedules,
        "announcements": announcements,
        "holidays": holidays,
        "importantDays": important_days,
        "customAgents": _get_custom_agents(db),
        "requests": requests_list,
        "leaves": leaves_list,
        "activityLogs": activity_logs,
        "scheduleHistories": schedule_histories
    }
    body_bytes = json.dumps(result, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")
    etag = f'"{hashlib.sha256(body_bytes).hexdigest()[:24]}"'
    if_none_match = (request.headers.get("if-none-match") or "").strip()
    if if_none_match and any(
        tag.strip().removeprefix("W/").strip() == etag
        for tag in if_none_match.split(",")
    ):
        return Response(status_code=304, headers={"ETag": etag, "Cache-Control": "no-cache"})
    return Response(
        content=body_bytes,
        media_type="application/json",
        headers={"ETag": etag, "Cache-Control": "no-cache"},
    )

@router.post("/sync/push")
def push_all_data(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(require_admin_or_spv)
):
    # Note: User accounts & roles must be managed via /api/auth/users, never mutated via bulk sync.

    # 1. Sync Employees
    if "employees" in payload and isinstance(payload["employees"], list):
        for emp_data in payload["employees"]:
            emp_id_val = (emp_data.get("id") or "").strip()
            emp_no_val = (emp_data.get("employeeNo") or "").strip()
            emp_name_val = (emp_data.get("name") or "").strip()
            emp_email = (emp_data.get("email") or "").strip().lower()

            exist = None
            if emp_id_val:
                exist = db.query(EmployeeModel).filter(EmployeeModel.id == emp_id_val).first()
            if not exist and emp_no_val:
                exist = db.query(EmployeeModel).filter(
                    func.lower(func.trim(EmployeeModel.employee_no)) == emp_no_val.lower()
                ).first()
            if not exist and emp_name_val:
                exist = db.query(EmployeeModel).filter(
                    func.lower(func.trim(EmployeeModel.name)) == emp_name_val.lower()
                ).first()
            if exist:
                exist.name = emp_data.get("name", exist.name)
                if "nickname" in emp_data:
                    exist.nickname = (emp_data.get("nickname") or "").strip() or None
                if "gender" in emp_data and emp_data.get("gender"):
                    exist.gender = (emp_data.get("gender") or "male").strip().lower()
                if "religion" in emp_data:
                    exist.religion = (emp_data.get("religion") or "").strip() or None
                exist.role = emp_data.get("role", exist.role)
                if emp_data.get("level") is not None:
                    exist.level = emp_data.get("level")
                exist.status = emp_data.get("status", exist.status)
                exist.default_location = emp_data.get("defaultLocation", exist.default_location)
                exist.email = emp_email or exist.email
                if "avatarColor" in emp_data:
                    nc = _normalize_avatar_color(emp_data.get("avatarColor"))
                    if nc:
                        exist.avatar_color = nc
                elif not _normalize_avatar_color(exist.avatar_color):
                    exist.avatar_color = pick_next_avatar_color(db)
            else:
                new_emp = EmployeeModel(
                    id=emp_data.get("id"),
                    employee_no=emp_data.get("employeeNo", ""),
                    name=emp_data.get("name", ""),
                    nickname=(emp_data.get("nickname") or "").strip() or None,
                    gender=(emp_data.get("gender") or "male").strip().lower(),
                    religion=(emp_data.get("religion") or "").strip() or None,
                    role=emp_data.get("role", "Employee"),
                    level=emp_data.get("level", "Junior"),
                    status=emp_data.get("status", "active"),
                    default_location=emp_data.get("defaultLocation", "Badung"),
                    email=emp_email,
                    avatar_color=pick_next_avatar_color(db, emp_data.get("avatarColor")),
                )
                db.add(new_emp)

    # 2. Sync Shifts
    if "shifts" in payload and isinstance(payload["shifts"], list):
        active_shift_codes = {s.get("code") for s in payload["shifts"] if s.get("code")}
        if active_shift_codes:
            db.query(ShiftModel).filter(ShiftModel.code.notin_(active_shift_codes)).delete(synchronize_session=False)

        for s_data in payload["shifts"]:
            exist = db.query(ShiftModel).filter(ShiftModel.code == s_data.get("code")).first()
            if exist:
                exist.name = s_data.get("name", exist.name)
                exist.start_time = s_data.get("startTime", exist.start_time)
                exist.end_time = s_data.get("endTime", exist.end_time)
                exist.color = s_data.get("color", exist.color)
                exist.is_off = s_data.get("isOff", exist.is_off)
                exist.is_active = (s_data.get("status") == "active") if "status" in s_data else s_data.get("isActive", True)
            else:
                new_s = ShiftModel(
                    id=s_data.get("id"),
                    code=s_data.get("code", ""),
                    name=s_data.get("name", ""),
                    start_time=s_data.get("startTime", "08:00"),
                    end_time=s_data.get("endTime", "16:00"),
                    end_day_offset=s_data.get("endDayOffset", 0),
                    color=s_data.get("color", "#F9C900"),
                    is_off=s_data.get("isOff", False),
                    is_active=True
                )
                db.add(new_s)

    # 3. Sync Jobdesks
    if "jobdesks" in payload and isinstance(payload["jobdesks"], list):
        active_jd_codes = {j.get("code") for j in payload["jobdesks"] if j.get("code")}
        if active_jd_codes:
            db.query(JobdeskModel).filter(JobdeskModel.code.notin_(active_jd_codes)).delete(synchronize_session=False)

        for j_data in payload["jobdesks"]:
            exist = db.query(JobdeskModel).filter(JobdeskModel.code == j_data.get("code")).first()
            if exist:
                exist.name = j_data.get("name", exist.name)
                exist.description = j_data.get("description", exist.description)
                exist.color = j_data.get("color", exist.color)
                exist.is_active = (j_data.get("status") == "active") if "status" in j_data else j_data.get("isActive", True)
            else:
                new_j = JobdeskModel(
                    id=j_data.get("id"),
                    code=j_data.get("code", ""),
                    name=j_data.get("name", ""),
                    description=j_data.get("description", ""),
                    color=j_data.get("color", "#38BDF8"),
                    is_active=True
                )
                db.add(new_j)

    # 4. Sync Schedules
    if "schedules" in payload and isinstance(payload["schedules"], list):
        active_sched_ids = {sc.get("id") for sc in payload["schedules"] if sc.get("id")}
        if active_sched_ids:
            db.query(ScheduleModel).filter(ScheduleModel.id.notin_(active_sched_ids)).delete(synchronize_session=False)
        elif len(payload["schedules"]) == 0:
            db.query(ScheduleModel).delete(synchronize_session=False)

        for sc in payload["schedules"]:
            exist = db.query(ScheduleModel).filter(ScheduleModel.id == sc.get("id")).first()
            if exist:
                exist.shift_code = sc.get("shiftCode", exist.shift_code)
                exist.jobdesk_code = sc.get("jobdeskCode") or None
                exist.location = sc.get("location", exist.location)
                exist.agent = sc.get("agent") or None
                exist.publication_status = sc.get("publicationStatus", exist.publication_status)
                exist.note = sc.get("note")
            else:
                new_sc = ScheduleModel(
                    id=sc.get("id"),
                    employee_id=sc.get("employeeId", ""),
                    employee_name=sc.get("employeeName", ""),
                    employee_code=sc.get("employeeCode", ""),
                    date=sc.get("date", ""),
                    shift_code=sc.get("shiftCode", "OFF"),
                    jobdesk_code=sc.get("jobdeskCode") or None,
                    location=sc.get("location", "Badung"),
                    agent=sc.get("agent") or None,
                    publication_status=sc.get("publicationStatus", "Draft"),
                    note=sc.get("note")
                )
                db.add(new_sc)

    # 5. Sync Announcements
    if "announcements" in payload and isinstance(payload["announcements"], list):
        for a_data in payload["announcements"]:
            exist = db.query(AnnouncementModel).filter(AnnouncementModel.id == a_data.get("id")).first()
            if exist:
                exist.title = a_data.get("title", exist.title)
                exist.content = a_data.get("content", exist.content)
                exist.priority = a_data.get("priority", exist.priority)
                exist.status = a_data.get("status", exist.status)
            else:
                new_a = AnnouncementModel(
                    id=a_data.get("id"),
                    title=a_data.get("title", ""),
                    content=a_data.get("content", ""),
                    priority=a_data.get("priority", "Normal"),
                    author_name=a_data.get("authorName", "Administrator"),
                    status=a_data.get("status", "Published")
                )
                db.add(new_a)

    db.commit()
    return {"success": True, "message": "All data synchronized to PostgreSQL database."}

# ==========================================
# CUSTOM AGENTS (shared across all devices)
# ==========================================
def _clean_agent_list(items: list) -> list[str]:
    seen = set()
    out: list[str] = []
    for item in items:
        if not isinstance(item, str):
            continue
        name = item.strip()
        if not name:
            continue
        key = name.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(name)
    return out


def _get_custom_agents(db: Session) -> list[str]:
    p = db.query(PermissionModel).filter(PermissionModel.role == "custom_agents").first()
    if p and p.permissions_json:
        try:
            loaded = json.loads(p.permissions_json)
            if isinstance(loaded, list):
                return _clean_agent_list(loaded)
        except Exception:
            pass
    # Fallback: derive from actual assigned agents in schedules (no dummy defaults)
    rows = db.query(ScheduleModel.agent).filter(ScheduleModel.agent.isnot(None)).distinct().all()
    raw = [r[0] for r in rows if r[0] and str(r[0]).strip()]
    return sorted(_clean_agent_list(raw), key=_natural_code_key)


@router.get("/custom-agents")
def get_custom_agents(db: Session = Depends(get_db)):
    return {"success": True, "agents": _get_custom_agents(db)}


@router.put("/custom-agents")
def save_custom_agents(
    payload: dict,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv),
):
    raw = payload.get("agents") if isinstance(payload, dict) else None
    if not isinstance(raw, list):
        raise HTTPException(status_code=400, detail="Field 'agents' harus berupa array string.")
    clean = _clean_agent_list(raw)
    p = db.query(PermissionModel).filter(PermissionModel.role == "custom_agents").first()
    if p:
        p.permissions_json = json.dumps(clean)
    else:
        p = PermissionModel(role="custom_agents", permissions_json=json.dumps(clean))
        db.add(p)
    db.commit()
    return {"success": True, "agents": clean}


# ==========================================
# TELEGRAM ALERT NOTIFICATIONS
# ==========================================
@router.get("/telegram/config")
def get_telegram_config(db: Session = Depends(get_db), current_user: UserModel = Depends(get_current_user)):
    import json
    p = db.query(PermissionModel).filter(PermissionModel.role == "telegram_config").first()
    cfg = {
        "enabled": False,
        "botToken": "",
        "chatId": "",
        "chatName": ""
    }
    if p:
        try:
            loaded = json.loads(p.permissions_json)
            if isinstance(loaded, dict):
                cfg.update(loaded)
        except Exception:
            pass
    if current_user.role not in ("Admin", "SPV", "Administrator"):
        return {
            "enabled": bool(cfg.get("enabled", False)),
            "botToken": "",
            "chatId": "",
            "chatName": cfg.get("chatName", "")
        }
    return cfg

@router.post("/telegram/config")
def save_telegram_config(data: dict, db: Session = Depends(get_db), current_user: UserModel = Depends(require_admin_or_spv)):
    import json
    p = db.query(PermissionModel).filter(PermissionModel.role == "telegram_config").first()
    if p:
        p.permissions_json = json.dumps(data)
    else:
        p = PermissionModel(role="telegram_config", permissions_json=json.dumps(data))
        db.add(p)
    db.commit()
    return {"success": True}

@router.post("/telegram/send")
def send_telegram(payload: dict, db: Session = Depends(get_db), current_user: UserModel = Depends(get_current_user)):
    import urllib.request
    import json

    text = (payload.get("text") or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Teks notifikasi wajib diisi.")

    is_manager = current_user.role in ("Admin", "SPV", "Administrator")
    bot_token = (payload.get("botToken") or "").strip() if is_manager else ""
    chat_id = (payload.get("chatId") or "").strip() if is_manager else ""

    # Load shared server-side Telegram config so ALL employee accounts can trigger alerts cleanly
    if not bot_token or not chat_id:
        p = db.query(PermissionModel).filter(PermissionModel.role == "telegram_config").first()
        cfg = {}
        if p:
            try:
                cfg = json.loads(p.permissions_json) or {}
            except Exception:
                cfg = {}
        if not cfg.get("enabled"):
            return {"success": False, "error": "Notifikasi Telegram tidak aktif."}
        bot_token = (cfg.get("botToken") or "").strip()
        chat_id = (cfg.get("chatId") or "").strip()

    if not bot_token or not chat_id:
        return {"success": False, "error": "Bot Token atau Chat ID Telegram belum dikonfigurasi."}

    if not _TELEGRAM_TOKEN_REGEX.match(bot_token):
        raise HTTPException(status_code=400, detail="Format Bot Token Telegram tidak valid.")

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    body = json.dumps({"chat_id": chat_id, "text": text, "parse_mode": "HTML"}).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})

    try:
        with urllib.request.urlopen(req, timeout=8) as response:
            res_data = json.loads(response.read().decode())
            return {"success": True, "result": res_data}
    except Exception as e:
        return {"success": False, "error": str(e)}

# ==========================================
# GOOGLE SHEETS AUTO-BACKUP
# ==========================================
@router.get("/gsheets/config")
def get_gsheets_config(
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    import json
    p = db.query(PermissionModel).filter(PermissionModel.role == "gsheets_config").first()
    if p:
        try:
            return json.loads(p.permissions_json)
        except Exception:
            pass
    return {
        "enabled": False,
        "sheetUrl": "",
        "scriptUrl": "",
        "intervalMinutes": 60,
        "lastBackupAt": "-"
    }

@router.post("/gsheets/config")
def save_gsheets_config(
    data: dict,
    db: Session = Depends(get_db),
    _: UserModel = Depends(require_admin_or_spv)
):
    import json
    script_url = (data.get("scriptUrl") or "").strip()
    if script_url:
        parsed = urlparse(script_url)
        if parsed.scheme != "https" or (parsed.hostname or "").lower() not in _ALLOWED_GSHEETS_HOSTS:
            raise HTTPException(
                status_code=400,
                detail="scriptUrl harus menggunakan HTTPS dengan domain resmi Google Apps Script (script.google.com)."
            )
    p = db.query(PermissionModel).filter(PermissionModel.role == "gsheets_config").first()
    if p:
        p.permissions_json = json.dumps(data)
    else:
        p = PermissionModel(role="gsheets_config", permissions_json=json.dumps(data))
        db.add(p)
    db.commit()
    return {"success": True}

@router.post("/gsheets/backup")
def execute_gsheets_backup(
    data: dict,
    db: Session = Depends(get_db),
    actor: UserModel = Depends(require_admin_or_spv),
):
    import urllib.request
    import json

    script_url = (data.get("scriptUrl") or "").strip()
    payload = data.get("payload") or {}

    if not script_url:
        raise HTTPException(status_code=400, detail="scriptUrl wajib diisi.")

    parsed = urlparse(script_url)
    if parsed.scheme != "https" or (parsed.hostname or "").lower() not in _ALLOWED_GSHEETS_HOSTS:
        raise HTTPException(
            status_code=400,
            detail="scriptUrl harus menggunakan HTTPS dengan domain resmi Google Apps Script (script.google.com)."
        )

    try:
        purge_expired_operational_data(db, actor_name=actor.name, actor_role=actor.role)
    except Exception:
        pass

    cutoff_iso, _ = _two_year_cutoff_wita(RETENTION_YEARS)
    filtered_payload = _filter_gsheets_payload_retention(payload, cutoff_iso)

    def _post_to_apps_script(body_dict: dict) -> tuple[str, dict | None]:
        body_bytes = json.dumps(body_dict).encode("utf-8")
        req_obj = urllib.request.Request(
            script_url,
            data=body_bytes,
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req_obj, timeout=20) as response:
            text = response.read().decode("utf-8", errors="ignore")
        try:
            parsed_obj = json.loads(text)
            return text, parsed_obj if isinstance(parsed_obj, dict) else None
        except Exception:
            return text, None

    try:
        res_text, parsed_res = _post_to_apps_script(filtered_payload)
        if parsed_res is not None and parsed_res.get("ok") is False:
            err_msg = str(parsed_res.get("error") or "Google Apps Script gagal memproses backup.")
            # Auto-fallback for legacy 12-column Master_Karyawan Apps Script deployments (pre-v1.12.0)
            emps = filtered_payload.get("employees")
            if (
                ("number of columns" in err_msg.lower() or "does not match" in err_msg.lower())
                and isinstance(emps, list)
                and any(isinstance(r, list) and len(r) > 12 for r in emps)
            ):
                legacy_payload = dict(filtered_payload)
                legacy_payload["employees"] = [
                    r[:12] if isinstance(r, list) else r for r in emps
                ]
                retry_text, retry_parsed = _post_to_apps_script(legacy_payload)
                if retry_parsed is None or retry_parsed.get("ok") is not False:
                    return {
                        "success": True,
                        "result": retry_text,
                        "warning": "Backup berhasil (Master_Karyawan 12 kolom kompatibilitas lama). Update & redeploy Apps Script terbaru agar kolom Warna Profil ikut tersimpan.",
                    }
                err_msg = str(retry_parsed.get("error") or err_msg)
            return {"success": False, "error": err_msg}
        return {"success": True, "result": res_text}
    except Exception as e:
        return {"success": False, "error": str(e)}


@router.post("/gsheets/restore")
def fetch_gsheets_restore(
    data: dict,
    _: UserModel = Depends(require_admin_or_spv)
):
    import urllib.request

    script_url = (data.get("scriptUrl") or "").strip()
    if not script_url:
        raise HTTPException(status_code=400, detail="scriptUrl wajib diisi.")

    parsed = urlparse(script_url)
    if parsed.scheme != "https" or (parsed.hostname or "").lower() not in _ALLOWED_GSHEETS_HOSTS:
        raise HTTPException(
            status_code=400,
            detail="scriptUrl harus menggunakan HTTPS dengan domain resmi Google Apps Script (script.google.com)."
        )

    body = json.dumps({
        "action": "restore",
        "sheetUrl": (data.get("sheetUrl") or "").strip(),
        "spreadsheetId": (data.get("spreadsheetId") or "").strip(),
    }).encode("utf-8")
    req = urllib.request.Request(script_url, data=body, headers={"Content-Type": "application/json"})

    try:
        with urllib.request.urlopen(req, timeout=25) as response:
            res_text = response.read().decode("utf-8", errors="ignore")
            parsed_json = json.loads(res_text)
            if not isinstance(parsed_json, dict) or parsed_json.get("ok") is False:
                return {
                    "success": False,
                    "error": (parsed_json.get("error") if isinstance(parsed_json, dict) else None)
                    or "Apps Script tidak mengembalikan data restore yang valid. Pastikan script sudah di-update & redeploy.",
                }
            return {"success": True, "data": parsed_json}
    except Exception as e:
        return {"success": False, "error": str(e)}


_ALLOWED_RESTORE_SECTIONS = {
    "employees",
    "shifts",
    "jobdesks",
    "schedules",
    "requests",
    "leaves",
    "announcements",
    "holidays",
    "customAgents",
}


@router.post("/backup/restore")
def restore_from_snapshot(
    payload: dict,
    db: Session = Depends(get_db),
    admin: UserModel = Depends(require_admin),
):
    snapshot = payload.get("snapshot") if isinstance(payload, dict) else None
    if not isinstance(snapshot, dict):
        raise HTTPException(status_code=400, detail="Snapshot restore tidak valid.")

    requested_sections = payload.get("sections")
    if isinstance(requested_sections, list) and requested_sections:
        sections = [s for s in requested_sections if s in _ALLOWED_RESTORE_SECTIONS]
    else:
        sections = sorted(_ALLOWED_RESTORE_SECTIONS)

    cutoff_iso, _ = _two_year_cutoff_wita(RETENTION_YEARS)
    counts: dict[str, int] = {}
    try:
        if "employees" in sections and isinstance(snapshot.get("employees"), list):
            c = 0
            for e in snapshot["employees"]:
                emp_no = str(e.get("employeeNo") or "").strip()
                name = str(e.get("name") or "").strip()
                if not emp_no and not name:
                    continue
                exist = None
                if e.get("id"):
                    exist = db.query(EmployeeModel).filter(EmployeeModel.id == str(e["id"])).first()
                if not exist and emp_no:
                    exist = db.query(EmployeeModel).filter(EmployeeModel.employee_no == emp_no).first()
                lvl = str(e.get("level") or "Junior").strip()
                if lvl.lower() == "intership":
                    lvl = "Internship"
                if exist:
                    exist.employee_no = emp_no or exist.employee_no
                    exist.name = name or exist.name
                    exist.nickname = e.get("nickname") or None
                    exist.gender = str(e.get("gender") or exist.gender or "male")
                    exist.religion = e.get("religion") or None
                    exist.level = lvl
                    exist.role = str(e.get("role") or exist.role or "Employee")
                    exist.email = str(e.get("email") or exist.email or "")
                    exist.default_location = str(e.get("defaultLocation") or exist.default_location or "Badung")
                    exist.status = str(e.get("status") or exist.status or "active")
                    nc = _normalize_avatar_color(e.get("avatarColor"))
                    if nc:
                        exist.avatar_color = nc
                    elif not _normalize_avatar_color(exist.avatar_color):
                        exist.avatar_color = pick_next_avatar_color(db)
                else:
                    db.add(EmployeeModel(
                        id=str(e["id"]) if e.get("id") else None,
                        employee_no=emp_no or name,
                        name=name or emp_no,
                        nickname=e.get("nickname") or None,
                        gender=str(e.get("gender") or "male"),
                        religion=e.get("religion") or None,
                        level=lvl,
                        role=str(e.get("role") or "Employee"),
                        email=str(e.get("email") or ""),
                        default_location=str(e.get("defaultLocation") or "Badung"),
                        status=str(e.get("status") or "active"),
                        avatar_color=pick_next_avatar_color(db, e.get("avatarColor")),
                    ))
                c += 1
            counts["employees"] = c

        if "shifts" in sections and isinstance(snapshot.get("shifts"), list):
            c = 0
            for s in snapshot["shifts"]:
                code = str(s.get("code") or "").strip()
                if not code:
                    continue
                exist = db.query(ShiftModel).filter(ShiftModel.code == code).first()
                is_active = str(s.get("status") or "active").lower() != "inactive"
                if exist:
                    exist.name = str(s.get("name") or exist.name)
                    exist.start_time = str(s.get("startTime") or exist.start_time)
                    exist.end_time = str(s.get("endTime") or exist.end_time)
                    exist.end_day_offset = int(s.get("endDayOffset") or 0)
                    exist.color = str(s.get("color") or exist.color or "#F9C900")
                    exist.is_off = bool(s.get("isOff", exist.is_off))
                    exist.is_active = is_active
                else:
                    db.add(ShiftModel(
                        id=str(s["id"]) if s.get("id") else None,
                        code=code,
                        name=str(s.get("name") or code),
                        start_time=str(s.get("startTime") or "08:00"),
                        end_time=str(s.get("endTime") or "16:00"),
                        end_day_offset=int(s.get("endDayOffset") or 0),
                        color=str(s.get("color") or "#F9C900"),
                        is_off=bool(s.get("isOff", False)),
                        is_active=is_active,
                    ))
                c += 1
            counts["shifts"] = c

        if "jobdesks" in sections and isinstance(snapshot.get("jobdesks"), list):
            c = 0
            for j in snapshot["jobdesks"]:
                code = str(j.get("code") or "").strip()
                if not code:
                    continue
                exist = db.query(JobdeskModel).filter(JobdeskModel.code == code).first()
                is_active = str(j.get("status") or "active").lower() != "inactive"
                if exist:
                    exist.name = str(j.get("name") or exist.name)
                    exist.description = str(j.get("description") or "")
                    exist.color = str(j.get("color") or exist.color or "#38BDF8")
                    exist.is_active = is_active
                else:
                    db.add(JobdeskModel(
                        id=str(j["id"]) if j.get("id") else None,
                        code=code,
                        name=str(j.get("name") or code),
                        description=str(j.get("description") or ""),
                        color=str(j.get("color") or "#38BDF8"),
                        is_active=is_active,
                    ))
                c += 1
            counts["jobdesks"] = c

        if "schedules" in sections and isinstance(snapshot.get("schedules"), list):
            c = 0
            for sc in snapshot["schedules"]:
                dt = str(sc.get("date") or "").strip()
                emp_id = str(sc.get("employeeId") or "").strip()
                emp_code = str(sc.get("employeeCode") or "").strip()
                if not dt or (not emp_id and not emp_code):
                    continue
                if not _is_within_retention(dt, cutoff_iso):
                    continue
                exist = None
                if sc.get("id"):
                    exist = db.query(ScheduleModel).filter(ScheduleModel.id == str(sc["id"])).first()
                if not exist and emp_id:
                    exist = db.query(ScheduleModel).filter(
                        ScheduleModel.employee_id == emp_id,
                        ScheduleModel.date == dt,
                    ).first()
                if exist:
                    exist.employee_name = str(sc.get("employeeName") or exist.employee_name)
                    exist.employee_code = emp_code or exist.employee_code
                    exist.shift_code = str(sc.get("shiftCode") or exist.shift_code)
                    exist.jobdesk_code = sc.get("jobdeskCode") or None
                    exist.agent = sc.get("agent") or None
                    exist.location = sc.get("location") or None
                    exist.publication_status = str(sc.get("publicationStatus") or "Published")
                    exist.note = sc.get("note") or None
                else:
                    db.add(ScheduleModel(
                        id=str(sc["id"]) if sc.get("id") else None,
                        employee_id=emp_id or emp_code,
                        employee_name=str(sc.get("employeeName") or ""),
                        employee_code=emp_code or emp_id,
                        date=dt,
                        shift_code=str(sc.get("shiftCode") or "OFF"),
                        jobdesk_code=sc.get("jobdeskCode") or None,
                        agent=sc.get("agent") or None,
                        location=sc.get("location") or None,
                        publication_status=str(sc.get("publicationStatus") or "Published"),
                        note=sc.get("note") or None,
                    ))
                c += 1
            counts["schedules"] = c

        if "requests" in sections and isinstance(snapshot.get("requests"), list):
            c = 0
            for r in snapshot["requests"]:
                rid = str(r.get("id") or "").strip()
                work_date = str(r.get("workDate") or "").strip()
                req_type = str(r.get("requestType") or "").strip()
                if not rid or not work_date or not req_type:
                    continue
                eff_end = str(r.get("endDate") or "").strip() or work_date
                swap_d = str(r.get("swapDate") or "").strip()
                if not _is_within_retention(eff_end, cutoff_iso) and (not swap_d or not _is_within_retention(swap_d, cutoff_iso)):
                    continue
                exist = db.query(RosterRequestModel).filter(RosterRequestModel.id == rid).first()
                dow_val = r.get("daysOfWeek")
                dow_str = _serialize_days_of_week(dow_val) if isinstance(dow_val, list) else (str(dow_val).strip() or None if dow_val else None)
                if exist:
                    exist.request_type = req_type
                    exist.requester_employee_id = str(r.get("requesterEmployeeId") or exist.requester_employee_id)
                    exist.requester_name = str(r.get("requesterName") or exist.requester_name)
                    exist.replacement_employee_id = r.get("replacementEmployeeId") or None
                    exist.replacement_name = r.get("replacementName") or None
                    exist.work_date = work_date
                    exist.end_date = r.get("endDate") or None
                    exist.days_of_week = dow_str
                    exist.swap_date = r.get("swapDate") or None
                    exist.current_shift = r.get("currentShift") or None
                    exist.requested_shift = r.get("requestedShift") or None
                    exist.requested_jobdesk = r.get("requestedJobdesk") or None
                    exist.status = str(r.get("status") or exist.status)
                    exist.reason = str(r.get("reason") or "")
                    exist.rejection_reason = r.get("rejectionReason") or None
                    exist.need_review_reason = r.get("needReviewReason") or None
                else:
                    db.add(RosterRequestModel(
                        id=rid,
                        request_type=req_type,
                        requester_employee_id=str(r.get("requesterEmployeeId") or ""),
                        requester_name=str(r.get("requesterName") or ""),
                        replacement_employee_id=r.get("replacementEmployeeId") or None,
                        replacement_name=r.get("replacementName") or None,
                        work_date=work_date,
                        end_date=r.get("endDate") or None,
                        days_of_week=dow_str,
                        swap_date=r.get("swapDate") or None,
                        current_shift=r.get("currentShift") or None,
                        requested_shift=r.get("requestedShift") or None,
                        requested_jobdesk=r.get("requestedJobdesk") or None,
                        status=str(r.get("status") or "Pending Approval"),
                        reason=str(r.get("reason") or ""),
                        rejection_reason=r.get("rejectionReason") or None,
                        need_review_reason=r.get("needReviewReason") or None,
                    ))
                c += 1
            counts["requests"] = c

        if "leaves" in sections and isinstance(snapshot.get("leaves"), list):
            c = 0
            for l in snapshot["leaves"]:
                lid = str(l.get("id") or "").strip()
                start_d = str(l.get("startDate") or "").strip()
                if not lid or not start_d:
                    continue
                end_d = str(l.get("endDate") or "").strip() or start_d
                if not _is_within_retention(end_d, cutoff_iso):
                    continue
                exist = db.query(LeaveModel).filter(LeaveModel.id == lid).first()
                if exist:
                    exist.employee_id = str(l.get("employeeId") or exist.employee_id)
                    exist.employee_name = str(l.get("employeeName") or exist.employee_name)
                    exist.type = str(l.get("type") or exist.type)
                    exist.start_date = start_d
                    exist.end_date = str(l.get("endDate") or start_d)
                    exist.status = str(l.get("status") or exist.status)
                    exist.reason = str(l.get("reason") or "")
                    exist.rejection_reason = l.get("rejectionReason") or None
                    exist.need_review_reason = l.get("needReviewReason") or None
                else:
                    db.add(LeaveModel(
                        id=lid,
                        employee_id=str(l.get("employeeId") or ""),
                        employee_name=str(l.get("employeeName") or ""),
                        type=str(l.get("type") or "Cuti Tahunan"),
                        start_date=start_d,
                        end_date=str(l.get("endDate") or start_d),
                        status=str(l.get("status") or "Pending"),
                        reason=str(l.get("reason") or ""),
                        rejection_reason=l.get("rejectionReason") or None,
                        need_review_reason=l.get("needReviewReason") or None,
                    ))
                c += 1
            counts["leaves"] = c

        if "announcements" in sections and isinstance(snapshot.get("announcements"), list):
            c = 0
            for a in snapshot["announcements"]:
                title = str(a.get("title") or "").strip()
                if not title:
                    continue
                if not _is_within_retention(a.get("publishDate"), cutoff_iso):
                    continue
                aid = str(a.get("id") or "").strip()
                exist = db.query(AnnouncementModel).filter(AnnouncementModel.id == aid).first() if aid else None
                if exist:
                    exist.title = title
                    exist.content = str(a.get("content") or "")
                    exist.priority = str(a.get("priority") or "Normal")
                    exist.status = str(a.get("status") or "Published")
                    exist.author_name = str(a.get("authorName") or exist.author_name)
                else:
                    db.add(AnnouncementModel(
                        id=aid or None,
                        title=title,
                        content=str(a.get("content") or ""),
                        priority=str(a.get("priority") or "Normal"),
                        status=str(a.get("status") or "Published"),
                        author_name=str(a.get("authorName") or admin.name or "Administrator"),
                    ))
                c += 1
            counts["announcements"] = c

        if "holidays" in sections and isinstance(snapshot.get("holidays"), list):
            c = 0
            for h in snapshot["holidays"]:
                h_date = str(h.get("date") or "").strip()
                h_name = str(h.get("name") or "").strip()
                if not h_date or not h_name:
                    continue
                if not _is_within_retention(h_date, cutoff_iso):
                    continue
                kind = "important" if str(h.get("kind") or "").lower() == "important" else "holiday"
                exist = db.query(HolidayModel).filter(HolidayModel.date == h_date).first()
                if exist:
                    exist.name = h_name
                    exist.kind = kind
                else:
                    db.add(HolidayModel(date=h_date, name=h_name, kind=kind))
                c += 1
            counts["holidays"] = c

        if "customAgents" in sections and isinstance(snapshot.get("customAgents"), list):
            clean = _clean_agent_list(snapshot["customAgents"])
            p = db.query(PermissionModel).filter(PermissionModel.role == "custom_agents").first()
            if p:
                p.permissions_json = json.dumps(clean)
            else:
                db.add(PermissionModel(role="custom_agents", permissions_json=json.dumps(clean)))
            counts["customAgents"] = len(clean)

        summary = ", ".join(f"{k}={v}" for k, v in counts.items()) or "kosong"
        db.add(ActivityLogModel(
            user_name=admin.name,
            user_role=admin.role,
            action="RESTORE_BACKUP",
            details=f"Restore data dari Google Sheets ({summary})",
            ip_address="server",
            timestamp=datetime.utcnow(),
        ))
        db.commit()
        return {"success": True, "counts": counts}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Restore gagal dan di-rollback: {str(e)}")


# ==========================================
# PUBLIC READ-ONLY LIVE WORKSPACE SNAPSHOT
# ==========================================
@public_router.get("/public/live-workspace")
def get_public_live_workspace(db: Session = Depends(get_db)):
    """Read-only non-sensitive snapshot for the public Live Workspace landing page."""
    wita_now = datetime.utcnow() + timedelta(hours=8)
    today_iso = wita_now.strftime("%Y-%m-%d")
    yesterday_iso = (wita_now - timedelta(days=1)).strftime("%Y-%m-%d")
    tomorrow_iso = (wita_now + timedelta(days=1)).strftime("%Y-%m-%d")

    all_day_schedules = (
        db.query(ScheduleModel)
        .filter(ScheduleModel.date.in_([yesterday_iso, today_iso, tomorrow_iso]))
        .all()
    )
    published_schedules = [s for s in all_day_schedules if s.publication_status == "Published"]
    visible_schedules = published_schedules if published_schedules else all_day_schedules

    shifts = db.query(ShiftModel).all()
    jobdesks = db.query(JobdeskModel).all()
    employees = db.query(EmployeeModel).filter(EmployeeModel.status == "active").all()

    return {
        "schedules": [
            {
                "id": s.id,
                "employeeId": s.employee_id,
                "employeeName": s.employee_name,
                "employeeCode": s.employee_code,
                "date": s.date,
                "shiftCode": s.shift_code,
                "jobdeskCode": s.jobdesk_code,
                "location": s.location,
                "publicationStatus": s.publication_status or "Published",
            }
            for s in visible_schedules
        ],
        "shifts": [
            {
                "id": sh.id,
                "code": sh.code,
                "name": sh.name,
                "startTime": sh.start_time,
                "endTime": sh.end_time,
                "endDayOffset": sh.end_day_offset or 0,
                "color": sh.color or "#F9C900",
                "isOff": bool(sh.is_off),
                "order": 0,
                "note": "",
                "status": "active" if sh.is_active else "inactive",
            }
            for sh in shifts
        ],
        "jobdesks": [
            {
                "id": j.id,
                "code": j.code,
                "name": j.name,
                "description": "",
                "color": j.color or "#38BDF8",
                "order": 0,
                "status": "active" if j.is_active else "inactive",
            }
            for j in jobdesks
        ],
        "employees": [
            {
                "id": e.id,
                "employeeNo": e.employee_no,
                "name": e.name,
                "nickname": e.nickname,
                "gender": e.gender or "male",
                "level": e.level or "Operations",
                "defaultLocation": e.default_location or "Badung",
                "status": e.status or "active",
                "role": e.role or "Employee",
                "email": "",
                "joinDate": "",
            }
            for e in employees
        ],
    }


# ==========================================
# API KEY MANAGER (ADMIN ONLY)
# ==========================================
ALLOWED_API_SCOPES = {
    "all",
    "employees",
    "schedules",
    "shifts",
    "jobdesks",
    "requests",
    "leaves",
    "announcements",
    "holidays",
    "logs",
}


def _utc_iso(dt: Optional[datetime]) -> Optional[str]:
    if not dt:
        return None
    if dt.tzinfo is None:
        return dt.isoformat() + "Z"
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _serialize_api_key(k: ApiKeyModel) -> dict:
    try:
        scopes = json.loads(k.scopes_json or '["all"]')
        if not isinstance(scopes, list):
            scopes = ["all"]
    except Exception:
        scopes = ["all"]
    return {
        "id": k.id,
        "name": k.name,
        "keyPrefix": k.key_prefix,
        "accessMode": k.access_mode or "read",
        "scopes": scopes,
        "isActive": bool(k.is_active),
        "createdBy": k.created_by or "",
        "createdAt": _utc_iso(k.created_at),
        "lastUsedAt": _utc_iso(k.last_used_at),
        "expiresAt": _utc_iso(k.expires_at),
    }


@router.get("/api-keys")
def list_api_keys(
    db: Session = Depends(get_db),
    admin: UserModel = Depends(require_admin),
):
    rows = db.query(ApiKeyModel).order_by(ApiKeyModel.created_at.desc()).all()
    return {"success": True, "items": [_serialize_api_key(k) for k in rows]}


@router.post("/api-keys")
def create_api_key(
    payload: dict,
    db: Session = Depends(get_db),
    admin: UserModel = Depends(require_admin),
):
    name = str(payload.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Nama API Key wajib diisi.")

    access_mode = str(payload.get("accessMode") or "read").strip().lower()
    if access_mode not in ("read", "read_write"):
        raise HTTPException(status_code=400, detail="accessMode harus 'read' atau 'read_write'.")

    raw_scopes = payload.get("scopes")
    if isinstance(raw_scopes, list) and len(raw_scopes) > 0:
        scopes = [str(s).strip().lower() for s in raw_scopes if str(s).strip().lower() in ALLOWED_API_SCOPES]
        if not scopes:
            scopes = ["all"]
    else:
        scopes = ["all"]

    expires_in_days = payload.get("expiresInDays")
    expires_at = None
    if expires_in_days is not None and str(expires_in_days).strip() != "":
        try:
            days_int = int(expires_in_days)
            if days_int > 0:
                expires_at = datetime.utcnow() + timedelta(days=days_int)
        except ValueError:
            raise HTTPException(status_code=400, detail="expiresInDays harus berupa angka.")

    raw_key, key_prefix, key_hash = generate_api_key()
    import secrets as _secrets
    row = ApiKeyModel(
        id=f"key_{_secrets.token_hex(6)}",
        name=name,
        key_prefix=key_prefix,
        key_hash=key_hash,
        access_mode=access_mode,
        scopes_json=json.dumps(scopes),
        is_active=True,
        created_by=admin.name or admin.email,
        created_at=datetime.utcnow(),
        expires_at=expires_at,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    return {
        "success": True,
        "apiKey": _serialize_api_key(row),
        "rawKey": raw_key,
    }


@router.put("/api-keys/{key_id}")
def update_api_key(
    key_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    admin: UserModel = Depends(require_admin),
):
    row = db.query(ApiKeyModel).filter(ApiKeyModel.id == key_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="API Key tidak ditemukan.")

    if "name" in payload and str(payload["name"]).strip():
        row.name = str(payload["name"]).strip()
    if "isActive" in payload:
        row.is_active = bool(payload["isActive"])
    if "accessMode" in payload:
        mode = str(payload["accessMode"]).strip().lower()
        if mode in ("read", "read_write"):
            row.access_mode = mode
    if "scopes" in payload and isinstance(payload["scopes"], list):
        scopes = [str(s).strip().lower() for s in payload["scopes"] if str(s).strip().lower() in ALLOWED_API_SCOPES]
        if scopes:
            row.scopes_json = json.dumps(scopes)

    db.commit()
    db.refresh(row)
    return {"success": True, "apiKey": _serialize_api_key(row)}


@router.delete("/api-keys/{key_id}")
def delete_api_key(
    key_id: str,
    db: Session = Depends(get_db),
    admin: UserModel = Depends(require_admin),
):
    row = db.query(ApiKeyModel).filter(ApiKeyModel.id == key_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="API Key tidak ditemukan.")
    db.delete(row)
    db.commit()
    return {"success": True}


# ==========================================
# WEB PUSH (iOS PWA, Android & Desktop)
# ==========================================
@router.get("/push/vapid-public-key")
def get_push_vapid_public_key(db: Session = Depends(get_db)):
    keys = get_or_create_vapid_keys(db)
    return {"success": True, "publicKey": keys["publicKey"]}


@router.post("/push/subscribe")
def subscribe_web_push(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user),
):
    sub = payload.get("subscription") if isinstance(payload, dict) else None
    if not isinstance(sub, dict) or not upsert_subscription(db, current_user, sub):
        raise HTTPException(status_code=400, detail="Data PushSubscription tidak valid.")
    return {"success": True}


@router.post("/push/unsubscribe")
def unsubscribe_web_push(
    payload: dict,
    db: Session = Depends(get_db),
):
    endpoint = (payload.get("endpoint") or "") if isinstance(payload, dict) else ""
    remove_subscription(db, endpoint)
    return {"success": True}


# ==========================================
# DASHBOARD SUMMARY (Server-Side Aggregation)
# ==========================================
@router.get("/dashboard/summary")
def get_dashboard_summary(
    date: Optional[str] = None,
    hub: str = "All",
    db: Session = Depends(get_db),
    current_user: UserModel = Depends(get_current_user),
):
    target_date = (date or datetime.utcnow().strftime("%Y-%m-%d")).strip()
    hub_norm = (hub or "All").strip()

    active_emps = (
        db.query(EmployeeModel)
        .filter(func.lower(func.coalesce(EmployeeModel.status, "active")) == "active")
        .all()
    )
    if hub_norm != "All":
        scoped_emps = [e for e in active_emps if (e.default_location or "") == hub_norm]
    else:
        scoped_emps = active_emps

    emp_by_key = {}
    for e in active_emps:
        emp_by_key[e.id] = e
        if e.employee_no:
            emp_by_key[e.employee_no] = e

    off_shift_codes = {
        (s.code or "").strip().lower()
        for s in db.query(ShiftModel).filter(ShiftModel.is_off == True).all()
    }
    off_shift_codes.update({"off", "cuti", "ijin", "izin", "sakit", "libur", "day off", "weekoff"})

    sched_q = db.query(ScheduleModel).filter(ScheduleModel.date == target_date)
    if current_user.role == "Employee":
        sched_q = sched_q.filter(ScheduleModel.publication_status == "Published")
    day_scheds = sched_q.all()

    working_ids = set()
    off_ids = set()
    badung_working = 0
    denpasar_working = 0

    for s in day_scheds:
        emp = emp_by_key.get(s.employee_id) or emp_by_key.get(s.employee_code)
        if not emp:
            continue
        loc = s.location or emp.default_location or ""
        if hub_norm != "All" and loc != hub_norm:
            continue
        code_l = (s.shift_code or "").strip().lower()
        if code_l in off_shift_codes:
            off_ids.add(emp.id)
        else:
            working_ids.add(emp.id)
            if loc == "Badung":
                badung_working += 1
            elif loc == "Denpasar":
                denpasar_working += 1

    approved_leaves = (
        db.query(LeaveModel)
        .filter(
            LeaveModel.status == "Approved",
            LeaveModel.start_date <= target_date,
            LeaveModel.end_date >= target_date,
        )
        .all()
    )
    for lv in approved_leaves:
        emp = emp_by_key.get(lv.employee_id)
        if emp and (hub_norm == "All" or (emp.default_location or "") == hub_norm):
            if emp.id not in working_ids:
                off_ids.add(emp.id)

    scheduled_ids = working_ids | off_ids
    unscheduled_count = sum(1 for e in scoped_emps if e.id not in scheduled_ids)

    pending_requests = (
        db.query(func.count(RosterRequestModel.id))
        .filter(RosterRequestModel.status == "Pending Approval")
        .scalar()
        or 0
    )
    pending_leaves = (
        db.query(func.count(LeaveModel.id))
        .filter(LeaveModel.status.in_(["Pending", "Pending Approval"]))
        .scalar()
        or 0
    )

    return {
        "date": target_date,
        "hub": hub_norm,
        "totalEmployees": len(scoped_emps),
        "workingToday": len(working_ids),
        "offDay": len(off_ids),
        "unscheduled": unscheduled_count,
        "badungWorking": badung_working,
        "denpasarWorking": denpasar_working,
        "pendingRequests": int(pending_requests),
        "pendingLeaves": int(pending_leaves),
        "generatedAt": datetime.utcnow().isoformat() + "Z",
    }
