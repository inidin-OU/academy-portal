import type { PDFDocumentProxy } from "pdfjs-dist";

/**
 * pdf.js, loaded only in the browser and only when a PDF is shown. Its worker module is imported
 * like any other module and handed over through `globalThis.pdfjsWorker`, so pdf.js runs it on
 * the page instead of fetching a worker file by URL: no bundler-specific asset handling needed,
 * and slides are light enough for that.
 */
async function pdfjs() {
  const [lib, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs")]);
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker ??= worker;
  return lib;
}

export async function openPdf(source: { url: string } | { data: ArrayBuffer }): Promise<PDFDocumentProxy> {
  const lib = await pdfjs();
  return lib.getDocument("url" in source ? { url: source.url } : { data: new Uint8Array(source.data) }).promise;
}

/**
 * Page count and the text of every page, read in the browser when a PDF is uploaded, so the
 * server can make it searchable without any PDF tools of its own.
 */
export async function pdfPages(file: Blob): Promise<{ text: string }[]> {
  const doc = await openPdf({ data: await file.arrayBuffer() });
  try {
    const pages: { text: string }[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, 2000); n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      const text = content.items
        .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
        .join("")
        .replace(/[ \t]+\n/g, "\n")
        .trim()
        .slice(0, 20_000);
      pages.push({ text });
    }
    return pages;
  } finally {
    void doc.loadingTask.destroy();
  }
}

/** Draws page `n` (from 1) into `canvas`, as sharp as the screen allows, fitting `width` × `height` CSS pixels. */
export async function renderPage(
  doc: PDFDocumentProxy,
  n: number,
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): Promise<void> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const fit = Math.min(width / base.width, height / base.height);
  const dpr = typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale: fit * dpr });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
  canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
  await page.render({ canvas, viewport }).promise;
}
