# EtalAI — Research Paper RAG Agent (Mistral + pgvector)

Upload research-paper PDFs, index them into Postgres/pgvector with local embeddings, and chat/summarize with grounded citations using a local Mistral model via Ollama.

## Prereqs

- Docker Desktop (optional; any Postgres+pgvector works)
- Node 18+
- Ollama installed and running

Pull local models:

```bash
ollama pull mistral
ollama pull bge-m3
```

## Run (dev)

Start Postgres/pgvector (Docker):

```bash
docker compose up -d
```

API:

```bash
cd api
npm install
cp .env.example .env
npm run dev
```

Frontend:

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open the UI at `http://localhost:5173`.

## Environment

- API: `api/.env.example`
- Frontend: `frontend/.env.example`
# EtalAI — Research Paper RAG Agent (Mistral + pgvector)

Web app to upload research-paper PDFs, index them into Postgres/pgvector with local embeddings, and chat/summarize with grounded citations using a local Mistral model via Ollama.

## Prereqs

- Docker Desktop
- Node 18+
- Ollama installed and running

Pull local models:

```bash
ollama pull mistral
ollama pull bge-m3
```

## Run (dev)

Start Postgres/pgvector:

```bash
docker compose up -d
```

Backend:

```bash
cd api
npm install
cp .env.example .env
npm run dev
```

Frontend:

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open the UI at `http://localhost:5173`.

## Environment

- Backend: see `api/.env.example`
- Frontend: see `frontend/.env.example`
