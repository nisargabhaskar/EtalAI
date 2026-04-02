from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str

    ollama_base_url: str = "http://localhost:11434"
    llm_model: str = "mistral"
    embeddings_model: str = "bge-m3"

    upload_dir: str = "./uploads"
    top_k: int = 6


settings = Settings()

