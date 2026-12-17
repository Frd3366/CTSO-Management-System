from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from .config import settings
from .routers import auth, api_router
from .database import engine, Base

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
            "ALTER TABLE employees ADD COLUMN IF NOT EXISTS religion VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS swap_date VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS current_shift VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS replacement_current_shift VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS swap_current_shift VARCHAR;",
            "ALTER TABLE roster_requests ADD COLUMN IF NOT EXISTS swap_replacement_current_shift VARCHAR;",
            "ALTER TABLE holidays ADD COLUMN IF NOT EXISTS kind VARCHAR DEFAULT 'holiday';",
        ):
            try:
                conn.execute(text(col_sql))
            except Exception:
                pass
        conn.execute(text("DELETE FROM shift_master WHERE code = 'Middle' OR name = 'Mid-Day Flex';"))
        conn.commit()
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
    allow_headers=["Authorization", "Content-Type", "Accept"],
)

# Mount routers
app.include_router(auth.router, prefix="/api")
app.include_router(api_router.public_router, prefix="/api")
app.include_router(api_router.router, prefix="/api")

@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "database": "connected"
    }

@app.get("/")
def root():
    return {
        "message": "CTSO Management System (CMS) API is running. Access endpoints via /api/."
    }
