import { ChatOllama, OllamaEmbeddings } from "@langchain/ollama";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";

export function makeLlm({ baseUrl, model }) {
  return new ChatOllama({
    baseUrl,
    model,
    temperature: 0.2,
  });
}

export function makeEmbeddings({ baseUrl, model }) {
  return new OllamaEmbeddings({
    baseUrl,
    model,
  });
}

export function formatContext(chunks) {
  return chunks
    .map((c) => `[source: ${c.filename} p.${c.page_number} chunk:${c.id}]\n${c.content}`)
    .join("\n\n");
}

export async function answerQuestion({ llm, question, context }) {
  const system = new SystemMessage(
    "You are a research assistant. Answer ONLY using the provided context.\n" +
      "If the context is insufficient, say you don't know and ask for the missing paper/pages.\n" +
      "Include citations inline like [PaperName p.X] for each key claim.\n" +
      "Be concise and factual.",
  );
  const user = new HumanMessage(`Context:\n${context}\n\nQuestion:\n${question}\n\nAnswer:`);
  const resp = await llm.invoke([system, user]);
  return String(resp.content || "").trim();
}

export async function summarizePaper({ llm, context }) {
  const system = new SystemMessage(
    "You summarize research papers using ONLY the provided context.\n" +
      "Return 5 sections: TLDR, Contributions, Methods, Results, Limitations.\n" +
      "Each section should include citations like [PaperName p.X] where possible.\n" +
      "If something isn't in context, say so explicitly.",
  );
  const user = new HumanMessage(
    "Context:\n" +
      `${context}\n\n` +
      "Write the summary in this exact format:\n" +
      "TLDR: ...\n" +
      "Contributions: ...\n" +
      "Methods: ...\n" +
      "Results: ...\n" +
      "Limitations: ...\n",
  );
  const resp = await llm.invoke([system, user]);
  const text = String(resp.content || "").trim();

  const sections = {
    tldr: "",
    contributions: "",
    methods: "",
    results: "",
    limitations: "",
  };

  for (const line of text.split("\n")) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const rest = line.slice(idx + 1).trim();
    if (key in sections) sections[key] = rest;
    if (key === "tldr") sections.tldr = rest;
  }

  if (!Object.values(sections).some(Boolean)) sections.tldr = text;
  return sections;
}

import { ChatOllama, OllamaEmbeddings } from "@langchain/ollama";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";

export function makeLlm({ baseUrl, model }) {
  return new ChatOllama({
    baseUrl,
    model,
    temperature: 0.2,
  });
}

export function makeEmbeddings({ baseUrl, model }) {
  return new OllamaEmbeddings({
    baseUrl,
    model,
  });
}

export function formatContext(chunks) {
  return chunks
    .map(
      (c) =>
        `[source: ${c.filename} p.${c.page_number} chunk:${c.id}]\n${c.content}`,
    )
    .join("\n\n");
}

export async function answerQuestion({ llm, question, context }) {
  const system = new SystemMessage(
    "You are a research assistant. Answer ONLY using the provided context.\n" +
      "If the context is insufficient, say you don't know and ask for the missing paper/pages.\n" +
      "Include citations inline like [PaperName p.X] for each key claim.\n" +
      "Be concise and factual.",
  );
  const user = new HumanMessage(
    `Context:\n${context}\n\nQuestion:\n${question}\n\nAnswer:`,
  );
  const resp = await llm.invoke([system, user]);
  return String(resp.content || "").trim();
}

export async function summarizePaper({ llm, context }) {
  const system = new SystemMessage(
    "You summarize research papers using ONLY the provided context.\n" +
      "Return 5 sections: TLDR, Contributions, Methods, Results, Limitations.\n" +
      "Each section should include citations like [PaperName p.X] where possible.\n" +
      "If something isn't in context, say so explicitly.",
  );
  const user = new HumanMessage(
    "Context:\n" +
      `${context}\n\n` +
      "Write the summary in this exact format:\n" +
      "TLDR: ...\n" +
      "Contributions: ...\n" +
      "Methods: ...\n" +
      "Results: ...\n" +
      "Limitations: ...\n",
  );
  const resp = await llm.invoke([system, user]);
  const text = String(resp.content || "").trim();

  const sections = {
    tldr: "",
    contributions: "",
    methods: "",
    results: "",
    limitations: "",
  };

  for (const line of text.split("\n")) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const rest = line.slice(idx + 1).trim();
    if (key in sections) sections[key] = rest;
    if (key === "tldr") sections.tldr = rest;
  }

  if (!Object.values(sections).some(Boolean)) sections.tldr = text;
  return sections;
}

