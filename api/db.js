import pg from "pg";

export function makePool(databaseUrl) {
  return new pg.Pool({ connectionString: databaseUrl });
}

export async function initDb(pool) {
  await pool.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto;`);
  await pool.query(`CREATE EXTENSION IF NOT EXISTS vector;`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS documents (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      filename text NOT NULL,
      sha256 text NOT NULL,
      status text NOT NULL CHECK (status IN ('processing','ready','failed')) DEFAULT 'processing',
      error text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`CREATE INDEX IF NOT EXISTS idx_documents_created_at ON documents(created_at DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(status);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_documents_sha256 ON documents(sha256);`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS chunks (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      page_number integer NOT NULL,
      chunk_index integer NOT NULL,
      content text NOT NULL,
      embedding vector(1024) NOT NULL
    );
  `);

  await pool.query(`CREATE INDEX IF NOT EXISTS idx_chunks_document_id ON chunks(document_id);`);

  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relname = 'idx_chunks_embedding_cosine'
      ) THEN
        CREATE INDEX idx_chunks_embedding_cosine
        ON chunks
        USING ivfflat (embedding vector_cosine_ops)
        WITH (lists = 100);
      END IF;
    END $$;
  `);
}

import pg from "pg";

export function makePool(databaseUrl) {
  return new pg.Pool({ connectionString: databaseUrl });
}

export async function initDb(pool) {
  // pgvector extension + tables
  await pool.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto;`);
  await pool.query(`CREATE EXTENSION IF NOT EXISTS vector;`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS documents (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      filename text NOT NULL,
      sha256 text NOT NULL,
      status text NOT NULL CHECK (status IN ('processing','ready','failed')) DEFAULT 'processing',
      error text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`CREATE INDEX IF NOT EXISTS idx_documents_created_at ON documents(created_at DESC);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(status);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_documents_sha256 ON documents(sha256);`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS chunks (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      page_number integer NOT NULL,
      chunk_index integer NOT NULL,
      content text NOT NULL,
      embedding vector(1024) NOT NULL
    );
  `);

  await pool.query(`CREATE INDEX IF NOT EXISTS idx_chunks_document_id ON chunks(document_id);`);

  // Cosine index for vector retrieval (requires enough rows to be effective; still OK).
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relname = 'idx_chunks_embedding_cosine'
      ) THEN
        CREATE INDEX idx_chunks_embedding_cosine
        ON chunks
        USING ivfflat (embedding vector_cosine_ops)
        WITH (lists = 100);
      END IF;
    END $$;
  `);
}

