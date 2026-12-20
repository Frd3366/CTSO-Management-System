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
            "email": e.email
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
    _: UserModel = Depends(require_admin_or_spv)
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
            linked_user.role = updates["role"]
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
        PermissionModel.role.notin_(["telegram_config", "gsheets_config"])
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
    if role in ("telegram_config", "gsheets_config"):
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
            "email": e.email or ""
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
                    email=emp_email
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
    _: UserModel = Depends(require_admin_or_spv)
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

    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(script_url, data=body, headers={"Content-Type": "application/json"})

    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            res_text = response.read().decode("utf-8", errors="ignore")
            return {"success": True, "result": res_text}
    except Exception as e:
        return {"success": False, "error": str(e)}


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
