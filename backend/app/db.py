from __future__ import annotations

from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.settings import settings


engine = create_engine(settings.database_url, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


def init_db() -> None:
    # Ensure pgvector extension exists
    with engine.begin() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector;"))

    # Import here to avoid import cycles
    from app.models import Base, Chunk  # noqa: WPS433

    Base.metadata.create_all(bind=engine)

    # Create a cosine index for retrieval (best-effort; safe if already exists).
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                DO $$
                BEGIN
                  IF NOT EXISTS (
                    SELECT 1
                    FROM pg_class c
                    JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE c.relname = 'idx_chunks_embedding_cosine'
                  ) THEN
                    CREATE INDEX idx_chunks_embedding_cosine
                    ON chunks
                    USING ivfflat (embedding vector_cosine_ops)
                    WITH (lists = 100);
                  END IF;
                END $$;
                """
            )
        )

        # Filter index to speed document lookups
        conn.execute(
            text(
                """
                DO $$
                BEGIN
                  IF NOT EXISTS (
                    SELECT 1
                    FROM pg_class c
                    JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE c.relname = 'idx_chunks_document_id'
                  ) THEN
                    CREATE INDEX idx_chunks_document_id ON chunks(document_id);
                  END IF;
                END $$;
                """
            )
        )


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

