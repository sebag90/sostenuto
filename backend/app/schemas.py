from typing import Literal

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=500)


class ScoreUpdate(BaseModel):
    composer: str | None = Field(default=None, min_length=1, max_length=200)
    collection: str | None = Field(default=None, max_length=200)
    title: str | None = Field(default=None, min_length=1, max_length=200)


class Point(BaseModel):
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)


class Stroke(BaseModel):
    tool: Literal["pen", "highlighter", "eraser"]
    points: list[Point] = Field(max_length=10000)
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    size: float | None = Field(default=None, ge=0.001, le=0.2)


class AnnotationUpdate(BaseModel):
    strokes: list[Stroke] = Field(max_length=5000)
