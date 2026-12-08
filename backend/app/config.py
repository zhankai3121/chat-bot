import secrets
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "DentFlow AI — 牙醫智能客服中台"
    SECRET_KEY: str = secrets.token_hex(32)
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720  # 12 hours
    DATABASE_URL: str = "sqlite:///./data/clinic.db"
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8090,http://127.0.0.1:8090"
    DEMO_MODE: bool = False
    INIT_ADMIN_PASSWORD: str = ""
    INIT_EDITOR_PASSWORD: str = ""
    INIT_AGENT_PASSWORD: str = ""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


settings = Settings()
