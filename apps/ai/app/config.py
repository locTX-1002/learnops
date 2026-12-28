from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    internal_api_key: str
    llm_provider: str
    llm_api_key: str
    llm_model: str
    llm_timeout_seconds: float
    llm_base_url: str
    version: str

    @staticmethod
    def from_env() -> "Settings":
        provider = os.getenv("LLM_PROVIDER", "gemini").strip().lower()
        default_base = (
            "https://generativelanguage.googleapis.com"
            if provider == "gemini"
            else "https://api.groq.com/openai"
        )
        default_model = "gemini-2.0-flash" if provider == "gemini" else "llama-3.3-70b-versatile"
        raw_timeout = os.getenv("LLM_TIMEOUT_SECONDS", "30").strip()
        try:
            timeout = max(1.0, min(60.0, float(raw_timeout)))
        except ValueError:
            timeout = 30.0

        return Settings(
            internal_api_key=os.getenv("INTERNAL_API_KEY", ""),
            llm_provider=provider,
            llm_api_key=os.getenv("LLM_API_KEY", ""),
            llm_model=os.getenv("LLM_MODEL", default_model).strip(),
            llm_timeout_seconds=timeout,
            llm_base_url=os.getenv("LLM_BASE_URL", default_base).strip().rstrip("/"),
            version=os.getenv("RENDER_GIT_COMMIT", "local"),
        )
