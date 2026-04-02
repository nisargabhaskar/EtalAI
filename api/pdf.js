import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

export async function extractPdfPages(buffer) {
  const doc = await pdfjs.getDocument({ data: buffer }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const strings = content.items
      .map((it) => (typeof it.str === "string" ? it.str : ""))
      .filter(Boolean);
    const text = strings.join(" ").replace(/\s+/g, " ").trim();
    if (text) pages.push({ page_number: i, text });
  }
  return pages;
}

import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

/**
 * Extract per-page text (1-indexed page_number).
 * Note: This won't perfectly capture tables/figures.
 */
export async function extractPdfPages(buffer) {
  const doc = await pdfjs.getDocument({ data: buffer }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const strings = content.items.map((it) => (typeof it.str === "string" ? it.str : "")).filter(Boolean);
    const text = strings.join(" ").replace(/\s+/g, " ").trim();
    if (text) pages.push({ page_number: i, text });
  }
  return pages;
}

