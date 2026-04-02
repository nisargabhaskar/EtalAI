from __future__ import annotations

from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class DocumentOut(BaseModel):
    id: UUID
    filename: str
    sha256: str
    status: str
    error: str | None = None


class QueryIn(BaseModel):
    document_ids: list[UUID] = Field(default_factory=list)
    question: str
    top_k: int | None = None


class Citation(BaseModel):
    document_id: UUID
    filename: str
    page_number: int
    chunk_id: UUID


class QueryOut(BaseModel):
    answer: str
    citations: list[Citation]
    retrieved_chunks: list[dict[str, Any]]


class SummaryOut(BaseModel):
    tldr: str
    contributions: str
    methods: str
    results: str
    limitations: str
    citations: list[Citation]

