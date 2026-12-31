from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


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


class RoadmapDraftItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=120)
    descriptionMd: str = Field(min_length=1, max_length=2_000)
    sourcePage: int | None = Field(default=None, ge=1, le=500)
    estimatedMinutes: int = Field(default=45, ge=10, le=240)


class RoadmapDraftWeek(BaseModel):
    model_config = ConfigDict(extra="forbid")

    position: int = Field(ge=1, le=12)
    title: str = Field(min_length=1, max_length=100)
    items: list[RoadmapDraftItem] = Field(min_length=1, max_length=8)


class RoadmapDraftFromTextRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=100, max_length=80_000)
    target_weeks: int | None = Field(default=None, ge=1, le=12)
    locale: Literal["vi", "en"] = "vi"
    goal_note: str | None = Field(default=None, max_length=300)


class RoadmapDraftResponse(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    summary: str = Field(min_length=1, max_length=500)
    warnings: list[str] = Field(default_factory=list)
    weeks: list[RoadmapDraftWeek] = Field(min_length=1, max_length=12)
    usage: TokenUsage
    model: str
