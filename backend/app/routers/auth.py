from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import func
from datetime import datetime
import uuid
from ..database import get_db
from ..models import UserModel, EmployeeModel
from ..schemas import LoginRequest, TokenResponse, UserCreate, PasswordUpdate
from ..security import (
    verify_password,
    get_password_hash,
    create_access_token,
    get_current_user,
    require_admin
)

router = APIRouter(prefix="/auth", tags=["auth"])

@router.post("/login", response_model=TokenResponse)
def login(req: LoginRequest, db: Session = Depends(get_db)):
    clean_input = (req.email or "").strip()
    clean_lower = clean_input.lower()
    if not clean_input:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email atau User ID wajib diisi."
        )

    # 1. Direct email match or admin alias
    user = None
    if clean_lower in ["admin", "ctso-admin", "administrator"]:
        user = db.query(UserModel).filter(func.lower(func.trim(UserModel.email)) == "admin@ctso.net").first()
    else:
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

    # Record real-time login timestamp
    user.last_login = datetime.utcnow()
    db.commit()
    db.refresh(user)

    token = create_access_token({
        "sub": user.id,
        "email": user.email,
        "role": user.role,
        "name": user.name
    })

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "role": user.role,
            "employeeId": user.employee_id,
            "lastLogin": user.last_login.isoformat() + "Z" if user.last_login else None
        }
    }

@router.get("/users")
def get_users(db: Session = Depends(get_db), current_user: UserModel = Depends(get_current_user)):
    users = db.query(UserModel).all()
    return [
        {
            "id": u.id,
            "email": u.email,
            "name": u.name,
            "role": u.role,
            "employeeId": u.employee_id,
            "lastLogin": u.last_login.isoformat() + "Z" if u.last_login else None,
            "createdAt": u.created_at.isoformat() if u.created_at else None
        }
        for u in users
    ]

@router.post("/register")
def register(req: UserCreate, db: Session = Depends(get_db)):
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

    emp_no = req.employee_id or f"CTSO-{uuid.uuid4().hex[:4].upper()}"

    # Public self-registration is strictly restricted to the Employee role
    safe_role = "Employee"
    safe_level = "Junior"

    emp = EmployeeModel(
        employee_no=emp_no,
        name=clean_name,
        role=safe_role,
        level=safe_level,
        status="active",
        default_location="Badung",
        email=clean_email
    )
    db.add(emp)
    db.commit()
    db.refresh(emp)

    user = UserModel(
        email=clean_email,
        name=clean_name,
        password_hash=get_password_hash(req.password),
        role=safe_role,
        employee_id=emp.employee_no
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token({
        "sub": user.id,
        "email": user.email,
        "role": user.role,
        "name": user.name
    })

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "role": user.role,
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
    existing = db.query(UserModel).filter(UserModel.email == clean_email).first()
    if existing:
        if not is_admin and existing.role in ("Admin", "Administrator"):
            raise HTTPException(status_code=403, detail="Tidak memiliki izin untuk mengubah akun Administrator.")
        existing.name = req.name.strip()
        existing.role = requested_role or existing.role
        if req.employee_id:
            existing.employee_id = req.employee_id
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

    user = UserModel(
        email=clean_email,
        name=req.name.strip(),
        password_hash=get_password_hash(req.password),
        role=requested_role,
        employee_id=req.employee_id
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
            "employeeId": user.employee_id
        }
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
    if not user and clean_email:
        user = db.query(UserModel).filter(func.lower(func.trim(UserModel.email)) == clean_email).first()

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
    if user.email == "admin@ctso.net":
        raise HTTPException(status_code=400, detail="Akun Super Admin utama tidak dapat dihapus.")
    db.delete(user)
    db.commit()
    return {"success": True}
