"""
Application configuration for MedicalAI Suite.
Loaded from environment variables or .env file.
"""

from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(Path(__file__).resolve().parent.parent / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ── Application ──
    APP_NAME: str = "MedicalAI — Clinical Radiology Suite"
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"

    # ── Authentication & Security ──
    JWT_SECRET_KEY: str = "change-me-in-production"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440  # 24 hours
    COOKIE_SECURE: bool = False
    CORS_ALLOWED_ORIGINS: list[str] = [
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:5175",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
        "http://127.0.0.1:5175",
    ]

    # ── File Storage Vault (Phase 1) ──
    BASE_DIR: Path = Path(__file__).resolve().parent.parent
    STORAGE_VAULT_DIR: Path = BASE_DIR / "storage" / "radiology_vault"
    MAX_UPLOAD_SIZE_MB: int = 150

    # ── Database ──
    # SQLite default anchored to backend directory for absolute stability
    DATABASE_PATH: Path = Path(__file__).resolve().parent.parent / "medicalai.db"
    DATABASE_URL: str = ""

    def get_database_url(self) -> str:
        if self.DATABASE_URL and not self.DATABASE_URL.startswith("sqlite+aiosqlite:///."):
            return self.DATABASE_URL
        abs_db = self.DATABASE_PATH.as_posix()
        return f"sqlite+aiosqlite:///{abs_db}"

    # ── Local AI Model Gateway (Strictly Local) ──
    LOCAL_AI_BASE_URL: str = "http://127.0.0.1:4000"
    LOCAL_AI_API_KEY: str = ""
    LOCAL_AI_MODEL: str = "medgemma"
    LOCAL_EMBED_MODEL: str = "embed"

    # ── Enterprise AI Delivery Modes (Self-Deployed Tailscale / On-Premises ONLY) ──
    STRICT_LOCAL_AI_ONLY: bool = True
    DEBUG_AI_RAW_LOGS: bool = False
    ACTIVE_DEPLOYMENT_MODE: str = "on_premises_server"  # Strictly self-deployed local/Tailscale server
    ON_PREMISES_SERVER_URL: str = "http://127.0.0.1:4000"
    ON_PREMISES_MODEL_TAG: str = "medgemma"
    COMPANY_CLOUD_GATEWAY_URL: str = ""
    COMPANY_CLOUD_AUTH_TOKEN: str = ""

    # Legacy compatibility fields (cloud vision disabled to ensure zero external PHI egress)
    ACTIVE_AI_ENGINE: str = "local_llm"
    USE_CLOUD_VISION: bool = False
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-1.5-flash"
    CUSTOM_AI_API_KEY: str = ""
    CUSTOM_AI_PROVIDER: str = "local"
    OPENAI_API_KEY: str = ""
    ANTHROPIC_API_KEY: str = ""

    # ── Local Ollama Fallback ──
    OLLAMA_BASE_URL: str = "http://127.0.0.1:11434"
    CLINICAL_VISION_MODEL: str = "medgemma:latest"

    # ── Preprocessing & OpenCV CLAHE ──
    CLAHE_CLIP_LIMIT: float = 2.0
    CLAHE_TILE_GRID_SIZE: int = 8
    MAX_DICOM_KEYFRAMES: int = 12


settings = Settings()

# Ensure vault directory exists
settings.STORAGE_VAULT_DIR.mkdir(parents=True, exist_ok=True)

# ── Runtime AI Config Persistence ──
CONFIG_FILE = settings.BASE_DIR / "storage" / "ai_runtime_config.json"

def detect_ai_provider(key: str) -> str:
    clean = (key or "").strip()
    if clean.startswith("sk-ant-"):
        return "anthropic"
    if clean.startswith("sk-"):
        return "openai"
    return "gemini"

def load_ai_runtime_config():
    if CONFIG_FILE.exists():
        try:
            import json
            with open(CONFIG_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                # Enforce zero external cloud PHI egress when STRICT_LOCAL_AI_ONLY is enabled
                settings.ACTIVE_DEPLOYMENT_MODE = "on_premises_server"
                settings.ACTIVE_AI_ENGINE = "local_llm"
                settings.USE_CLOUD_VISION = False

                onprem = data.get("on_premises_config", {})
                if onprem.get("server_url"):
                    settings.ON_PREMISES_SERVER_URL = onprem["server_url"]
                    settings.LOCAL_AI_BASE_URL = onprem["server_url"]
                if onprem.get("model_tag"):
                    settings.ON_PREMISES_MODEL_TAG = onprem["model_tag"]
                    settings.LOCAL_AI_MODEL = onprem["model_tag"]
        except Exception as e:
            print(f"[Config] Error loading ai_runtime_config.json: {e}")

def save_ai_runtime_config(
    deployment_mode: str = "on_premises_server",
    on_premises_url: str = None,
    on_premises_model: str = None,
    company_gateway_url: str = None,
    company_auth_token: str = None,
    **kwargs
):
    try:
        import json
        # Strictly pin execution to self-deployed Tailscale/on-premises model
        settings.ACTIVE_DEPLOYMENT_MODE = "on_premises_server"
        settings.ACTIVE_AI_ENGINE = "local_llm"
        settings.USE_CLOUD_VISION = False

        if on_premises_url:
            settings.ON_PREMISES_SERVER_URL = on_premises_url.strip()
            settings.LOCAL_AI_BASE_URL = on_premises_url.strip()
        if on_premises_model:
            settings.ON_PREMISES_MODEL_TAG = on_premises_model.strip()
            settings.LOCAL_AI_MODEL = on_premises_model.strip()

        data = {
            "active_deployment_mode": "on_premises_server",
            "on_premises_config": {
                "server_url": settings.ON_PREMISES_SERVER_URL,
                "model_tag": settings.ON_PREMISES_MODEL_TAG,
                "status": "online"
            },
            "company_cloud_config": {
                "disabled": True,
                "status": "disabled_for_phi_privacy"
            }
        }
        CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
        with open(CONFIG_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
        print(f"[Config] Enterprise AI config saved: mode={settings.ACTIVE_DEPLOYMENT_MODE}")
    except Exception as e:
        print(f"[Config] Error saving ai_runtime_config.json: {e}")

# Load saved runtime config on import
load_ai_runtime_config()
