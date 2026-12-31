from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Protocol
import httpx

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .config import Settings
from .schemas import QuizQuestion, RoadmapDraftWeek, TokenUsage

# Từng đoạn chữ, rồi tới số token nhà cung cấp báo (BR-12) nếu có.
ChatEvent = str | TokenUsage


class _RoadmapDraftPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=120)
    summary: str = Field(min_length=1, max_length=500)
    weeks: list[RoadmapDraftWeek] = Field(min_length=1, max_length=12)


class ProviderError(Exception):
    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


class ProviderRateLimitedError(ProviderError):
    def __init__(self, message: str = "LLM provider rate limit reached.") -> None:
        super().__init__(429, "ai_rate_limited", message)


class ProviderNotConfiguredError(ProviderError):
    def __init__(self, message: str = "LLM provider API key is not configured.") -> None:
        super().__init__(503, "ai_unavailable", message)


class LlmProvider(Protocol):
    async def generate_quiz(
        self, system_prompt: str, user_prompt: str, model_override: str | None = None
    ) -> tuple[list[QuizQuestion], TokenUsage, str]: ...

    async def generate_roadmap(
        self, system_prompt: str, user_prompt: str, model_override: str | None = None
    ) -> tuple[str, str, list[RoadmapDraftWeek], TokenUsage, str]: ...

    def stream_chat(
        self, system_prompt: str, user_prompt: str, model_override: str | None = None
    ) -> AsyncIterator[ChatEvent]: ...


def gemini_usage(meta: dict) -> TokenUsage:
    """Token suy nghĩ của model cũng bị tính, nên phần ra lấy tổng trừ phần vào."""
    sent = int(meta.get("promptTokenCount") or 0)
    total = int(meta.get("totalTokenCount") or 0)
    return TokenUsage(input_tokens=sent, output_tokens=max(int(meta.get("candidatesTokenCount") or 0), total - sent))


def openai_usage(meta: dict) -> TokenUsage:
    return TokenUsage(
        input_tokens=int(meta.get("prompt_tokens") or 0), output_tokens=int(meta.get("completion_tokens") or 0)
    )


def _strip_code_fences(raw_text: str) -> str:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        cleaned = "\n".join(line for line in lines if not line.strip().startswith("```")).strip()
    return cleaned


def parse_quiz_json(raw_text: str) -> list[QuizQuestion]:
    payload = json.loads(_strip_code_fences(raw_text))
    raw_items = payload.get("questions") if isinstance(payload, dict) else None
    if not isinstance(raw_items, list) or not raw_items:
        raise ProviderError(502, "ai_invalid_response", "Provider returned empty or malformed quiz JSON.")
    return [QuizQuestion.model_validate(item) for item in raw_items]


def parse_roadmap_json(raw_text: str) -> tuple[str, str, list[RoadmapDraftWeek]]:
    try:
        payload = json.loads(_strip_code_fences(raw_text))
        parsed = _RoadmapDraftPayload.model_validate(payload)
    except (ValueError, ValidationError) as exc:
        raise ProviderError(502, "ai_invalid_response", "Provider returned malformed roadmap draft JSON.") from exc
    return parsed.title, parsed.summary, parsed.weeks


