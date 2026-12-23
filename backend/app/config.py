import logging
import os
from typing import Union, List
from pydantic_settings import BaseSettings

logger = logging.getLogger("cms.config")

DEFAULT_INSECURE_SECRET = "ctso-cms-super-secret-key-production-change-me"

class Settings(BaseSettings):
    PROJECT_NAME: str = "CTSO Management System (CMS)"
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL",
        "postgresql://cms_user:cms_password@127.0.0.1:5432/cms_db"
    )
    SECRET_KEY: str = os.getenv("SECRET_KEY", DEFAULT_INSECURE_SECRET)
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", str(60 * 24 * 7)))  # 7 days (1 week)
    PORT: int = int(os.getenv("PORT", "8001"))
    CORS_ORIGINS: Union[str, List[str]] = os.getenv("CORS_ORIGINS", "*")

    # Database connection pool tuning for concurrent users (4 workers x 18 max = 72 < 100 PostgreSQL default)
    DB_POOL_SIZE: int = int(os.getenv("DB_POOL_SIZE", "8"))
    DB_MAX_OVERFLOW: int = int(os.getenv("DB_MAX_OVERFLOW", "10"))
    DB_POOL_TIMEOUT: int = int(os.getenv("DB_POOL_TIMEOUT", "30"))
    DB_POOL_RECYCLE: int = int(os.getenv("DB_POOL_RECYCLE", "1800"))
    ENVIRONMENT: str = os.getenv("ENVIRONMENT", os.getenv("ENV", "development")).strip().lower()

    # CTSO WorkSpace SSO (v5.1 per-app grant flow)
    WORKSPACE_URL: str = os.getenv("WORKSPACE_URL", "")
    WORKSPACE_KEY: str = os.getenv("WORKSPACE_KEY", "")
    SSO_APP: str = os.getenv("SSO_APP", "cms")
    WORKSPACE_PUBLIC_URL: str = os.getenv("WORKSPACE_PUBLIC_URL", "")

    @property
    def sso_enabled(self) -> bool:
        return bool(self.WORKSPACE_URL.strip() and self.WORKSPACE_KEY.strip())

    @property
    def cors_list(self) -> List[str]:
        if isinstance(self.CORS_ORIGINS, list):
            return self.CORS_ORIGINS
        if self.CORS_ORIGINS == "*":
            return ["*"]
        return [x.strip() for x in self.CORS_ORIGINS.split(",") if x.strip()]

    class Config:
        env_file = ".env"
        extra = "ignore"

settings = Settings()

if settings.SECRET_KEY in (
    DEFAULT_INSECURE_SECRET,
    "ctso_cms_super_secret_jwt_key_coolify_change_me_in_production",
):
    if settings.ENVIRONMENT == "production":
        raise RuntimeError(
            "[SECURITY ERROR] Default SECRET_KEY cannot be used when ENVIRONMENT=production. "
            "Set a strong random SECRET_KEY environment variable."
        )
    logger.warning(
        "[SECURITY WARNING] Default SECRET_KEY is in use! "
        "Set a strong random SECRET_KEY environment variable in production."
    )

if settings.cors_list == ["*"]:
    logger.warning(
        "[SECURITY WARNING] CORS_ORIGINS is set to '*'. "
        "Restrict CORS_ORIGINS to your official CMS domain in production."
    )

