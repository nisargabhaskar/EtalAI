import cors from "cors";
import crypto from "crypto";
import dotenv from "dotenv";
import express from "express";
import fs from "fs";
import path from "path";
import multer from "multer";
import { z } from "zod";

import { initDb, makePool } from "./db.js";
import { extractPdfPages } from "./pdf.js";
import { chunkText, toVectorLiteral } from "./text.js";
import {
  answerQuestion,
  formatContext,
  makeEmbeddings,
  makeLlm,
  summarizePaper,
} from "./rag.js";

dotenv.config();

const PORT = Number(process.env.PORT || 8000);
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) throw new Error("Missing DATABASE_URL");

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || "http://localhost:11434";
const LLM_MODEL = process.env.LLM_MODEL || "mistral";
const EMBEDDINGS_MODEL = process.env.EMBEDDINGS_MODEL || "bge-m3";
const UPLOAD_DIR = process.env.UPLOAD_DIR || "./uploads";
const TOP_K = Number(process.env.TOP_K || 6);

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const pool = makePool(DATABASE_URL);
await initDb(pool);

const llm = makeLlm({ baseUrl: OLLAMA_BASE_URL, model: LLM_MODEL });
const embeddings = makeEmbeddings({ baseUrl: OLLAMA_BASE_URL, model: EMBEDDINGS_MODEL });

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.get("/api/documents", async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT id, filename, sha256, status, error FROM documents ORDER BY created_at DESC LIMIT 200`,
  );
  res.json(rows);
});

app.get("/api/documents/:id", async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, filename, sha256, status, error FROM documents WHERE id = $1`,
    [req.params.id],
  );
  if (rows.length === 0) return res.status(404).json({ detail: "Document not found" });
  res.json(rows[0]);
});

app.post("/api/documents", upload.single("file"), async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ detail: "Missing file" });
  if (!file.originalname.toLowerCase().endsWith(".pdf")) {
    return res.status(400).json({ detail: "Only .pdf files are supported" });
  }

  const sha256 = crypto.createHash("sha256").update(file.buffer).digest("hex");
  const filename = path.basename(file.originalname).replace(/\0/g, "");
  const dest = path.join(UPLOAD_DIR, `${Date.now()}-${filename}`);
  fs.writeFileSync(dest, file.buffer);

  const { rows } = await pool.query(
    `INSERT INTO documents (filename, sha256, status) VALUES ($1, $2, 'processing')
     RETURNING id, filename, sha256, status, error`,
    [filename, sha256],
  );
  const doc = rows[0];

  ingestInBackground({ documentId: doc.id, filePath: dest }).catch(() => {});
  res.json(doc);
});

async function ingestInBackground({ documentId, filePath }) {
  try {
    await pool.query(`DELETE FROM chunks WHERE document_id = $1`, [documentId]);

    const buffer = fs.readFileSync(filePath);
    const uint8Array = new Uint8Array(buffer);
    const pages = await extractPdfPages(uint8Array);
    if (!pages.length) throw new Error("No extractable text found in PDF. (Scanned PDF/OCR not supported yet.)");

    const chunkRows = [];
    for (const p of pages) {
      const chunks = chunkText(p.text);
      for (const c of chunks) chunkRows.push({ page_number: p.page_number, content: c });
    }

    if (chunkRows.length === 0) throw new Error("No chunks produced from extracted text.");

    const texts = chunkRows.map((c) => c.content);
    const vectors = await embeddings.embedDocuments(texts);
    if (!vectors?.length) throw new Error("Embedding generation returned no vectors.");

    const values = [];
    const params = [];
    let k = 1;
    for (let i = 0; i < chunkRows.length; i++) {
      const { page_number, content } = chunkRows[i];
      const vecLit = toVectorLiteral(vectors[i]);
      values.push(`($${k++}, $${k++}, $${k++}, $${k++}, $${k++}::vector)`);
      params.push(documentId, page_number, i, content, vecLit);
    }

    await pool.query(
      `INSERT INTO chunks (document_id, page_number, chunk_index, content, embedding) VALUES ${values.join(",")}`,
      params,
    );

    await pool.query(`UPDATE documents SET status = 'ready', error = NULL WHERE id = $1`, [documentId]);
  } catch (e) {
    await pool.query(`UPDATE documents SET status = 'failed', error = $2 WHERE id = $1`, [
      documentId,
      String(e?.message || e),
    ]);
  }
}

app.post("/api/query", async (req, res) => {
  const schema = z.object({
    document_ids: z.array(z.string().uuid()).default([]),
    question: z.string().min(1),
    top_k: z.number().int().positive().optional(),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ detail: parsed.error.flatten() });

  const { document_ids, question } = parsed.data;
  const top_k = parsed.data.top_k ?? TOP_K;

  const qvec = await embeddings.embedQuery(question);
  const qvecLit = toVectorLiteral(qvec);

  const docFilter = document_ids.length > 0;
  const { rows } = await pool.query(
    `
    SELECT
      c.id,
      c.document_id,
      d.filename,
      c.page_number,
      c.content,
      (c.embedding <=> $1::vector) as score
    FROM chunks c
    JOIN documents d ON d.id = c.document_id
    WHERE d.status = 'ready'
      AND ($2::boolean = false OR c.document_id = ANY($3::uuid[]))
    ORDER BY c.embedding <=> $1::vector
    LIMIT $4
    `,
    [qvecLit, docFilter, document_ids, top_k],
  );

  if (rows.length === 0) return res.status(400).json({ detail: "No indexed content found. Upload PDFs first." });

  const context = formatContext(rows);
  const answer = await answerQuestion({ llm, question, context });

  const citations = rows.map((r) => ({
    document_id: r.document_id,
    filename: r.filename,
    page_number: r.page_number,
    chunk_id: r.id,
  }));

  res.json({
    answer,
    citations,
    retrieved_chunks: rows.map((r) => ({
      chunk_id: r.id,
      document_id: r.document_id,
      filename: r.filename,
      page_number: r.page_number,
      score: Number(r.score),
      content: r.content,
    })),
  });
});

app.post("/api/documents/:id/summarize", async (req, res) => {
  const documentId = req.params.id;

  const { rows: docRows } = await pool.query(`SELECT id, filename, status, error FROM documents WHERE id = $1`, [
    documentId,
  ]);
  if (docRows.length === 0) return res.status(404).json({ detail: "Document not found" });
  if (docRows[0].status !== "ready") {
    return res.status(400).json({ detail: `Document status is ${docRows[0].status}. Wait for indexing.` });
  }

  const qvec = await embeddings.embedQuery("Summarize this paper");
  const qvecLit = toVectorLiteral(qvec);
  const { rows } = await pool.query(
    `
    SELECT
      c.id,
      c.document_id,
      d.filename,
      c.page_number,
      c.content,
      (c.embedding <=> $1::vector) as score
    FROM chunks c
    JOIN documents d ON d.id = c.document_id
    WHERE c.document_id = $2::uuid
    ORDER BY c.embedding <=> $1::vector
    LIMIT 18
    `,
    [qvecLit, documentId],
  );

  const context = formatContext(rows);
  const sections = await summarizePaper({ llm, context });
  const citations = rows.map((r) => ({
    document_id: r.document_id,
    filename: r.filename,
    page_number: r.page_number,
    chunk_id: r.id,
  }));

  res.json({ ...sections, citations });
});

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`EtalAI API listening on http://localhost:${PORT}`);
});