class HttpLlmProvider:
    """Client httpx không retry tự động (C4 mục 5); báo rõ 429 để API kích hoạt tạm ngưng toàn hệ thống."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self._settings = settings
        self._client = client

    def _resolve_key(self) -> str:
        key = self._settings.llm_api_key.strip()
        if not key:
            raise ProviderNotConfiguredError()
        return key

    def _build_client(self) -> tuple[httpx.AsyncClient, bool]:
        if self._client is not None:
            return self._client, False
        return httpx.AsyncClient(timeout=self._settings.llm_timeout_seconds), True

    async def _generate_json(
        self,
        system_prompt: str,
        user_prompt: str,
        model_override: str | None = None,
    ) -> tuple[str, TokenUsage, str]:
        api_key = self._resolve_key()
        model = (model_override or self._settings.llm_model).strip()
        client, owns_client = self._build_client()
        try:
            if self._settings.llm_provider == "gemini":
                url = f"{self._settings.llm_base_url}/v1beta/models/{model}:generateContent"
                headers = {"x-goog-api-key": api_key, "content-type": "application/json"}
                body = {
                    "system_instruction": {"parts": [{"text": system_prompt}]},
                    "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                    "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
                }
                response = await client.post(url, headers=headers, json=body)
                self._check_status(response)
                data = response.json()
                text = data["candidates"][0]["content"]["parts"][0]["text"]
                usage = gemini_usage(data.get("usageMetadata") or {})
            else:
                url = f"{self._settings.llm_base_url}/v1/chat/completions"
                headers = {"authorization": f"Bearer {api_key}", "content-type": "application/json"}
                body = {
                    "model": model,
                    "temperature": 0.2,
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                }
                response = await client.post(url, headers=headers, json=body)
                self._check_status(response)
                data = response.json()
                text = data["choices"][0]["message"]["content"]
                usage = openai_usage(data.get("usage") or {})

            return text, usage, model
        except ProviderError:
            raise
        except httpx.TimeoutException as exc:
            raise ProviderError(504, "ai_timeout", "LLM provider timed out.") from exc
        except (httpx.HTTPError, KeyError, IndexError, ValueError) as exc:
            raise ProviderError(502, "ai_unavailable", "LLM provider request failed.") from exc
        finally:
            if owns_client:
                await client.aclose()

    async def generate_quiz(
        self,
        system_prompt: str,
        user_prompt: str,
        model_override: str | None = None,
    ) -> tuple[list[QuizQuestion], TokenUsage, str]:
        text, usage, model = await self._generate_json(system_prompt, user_prompt, model_override)
        return parse_quiz_json(text), usage, model

    async def generate_roadmap(
        self,
        system_prompt: str,
        user_prompt: str,
        model_override: str | None = None,
    ) -> tuple[str, str, list[RoadmapDraftWeek], TokenUsage, str]:
        text, usage, model = await self._generate_json(system_prompt, user_prompt, model_override)
        title, summary, weeks = parse_roadmap_json(text)
        return title, summary, weeks, usage, model

    async def stream_chat(
        self,
        system_prompt: str,
        user_prompt: str,
        model_override: str | None = None,
    ) -> AsyncIterator[ChatEvent]:
        api_key = self._resolve_key()
        model = (model_override or self._settings.llm_model).strip()
        client, owns_client = self._build_client()
        try:
            if self._settings.llm_provider == "gemini":
                url = f"{self._settings.llm_base_url}/v1beta/models/{model}:streamGenerateContent?alt=sse"
                headers = {"x-goog-api-key": api_key, "content-type": "application/json"}
                body = {
                    "system_instruction": {"parts": [{"text": system_prompt}]},
                    "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                    "generationConfig": {"temperature": 0.4},
                }
            else:
                url = f"{self._settings.llm_base_url}/v1/chat/completions"
                headers = {"authorization": f"Bearer {api_key}", "content-type": "application/json"}
                body = {
                    "model": model,
                    "stream": True,
                    "stream_options": {"include_usage": True},
                    "temperature": 0.4,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                }

            async with client.stream("POST", url, headers=headers, json=body) as response:
                if response.status_code == 429:
                    raise ProviderRateLimitedError()
                if response.status_code >= 400:
                    raise ProviderError(502, "ai_unavailable", "LLM provider stream failed.")
                usage: TokenUsage | None = None
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    payload = line[5:].strip()
                    if not payload or payload == "[DONE]":
                        continue
                    delta, reported = self._read_chunk(payload)
                    usage = reported or usage
                    if delta:
                        yield delta
                if usage:
                    yield usage
        except ProviderError:
            raise
        except httpx.TimeoutException as exc:
            raise ProviderError(504, "ai_timeout", "LLM provider stream timed out.") from exc
        except httpx.HTTPError as exc:
            raise ProviderError(502, "ai_unavailable", "LLM provider stream failed.") from exc
        finally:
            if owns_client:
                await client.aclose()

    def _read_chunk(self, raw_json: str) -> tuple[str, TokenUsage | None]:
        try:
            data = json.loads(raw_json)
        except ValueError:
            return "", None
        if not isinstance(data, dict):
            return "", None
        if self._settings.llm_provider == "gemini":
            meta = data.get("usageMetadata")
            return self._extract_delta(data), gemini_usage(meta) if meta else None
        meta = data.get("usage")
        return self._extract_delta(data), openai_usage(meta) if meta else None

    def _extract_delta(self, data: dict) -> str:
        if self._settings.llm_provider == "gemini":
            candidates = data.get("candidates") or []
            if not candidates:
                return ""
            parts = candidates[0].get("content", {}).get("parts") or []
            return "".join(str(part.get("text", "")) for part in parts if isinstance(part, dict))
        choices = data.get("choices") or []
        if not choices:
            return ""
        return str(choices[0].get("delta", {}).get("content") or "")

    @staticmethod
    def _check_status(response: httpx.Response) -> None:
        if response.status_code == 429:
            raise ProviderRateLimitedError()
        if response.status_code >= 400:
            raise ProviderError(502, "ai_unavailable", f"LLM provider returned status {response.status_code}.")
