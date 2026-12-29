from __future__ import annotations

import json
from collections.abc import AsyncIterator
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse

from .config import Settings
from .prompt_guard import build_chat_prompts, build_quiz_prompts
from .providers import ChatEvent, HttpLlmProvider, LlmProvider, ProviderError
from .schemas import ChatStreamRequest, QuizGenerateRequest, QuizGenerateResponse, TokenUsage
from .security import (
    CORRELATION_ID_HEADER,
    INTERNAL_KEY_HEADER,
    VERSION_HEADER,
    sanitize_correlation_id,
    verify_internal_key,
)


def to_sse(event: ChatEvent) -> str:
    if isinstance(event, TokenUsage):
        return f"event: usage\ndata: {event.model_dump_json()}\n\n"
    return f"data: {json.dumps({'delta': event}, ensure_ascii=False)}\n\n"


def create_app(settings: Settings | None = None, provider: LlmProvider | None = None) -> FastAPI:
    active_settings = settings or Settings.from_env()
    active_provider: LlmProvider = provider or HttpLlmProvider(active_settings)
    app = FastAPI(title="LearnOps AI Service", docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def guard_internal_key(request: Request, call_next):
        correlation_id = sanitize_correlation_id(request.headers.get(CORRELATION_ID_HEADER))
        if request.url.path != "/health":
            provided = request.headers.get(INTERNAL_KEY_HEADER)
            if not verify_internal_key(provided, active_settings.internal_api_key):
                return JSONResponse(
                    status_code=401,
                    content={"status": 401, "code": "internal_key_invalid", "detail": "Invalid internal key."},
                    headers={CORRELATION_ID_HEADER: correlation_id} if correlation_id else None,
                )

        response: Response = await call_next(request)
        if correlation_id:
            response.headers[CORRELATION_ID_HEADER] = correlation_id
        return response

    @app.get("/health")
    async def health(response: Response):
        response.headers[VERSION_HEADER] = active_settings.version
        return {"status": "ok"}

    @app.post("/ai/quiz/generate", response_model=QuizGenerateResponse)
    async def generate_quiz(payload: QuizGenerateRequest, request: Request):
        byok_key = request.headers.get("x-learnops-byok-key")
        system_prompt, user_prompt, _ = build_quiz_prompts(payload.note_text, payload.question_count)
        try:
            questions, usage, model = await active_provider.generate_quiz(
                system_prompt,
                user_prompt,
                api_key_override=byok_key,
            )
        except ProviderError as exc:
            raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message}) from exc
        return QuizGenerateResponse(questions=questions, usage=usage, model=model)

    @app.post("/ai/chat/stream")
    async def chat_stream(payload: ChatStreamRequest, request: Request):
        byok_key = request.headers.get("x-learnops-byok-key")
        system_prompt, user_prompt = build_chat_prompts(payload.message, payload.context_text, payload.mode)

        events = active_provider.stream_chat(system_prompt, user_prompt, api_key_override=byok_key)
        # Chờ đoạn đầu tiên rồi mới trả 200: 429 hay lỗi khóa phải tới API bằng mã HTTP để API tạm ngưng AI.
        try:
            first = await anext(events, None)
        except ProviderError as exc:
            raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message}) from exc

        async def event_stream() -> AsyncIterator[str]:
            try:
                if first is not None:
                    yield to_sse(first)
                async for event in events:
                    if await request.is_disconnected():
                        return
                    yield to_sse(event)
                yield "data: [DONE]\n\n"
            except ProviderError as exc:
                err = json.dumps({"error": exc.code, "status": exc.status_code}, ensure_ascii=False)
                yield f"event: error\ndata: {err}\n\n"

        return StreamingResponse(
            event_stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
        )

    return app


app = create_app()
