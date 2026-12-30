from __future__ import annotations

import json
from collections.abc import AsyncIterator
from fastapi import FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse

from .config import Settings
from .pdf_extract import MAX_PDF_BYTES, PdfExtractError, extract_pdf_text_async
from .prompt_guard import build_chat_prompts, build_quiz_prompts, build_roadmap_prompts
from .providers import ChatEvent, HttpLlmProvider, LlmProvider, ProviderError
from .schemas import (
    ChatStreamRequest,
    QuizGenerateRequest,
    QuizGenerateResponse,
    RoadmapDraftFromTextRequest,
    RoadmapDraftResponse,
    TokenUsage,
)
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
        system_prompt, user_prompt, _ = build_quiz_prompts(payload.note_text, payload.question_count)
        try:
            questions, usage, model = await active_provider.generate_quiz(
                system_prompt,
                user_prompt,
            )
        except ProviderError as exc:
            raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message}) from exc
        return QuizGenerateResponse(questions=questions, usage=usage, model=model)

    @app.post("/ai/chat/stream")
    async def chat_stream(payload: ChatStreamRequest, request: Request):
        system_prompt, user_prompt = build_chat_prompts(payload.message, payload.context_text, payload.mode)

        events = active_provider.stream_chat(system_prompt, user_prompt)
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

    @app.post("/ai/roadmap/from-text", response_model=RoadmapDraftResponse)
    async def roadmap_from_text(payload: RoadmapDraftFromTextRequest):
        system_prompt, user_prompt = build_roadmap_prompts(
            payload.text,
            target_weeks=payload.target_weeks,
            locale=payload.locale,
            goal_note=payload.goal_note,
        )
        try:
            title, summary, weeks, usage, model = await active_provider.generate_roadmap(
                system_prompt, user_prompt
            )
        except ProviderError as exc:
            raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message}) from exc
        return RoadmapDraftResponse(
            title=title, summary=summary, warnings=[], weeks=weeks, usage=usage, model=model
        )

    @app.post("/ai/roadmap/from-pdf", response_model=RoadmapDraftResponse)
    async def roadmap_from_pdf(
        file: UploadFile = File(...),
        target_weeks: int | None = Form(default=None, ge=1, le=12),
        locale: str = Form(default="vi"),
        goal_note: str | None = Form(default=None, max_length=300),
    ):
        safe_locale = locale if locale in ("vi", "en") else "vi"
        raw = await file.read(MAX_PDF_BYTES + 1)
        try:
            extracted_text, _pages, warnings = await extract_pdf_text_async(raw)
        except PdfExtractError as exc:
            raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message}) from exc
        finally:
            del raw

        system_prompt, user_prompt = build_roadmap_prompts(
            extracted_text,
            target_weeks=target_weeks,
            locale=safe_locale,
            goal_note=goal_note,
        )
        try:
            title, summary, weeks, usage, model = await active_provider.generate_roadmap(
                system_prompt, user_prompt
            )
        except ProviderError as exc:
            raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message}) from exc
        return RoadmapDraftResponse(
            title=title, summary=summary, warnings=warnings, weeks=weeks, usage=usage, model=model
        )

    return app


app = create_app()
