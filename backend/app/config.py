from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    env: str = "development"  # development | test | production
    database_url: str
    db_pool_max: int = 10

    # Supabase auth: JWTs are verified with the legacy HS256 secret if set, otherwise via JWKS.
    supabase_url: str = ""
    supabase_jwt_secret: str = ""
    supabase_service_role_key: str = ""  # server-only: used for team invites

    cors_origins: str = "http://localhost:3000"
    app_base_url: str = "http://localhost:3000"
    api_base_url: str = "http://localhost:8000"

    # Fernet key for integration secrets (python -c "from cryptography.fernet import Fernet;print(Fernet.generate_key().decode())")
    encryption_key: str

    # AI
    ai_provider: str = "gemini"  # gemini | openai | mock (mock only allowed outside production)
    ai_model: str = "gemini-2.5-flash-lite"
    ai_embeddings: bool = False
    gemini_api_key: str = ""
    openai_api_key: str = ""
    ai_max_output_tokens: int = 500
    ai_history_messages: int = 10
    ai_timeout_seconds: float = 20.0

    # WhatsApp Cloud API (platform-level app; each institute connects its own number)
    wa_app_secret: str = ""
    wa_verify_token: str = ""
    wa_graph_version: str = "v21.0"
    wa_api_base: str = "https://graph.facebook.com"

    # Email (Resend). Empty = notifications stay in-app only.
    resend_api_key: str = ""
    email_from: str = "AdmitFlow AI <no-reply@example.com>"

    run_worker: bool = True
    worker_interval_seconds: int = 60

    @property
    def is_production(self) -> bool:
        return self.env == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
