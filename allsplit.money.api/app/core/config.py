from functools import lru_cache
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Bill Split App"
    environment: str = "development"
    debug: bool = False

    mongodb_uri: str = "mongodb://localhost:27017"
    mongodb_db_name: str = "allsplit_db"

    secret_key: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24

    require_jwt_auth: bool = False
    otp_test_mode: bool = True
    otp_test_value: str = "123456"
    otp_expire_minutes: int = 5

    enable_sms: bool = False
    enable_whatsapp: bool = False
    enable_push_notifications: bool = False

    cors_origins: str = "*"

    gemini_api_key: str = ""
    gemini_model: str = "gemini-helium"
    gemini_timeout_seconds: float = 60.0
    # Thinking tokens count toward max output, so keep this cap generous.
    gemini_thinking_level: str = "low"  # minimal | low | medium | high, or empty for model default
    gemini_max_output_tokens: int = 8192
    gemini_max_image_side: int = 1600

    @property
    def cors_origin_list(self) -> List[str]:
        if self.cors_origins.strip() == "*":
            return ["*"]
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
