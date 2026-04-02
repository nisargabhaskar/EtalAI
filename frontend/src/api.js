const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:8000";

export async function listDocuments() {
  const res = await fetch(`${API_BASE}/api/documents`);
  if (!res.ok) throw new Error(await res.text());
  return await res.json();
}

export async function uploadPdf(file) {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/documents`, { method: "POST", body: form });
  if (!res.ok) throw new Error(await res.text());
  return await res.json();
}

export async function summarizeDocument(documentId) {
  const res = await fetch(`${API_BASE}/api/documents/${documentId}/summarize`, { method: "POST" });
  if (!res.ok) throw new Error(await res.text());
  return await res.json();
}

export async function queryRag({ document_ids, question, top_k }) {
  const res = await fetch(`${API_BASE}/api/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ document_ids, question, top_k }),
  });
  if (!res.ok) throw new Error(await res.text());
  return await res.json();
}

