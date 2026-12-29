from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class TokenUsage(BaseModel):
    input_tokens: int = Field(ge=0)
    output_tokens: int = Field(ge=0)


class QuizGenerateRequest(BaseModel):
    note_text: str = Field(min_length=1, max_length=100_000)
    question_count: int | None = Field(default=None, ge=3, le=10)


class QuizQuestion(BaseModel):
    question: str = Field(min_length=1)
    answer: str = Field(min_length=1)
    citation: str = Field(min_length=1)


class QuizGenerateResponse(BaseModel):
    questions: list[QuizQuestion]
    usage: TokenUsage
    model: str


class ChatStreamRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8_000)
    context_text: str | None = Field(default=None, max_length=32_000)
    mode: Literal["explain", "socratic", "debug"] = "explain"
