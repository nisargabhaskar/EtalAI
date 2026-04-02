from __future__ import annotations

import re
from uuid import UUID

from fastapi import BackgroundTasks, Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db, init_db
from app.ingest import create_document_row, ingest_document, save_upload
from app.models import Document, DocumentStatus
from app.rag import format_context, retrieve, answer_question, summarize_paper
from app.schemas import Citation, DocumentOut, QueryIn, QueryOut, SummaryOut
from app.settings import settings


app = FastAPI(title="EtalAI API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def _startup() -> None:
    init_db()


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/documents", response_model=list[DocumentOut])
def list_documents(db: Session = Depends(get_db)):
    docs = db.execute(select(Document).order_by(Document.created_at.desc())).scalars().all()
    return [DocumentOut.model_validate(d, from_attributes=True) for d in docs]


@app.get("/api/documents/{document_id}", response_model=DocumentOut)
def get_document(document_id: UUID, db: Session = Depends(get_db)):
    doc = db.get(Document, document_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return DocumentOut.model_validate(doc, from_attributes=True)


@app.post("/api/documents", response_model=DocumentOut)
async def upload_document(
    background: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only .pdf files are supported")

    data = await file.read()
    path, sha = save_upload(data, file.filename)
    doc = create_document_row(db, filename=file.filename, sha256=sha)

    background.add_task(_ingest_background, str(doc.id), path)
    return DocumentOut.model_validate(doc, from_attributes=True)


def _ingest_background(document_id: str, path: str) -> None:
    from app.db import SessionLocal  # local import for background task

    db = SessionLocal()
    try:
        ingest_document(db, document_id=UUID(document_id), file_path=path)
    finally:
        db.close()


def _citations_from_chunks(chunks) -> list[Citation]:
    seen = set()
    out: list[Citation] = []
    for c in chunks:
        key = (c.document_id, c.page_number, c.chunk_id)
        if key in seen:
            continue
        seen.add(key)
        out.append(
            Citation(
                document_id=c.document_id,
                filename=c.filename,
                page_number=c.page_number,
                chunk_id=c.chunk_id,
            )
        )
    return out


@app.post("/api/query", response_model=QueryOut)
def query_rag(payload: QueryIn, db: Session = Depends(get_db)):
    doc_ids = payload.document_ids
    top_k = payload.top_k or settings.top_k

    chunks = retrieve(db, document_ids=doc_ids, query=payload.question, top_k=top_k)
    if not chunks:
        raise HTTPException(status_code=400, detail="No indexed content found. Upload and index PDFs first.")

    context = format_context(chunks)
    answer = answer_question(question=payload.question, context=context)
    citations = _citations_from_chunks(chunks)

    retrieved_chunks = [
        {
            "chunk_id": str(c.chunk_id),
            "document_id": str(c.document_id),
            "filename": c.filename,
            "page_number": c.page_number,
            "score": c.score,
            "content": c.content,
        }
        for c in chunks
    ]

    return QueryOut(answer=answer, citations=citations, retrieved_chunks=retrieved_chunks)


@app.post("/api/documents/{document_id}/summarize", response_model=SummaryOut)
def summarize(document_id: UUID, db: Session = Depends(get_db)):
    doc = db.get(Document, document_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    if doc.status != DocumentStatus.ready:
        raise HTTPException(status_code=400, detail=f"Document status is {doc.status}. Wait for indexing.")

    # For MVP, retrieve representative chunks with a generic query.
    chunks = retrieve(db, document_ids=[document_id], query="Summarize this paper", top_k=18)
    context = format_context(chunks)
    sections = summarize_paper(context=context)
    citations = _citations_from_chunks(chunks)

    # Normalize keys, ensure required fields exist.
    def clean(x: str) -> str:
        return re.sub(r"\s+", " ", (x or "").strip())

    return SummaryOut(
        tldr=clean(sections.get("tldr", "")),
        contributions=clean(sections.get("contributions", "")),
        methods=clean(sections.get("methods", "")),
        results=clean(sections.get("results", "")),
        limitations=clean(sections.get("limitations", "")),
        citations=citations,
    )

