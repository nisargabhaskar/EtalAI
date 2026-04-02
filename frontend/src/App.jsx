import React, { useEffect, useMemo, useState } from "react";
import { listDocuments, queryRag, summarizeDocument, uploadPdf } from "./api.js";

function statusPill(status) {
  const label = status || "unknown";
  return <span className="pill">{label}</span>;
}

export function App() {
  const [docs, setDocs] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [retrieved, setRetrieved] = useState([]);
  const [summary, setSummary] = useState(null);

  const selectedIds = useMemo(() => Array.from(selected), [selected]);

  async function refresh() {
    const d = await listDocuments();
    setDocs(d);
  }

  useEffect(() => {
    refresh().catch((e) => setError(String(e)));
    const t = setInterval(() => refresh().catch(() => {}), 3000);
    return () => clearInterval(t);
  }, []);

  async function onUpload(ev) {
    const file = ev.target.files?.[0];
    if (!file) return;
    setError("");
    setBusy(true);
    try {
      const doc = await uploadPdf(file);
      await refresh();
      setSelected((prev) => new Set([...prev, doc.id]));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
      ev.target.value = "";
    }
  }

  function toggleDoc(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function onAsk() {
    if (!question.trim()) return;
    setBusy(true);
    setError("");
    setAnswer("");
    setRetrieved([]);
    try {
      const out = await queryRag({ document_ids: selectedIds, question });
      setAnswer(out.answer);
      setRetrieved(out.retrieved_chunks || []);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onSummarize() {
    if (selectedIds.length !== 1) {
      setError("Select exactly one document to summarize.");
      return;
    }
    setBusy(true);
    setError("");
    setSummary(null);
    try {
      const out = await summarizeDocument(selectedIds[0]);
      setSummary(out);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container">
      <div className="split">
        <div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>EtalAI</div>
          <div className="muted">Upload PDFs, index into pgvector, chat/summarize with local Mistral (Ollama).</div>
        </div>
        <div className="muted mono small">API: {import.meta.env.VITE_API_BASE || "http://localhost:8000"}</div>
      </div>

      {error ? (
        <div className="card" style={{ marginTop: 14, borderColor: "rgba(176,0,32,.55)" }}>
          <div className="danger"><b>Error</b></div>
          <pre style={{ whiteSpace: "pre-wrap" }}>{error}</pre>
        </div>
      ) : null}

      <div className="row" style={{ marginTop: 14 }}>
        <div className="card">
          <div className="split">
            <div style={{ fontWeight: 700 }}>Documents</div>
            <div>
              <input disabled={busy} type="file" accept="application/pdf" onChange={onUpload} />
            </div>
          </div>
          <div className="muted" style={{ marginTop: 8 }}>
            Tip: select one doc for summarization; select multiple for cross-paper Q&A.
          </div>

          <div className="list" style={{ marginTop: 12 }}>
            {docs.length === 0 ? <div className="muted">No documents yet. Upload a PDF.</div> : null}
            {docs.map((d) => (
              <label key={d.id} className="card" style={{ padding: 12, margin: 0, display: "block" }}>
                <div className="split">
                  <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                    <input
                      type="checkbox"
                      checked={selected.has(d.id)}
                      onChange={() => toggleDoc(d.id)}
                    />
                    <div>
                      <div style={{ fontWeight: 600 }}>{d.filename}</div>
                      <div className="muted mono small">{d.id}</div>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    {statusPill(d.status)}
                  </div>
                </div>
                {d.status === "failed" && d.error ? (
                  <div className="muted danger" style={{ marginTop: 8 }}>
                    {d.error}
                  </div>
                ) : null}
              </label>
            ))}
          </div>
        </div>

        <div className="stack">
          <div className="card">
            <div className="split">
              <div style={{ fontWeight: 700 }}>Summarize</div>
              <button disabled={busy} onClick={onSummarize}>
                Summarize selected (1)
              </button>
            </div>
            {summary ? (
              <div style={{ marginTop: 12 }}>
                <div><b>TL;DR</b><div>{summary.tldr}</div></div>
                <div style={{ marginTop: 10 }}><b>Contributions</b><div>{summary.contributions}</div></div>
                <div style={{ marginTop: 10 }}><b>Methods</b><div>{summary.methods}</div></div>
                <div style={{ marginTop: 10 }}><b>Results</b><div>{summary.results}</div></div>
                <div style={{ marginTop: 10 }}><b>Limitations</b><div>{summary.limitations}</div></div>
              </div>
            ) : (
              <div className="muted" style={{ marginTop: 10 }}>
                Select one indexed document and click summarize.
              </div>
            )}
          </div>

          <div className="card">
            <div style={{ fontWeight: 700 }}>Ask</div>
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              rows={4}
              placeholder="Ask a question grounded in the selected PDFs..."
              style={{ width: "100%", marginTop: 10, padding: 10, borderRadius: 10 }}
            />
            <div className="split" style={{ marginTop: 10 }}>
              <div className="muted">Selected: {selectedIds.length}</div>
              <button disabled={busy} onClick={onAsk}>Ask</button>
            </div>
            {answer ? (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontWeight: 700 }}>Answer</div>
                <div style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>{answer}</div>
              </div>
            ) : null}
          </div>

          <div className="card">
            <div style={{ fontWeight: 700 }}>Retrieved context</div>
            {retrieved.length === 0 ? (
              <div className="muted" style={{ marginTop: 10 }}>Ask a question to see the retrieved chunks.</div>
            ) : (
              <div className="list" style={{ marginTop: 10 }}>
                {retrieved.map((c) => (
                  <div key={c.chunk_id} className="card" style={{ margin: 0 }}>
                    <div className="split">
                      <div style={{ fontWeight: 600 }}>
                        {c.filename} p.{c.page_number}
                      </div>
                      <div className="muted mono small">{Number(c.score).toFixed(4)}</div>
                    </div>
                    <div className="muted mono small" style={{ marginTop: 6 }}>{c.chunk_id}</div>
                    <div style={{ marginTop: 8, whiteSpace: "pre-wrap" }}>{c.content}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

