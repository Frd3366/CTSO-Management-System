from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
import logging
import threading
import time
from .config import settings
from .routers import auth, api_router
from .database import engine, Base, SessionLocal
from .sso_workspace import publish_workspace_release

logger = logging.getLogger("cms.main")

# Auto create tables if not present (safe for multi-worker startup)
try:
    Base.metadata.create_all(bind=engine)
except Exception:
    pass

# Auto migrate schema for existing databases
try:
    with engine.connect() as conn:
        conn.execute(text("ALTER TABLE schedules ADD COLUMN IF NOT EXISTS note TEXT;"))
        conn.execute(text("ALTER TABLE schedules ADD COLUMN IF NOT EXISTS agent VARCHAR;"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login TIMESTAMP;"))
        conn.execute(text("ALTER TABLE employees ADD COLUMN IF NOT EXISTS level VARCHAR DEFAULT 'Junior';"))
        conn.execute(text("ALTER TABLE employees ADD COLUMN IF NOT EXISTS nickname VARCHAR;"))
        conn.execute(text("ALTER TABLE employees ADD COLUMN IF NOT EXISTS gender VARCHAR DEFAULT 'male';"))
        for col_sql in (
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS status VARCHAR DEFAULT 'active';",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER DEFAULT 1;",
            "ALTER TABLE employees ADD COLUMN IF NOT EXISTS religion VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS end_date VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS days_of_week VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS swap_date VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS current_shift VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS replacement_current_shift VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS swap_current_shift VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS swap_replacement_current_shift VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS rejection_reason TEXT;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS need_review_reason TEXT;",
            "ALTER TABLE leave_records ADD COLUMN IF NOT EXISTS rejection_reason TEXT;",
            "ALTER TABLE leave_records ADD COLUMN IF NOT EXISTS need_review_reason TEXT;",
            "ALTER TABLE holidays ADD COLUMN IF NOT EXISTS kind VARCHAR DEFAULT 'holiday';",
            "ALTER TABLE employees ADD COLUMN IF NOT EXISTS avatar_color VARCHAR;",
        ):
            try:
                conn.execute(text(col_sql))
            except Exception:
                pass
        conn.execute(text("DELETE FROM shift_master WHERE code = 'Middle' OR name = 'Mid-Day Flex';"))
        conn.execute(text("DELETE FROM users WHERE LOWER(TRIM(email)) LIKE '%@ctso.net';"))
        conn.execute(text("UPDATE employees SET level = 'Internship' WHERE LOWER(TRIM(level)) = 'intership';"))
        conn.commit()
except Exception:
    pass

# Backfill permanent avatar_color for any existing employee missing one
try:
    from sqlalchemy import or_
    from .models import EmployeeModel
    _db = SessionLocal()
    try:
        missing = (
            _db.query(EmployeeModel)
            .filter(or_(EmployeeModel.avatar_color.is_(None), EmployeeModel.avatar_color == ""))
            .order_by(EmployeeModel.created_at.asc(), EmployeeModel.employee_no.asc(), EmployeeModel.id.asc())
            .all()
        )
        if missing:
            for _emp in missing:
                _emp.avatar_color = api_router.pick_next_avatar_color(_db)
                _db.flush()
            _db.commit()
    except Exception:
        _db.rollback()
    finally:
        _db.close()
except Exception:
    pass

app = FastAPI(
    title=settings.PROJECT_NAME,
    version="1.0.0",
    description="CTSO Management System (CMS) Backend API"
)

# CORS Middleware (disable credentials when wildcard origin is configured)
cors_origins = settings.cors_list
allow_credentials = cors_origins != ["*"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=allow_credentials,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "X-API-Key", "If-None-Match"],
    expose_headers=["ETag"],
)

# Mount routers
app.include_router(auth.router, prefix="/api")
app.include_router(api_router.public_router, prefix="/api")
app.include_router(api_router.router, prefix="/api")

@app.on_event("startup")
def start_workspace_sync_worker():
    if not settings.sso_enabled:
        return

    def _run():
        time.sleep(3)
        published = False
        while True:
            try:
                with engine.connect() as conn:
                    # Advisory lock prevents duplicate sync/publish across multiple uvicorn workers
                    acquired = conn.execute(text("SELECT pg_try_advisory_lock(5202026)")).scalar()
                    if not acquired:
                        return
                    if not published:
                        published = publish_workspace_release(
                            app.version,
                            "Integrasi SSO & Sinkron Identitas WorkSpace",
                            [
                                "Login with CTSO WorkSpace (v5.1+ grant & v5.2 ctsoRole Staff/SPV/Admin)",
                                "Sinkronisasi identitas & status aktif dari CTSO WorkSpace",
                                "Sign out di WorkSpace otomatis mengeluarkan sesi CMS",
                            ],
                        )
                    while True:
                        conn.execute(text("SELECT 1"))
                        db = SessionLocal()
                        try:
                            auth.sync_workspace_identities(db)
                        except Exception as e:
                            logger.warning("[workspace-sync] %s", e)
                        finally:
                            db.close()
                        time.sleep(600)
            except Exception as e:
                logger.warning("[workspace-sync] reconnecting after error: %s", e)
                time.sleep(60)

    threading.Thread(target=_run, name="workspace-sync", daemon=True).start()


@app.on_event("startup")
def start_retention_worker():
    def _run():
        time.sleep(5)
        while True:
            try:
                with engine.connect() as conn:
                    # Advisory lock prevents duplicate purge across multiple uvicorn workers
                    acquired = conn.execute(text("SELECT pg_try_advisory_lock(5202027)")).scalar()
                    if not acquired:
                        return
                    while True:
                        conn.execute(text("SELECT 1"))
                        db = SessionLocal()
                        try:
                            res = api_router.purge_expired_operational_data(db)
                            if res.get("totalDeleted", 0) > 0:
                                logger.info(
                                    "[retention-purge] deleted %s rows older than %s: %s",
                                    res["totalDeleted"],
                                    res["cutoffDate"],
                                    res["deleted"],
                                )
                        except Exception as e:
                            logger.warning("[retention-purge] %s", e)
                        finally:
                            db.close()
                        time.sleep(86400)
            except Exception as e:
                logger.warning("[retention-purge] reconnecting after error: %s", e)
                time.sleep(300)

    threading.Thread(target=_run, name="retention-purge", daemon=True).start()


@app.get("/api/health")
def health_check():
    return {
        "ok": True,
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "version": app.version,
        "database": "connected"
    }

@app.get("/")
def root():
    return {
        "message": "CTSO Management System (CMS) API is running. Access endpoints via /api/."
    }
