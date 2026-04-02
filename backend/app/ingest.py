from __future__ import annotations

import hashlib
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable
from uuid import UUID

from langchain_community.embeddings import OllamaEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.models import Chunk, Document, DocumentStatus
from app.settings import settings


@dataclass(frozen=True)
class PageText:
    page_number: int
    text: str


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def extract_pdf_pages(path: str) -> list[PageText]:
    reader = PdfReader(path)
    pages: list[PageText] = []
    for i, page in enumerate(reader.pages):
        text = page.extract_text() or ""
        cleaned = text.strip()
        if cleaned:
            pages.append(PageText(page_number=i + 1, text=cleaned))
    return pages


def chunk_pages(pages: Iterable[PageText]) -> list[tuple[int, str]]:
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=1200,
        chunk_overlap=200,
        separators=["\n\n", "\n", ". ", " ", ""],
    )
    out: list[tuple[int, str]] = []
    for p in pages:
        chunks = splitter.split_text(p.text)
        for c in chunks:
            if c.strip():
                out.append((p.page_number, c.strip()))
    return out


def _embeddings() -> OllamaEmbeddings:
    return OllamaEmbeddings(
        model=settings.embeddings_model,
        base_url=settings.ollama_base_url,
    )


def ingest_document(db: Session, *, document_id: UUID, file_path: str) -> None:
    try:
        # Re-ingest behavior: delete existing chunks first.
        db.execute(delete(Chunk).where(Chunk.document_id == document_id))
        db.commit()

        pages = extract_pdf_pages(file_path)
        if not pages:
            raise ValueError("No extractable text found in PDF. (Scanned PDF/OCR not supported yet.)")

        page_chunks = chunk_pages(pages)
        embedder = _embeddings()
        texts = [t for (_p, t) in page_chunks]
        vectors = embedder.embed_documents(texts)

        if not vectors:
            raise ValueError("Embedding generation returned no vectors.")

        chunk_rows: list[Chunk] = []
        for idx, ((page_number, content), vec) in enumerate(zip(page_chunks, vectors, strict=True)):
            chunk_rows.append(
                Chunk(
                    document_id=document_id,
                    page_number=page_number,
                    chunk_index=idx,
                    content=content,
                    embedding=vec,
                )
            )

        db.add_all(chunk_rows)
        db.execute(
            update(Document)
            .where(Document.id == document_id)
            .values(status=DocumentStatus.ready, error=None)
        )
        db.commit()
    except Exception as e:  # noqa: BLE001
        db.execute(
            update(Document)
            .where(Document.id == document_id)
            .values(status=DocumentStatus.failed, error=str(e))
        )
        db.commit()


def ensure_upload_dir() -> str:
    Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
    return settings.upload_dir


def save_upload(file_bytes: bytes, filename: str) -> tuple[str, str]:
    upload_dir = ensure_upload_dir()
    safe_name = os.path.basename(filename).replace("\x00", "")
    tmp_path = os.path.join(upload_dir, safe_name)
    with open(tmp_path, "wb") as f:
        f.write(file_bytes)
    return tmp_path, sha256_file(tmp_path)


def create_document_row(db: Session, *, filename: str, sha256: str) -> Document:
    doc = Document(filename=filename, sha256=sha256, status=DocumentStatus.processing)
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return doc

