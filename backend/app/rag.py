from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable
from uuid import UUID

from langchain_community.chat_models import ChatOllama
from langchain_community.embeddings import OllamaEmbeddings
from langchain_core.messages import HumanMessage, SystemMessage
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.settings import settings


def _llm() -> ChatOllama:
    return ChatOllama(
        model=settings.llm_model,
        base_url=settings.ollama_base_url,
        temperature=0.2,
    )


def _embeddings() -> OllamaEmbeddings:
    return OllamaEmbeddings(
        model=settings.embeddings_model,
        base_url=settings.ollama_base_url,
    )


@dataclass(frozen=True)
class RetrievedChunk:
    chunk_id: UUID
    document_id: UUID
    filename: str
    page_number: int
    content: str
    score: float


def retrieve(
    db: Session,
    *,
    document_ids: list[UUID],
    query: str,
    top_k: int,
) -> list[RetrievedChunk]:
    embedder = _embeddings()
    qvec = embedder.embed_query(query)

    # NOTE: `<=>` is cosine distance in pgvector. Lower is closer.
    sql = """
    SELECT
      c.id as chunk_id,
      c.document_id as document_id,
      d.filename as filename,
      c.page_number as page_number,
      c.content as content,
      (c.embedding <=> :qvec) as score
    FROM chunks c
    JOIN documents d ON d.id = c.document_id
    WHERE d.status = 'ready'
      AND (:doc_filter = false OR c.document_id = ANY(:document_ids))
    ORDER BY c.embedding <=> :qvec
    LIMIT :top_k;
    """

    rows = db.execute(
        text(sql),
        {
            "qvec": qvec,
            "top_k": top_k,
            "doc_filter": bool(document_ids),
            "document_ids": document_ids,
        },
    ).mappings().all()

    return [
        RetrievedChunk(
            chunk_id=r["chunk_id"],
            document_id=r["document_id"],
            filename=r["filename"],
            page_number=r["page_number"],
            content=r["content"],
            score=float(r["score"]),
        )
        for r in rows
    ]


def format_context(chunks: Iterable[RetrievedChunk]) -> str:
    parts: list[str] = []
    for c in chunks:
        parts.append(
            f"[source: {c.filename} p.{c.page_number} chunk:{c.chunk_id}]\n{c.content}"
        )
    return "\n\n".join(parts)


def answer_question(*, question: str, context: str) -> str:
    llm = _llm()
    system = SystemMessage(
        content=(
            "You are a research assistant. Answer ONLY using the provided context.\n"
            "If the context is insufficient, say you don't know and ask for the missing paper/pages.\n"
            "Include citations inline like [PaperName p.X] for each key claim.\n"
            "Be concise and factual."
        )
    )
    user = HumanMessage(
        content=f"Context:\n{context}\n\nQuestion:\n{question}\n\nAnswer:"
    )
    resp = llm.invoke([system, user])
    return str(resp.content).strip()


def summarize_paper(*, context: str) -> dict[str, str]:
    llm = _llm()
    system = SystemMessage(
        content=(
            "You summarize research papers using ONLY the provided context.\n"
            "Return 5 sections: TLDR, Contributions, Methods, Results, Limitations.\n"
            "Each section should include citations like [PaperName p.X] where possible.\n"
            "If something isn't in context, say so explicitly."
        )
    )
    user = HumanMessage(
        content=(
            "Context:\n"
            f"{context}\n\n"
            "Write the summary in this exact format:\n"
            "TLDR: ...\n"
            "Contributions: ...\n"
            "Methods: ...\n"
            "Results: ...\n"
            "Limitations: ...\n"
        )
    )
    resp = llm.invoke([system, user])
    text_out = str(resp.content).strip()

    sections = {"tldr": "", "contributions": "", "methods": "", "results": "", "limitations": ""}
    for line in text_out.splitlines():
        if ":" not in line:
            continue
        key, rest = line.split(":", 1)
        k = key.strip().lower()
        if k in {"tldr", "contributions", "methods", "results", "limitations"}:
            sections[k] = rest.strip()

    # Fallback: if model didn't follow the format, put everything in TLDR.
    if not any(sections.values()):
        sections["tldr"] = text_out

    return sections

