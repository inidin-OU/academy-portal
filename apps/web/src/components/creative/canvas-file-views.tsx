"use client";

/** A board file shown as it is: PDF pages, Word, OpenDocument and spreadsheets, and plain text. */
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useI18n } from "@/lib/i18n";
import { openPdf, renderPage } from "@/lib/pdf";
import { defuse } from "@/lib/defuse";
import { fileKindOf, useBox } from "./canvas-file-base";

export function FileView({
  blob,
  url,
  name,
  download,
}: {
  blob: Blob;
  url: string;
  name: string;
  download: () => void;
}) {
  const { t } = useI18n();
  const [broken, setBroken] = useState(false);
  const kind = fileKindOf(name);
  if (broken || kind === "other")
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-3 text-center text-slate-500">
        <span className="text-4xl">📄</span>
        <span>{t("creative.canvasPreview.noPreview")}</span>
        <button type="button" className="rounded border px-2 text-xs" onClick={download}>
          {t("creative.canvasPreview.download")}
        </button>
      </div>
    );
  if (kind === "image")
    // eslint-disable-next-line @next/next/no-img-element -- a local object address of a protected file
    return <img src={url} alt={name} className="h-full w-full object-contain" onError={() => setBroken(true)} />;
  if (kind === "video")
    return (
      <video src={url} controls preload="metadata" className="h-full w-full bg-black" onError={() => setBroken(true)} />
    );
  if (kind === "audio")
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-3">
        <span className="text-3xl">🎵</span>
        <audio src={url} controls preload="metadata" className="w-full" onError={() => setBroken(true)} />
      </div>
    );
  if (kind === "pdf") return <PdfPages blob={blob} failed={() => setBroken(true)} />;
  if (kind === "word") return <WordView blob={blob} failed={() => setBroken(true)} />;
  if (kind === "excel") return <SheetView blob={blob} read={readXlsx} failed={() => setBroken(true)} />;
  if (kind === "odsheet") return <SheetView blob={blob} read={readOds} failed={() => setBroken(true)} />;
  if (kind === "odtext") return <OdtView blob={blob} failed={() => setBroken(true)} />;
  return <TextView blob={blob} />;
}

/** A PDF's pages one below the other, each drawn when it comes into view (pdf.js, Apache-2.0). */
export function PdfPages({ blob, failed }: { blob: Blob; failed: () => void }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null),
    [box, { width }] = useBox();
  const fail = useRef(failed);
  fail.current = failed;
  useEffect(() => {
    let live = true,
      opened: PDFDocumentProxy | null = null;
    void blob
      .arrayBuffer()
      .then((data) => openPdf({ data }))
      .then(
        (d) => {
          opened = d;
          if (live) setDoc(d);
          else void d.loadingTask.destroy();
        },
        () => {
          if (live) fail.current();
        },
      );
    return () => {
      live = false;
      if (opened) void opened.loadingTask.destroy();
    };
  }, [blob]);
  return (
    <div ref={box} className="min-h-full space-y-2 bg-slate-100 p-2">
      {doc &&
        width > 16 &&
        Array.from({ length: Math.min(doc.numPages, 300) }, (_, i) => (
          <PdfPage key={i} doc={doc} n={i + 1} width={width - 16} />
        ))}
    </div>
  );
}
export function PdfPage({ doc, n, width }: { doc: PDFDocumentProxy; n: number; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const observer = new IntersectionObserver(([e]) => {
      if (!e!.isIntersecting) return;
      observer.disconnect();
      void renderPage(doc, n, el, width, width * 10).then(
        () => setDrawn(true),
        () => {},
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [doc, n, width]);
  return (
    <canvas
      ref={canvas}
      className="mx-auto block bg-white shadow-sm"
      style={drawn ? undefined : { width, height: Math.round(width * 1.414) }}
    />
  );
}

/** A Word document as its pages look (docx-preview, Apache-2.0), scaled to the tile's width; only to look at. */
export function WordView({ blob, failed }: { blob: Blob; failed: () => void }) {
  const [box, { width }] = useBox(),
    body = useRef<HTMLDivElement>(null),
    [natural, setNatural] = useState(0);
  const fail = useRef(failed);
  fail.current = failed;
  useEffect(() => {
    let live = true;
    const el = body.current;
    if (!el) return;
    // Hidden until defused: the document's links are its author's, not ours.
    void import("docx-preview")
      .then(({ renderAsync }) =>
        renderAsync(blob, el, undefined, { inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true }),
      )
      .then(
        () => {
          defuse(el);
          if (live) setNatural(el.scrollWidth);
        },
        () => {
          el.replaceChildren();
          if (live) fail.current();
        },
      );
    return () => {
      live = false;
      el.replaceChildren();
    };
  }, [blob]);
  return (
    <div ref={box} className="min-h-full bg-slate-100">
      <div
        ref={body}
        style={!natural ? { visibility: "hidden" } : width ? { zoom: Math.min(1, width / natural) } : undefined}
      />
    </div>
  );
}

export type Sheets = { sheet: string; data: unknown[][] }[];
/** An Excel workbook's sheets (read-excel-file, MIT). */
export const readXlsx = async (blob: Blob): Promise<Sheets> =>
  (await import("read-excel-file/browser")).default(blob) as Promise<Sheets>;

// OpenDocument files are zip archives with their content in content.xml (fflate, MIT, already in use).
export const ODF = {
  table: "urn:oasis:names:tc:opendocument:xmlns:table:1.0",
  text: "urn:oasis:names:tc:opendocument:xmlns:text:1.0",
  office: "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
};
export async function odfContent(blob: Blob): Promise<Document> {
  const { unzipSync, strFromU8 } = await import("fflate");
  const xml = unzipSync(new Uint8Array(await blob.arrayBuffer()), { filter: (f) => f.name === "content.xml" })[
    "content.xml"
  ];
  if (!xml) throw new Error("no content");
  return new DOMParser().parseFromString(strFromU8(xml), "application/xml");
}
/** The text of an OpenDocument element, with its coded spaces, tabs and line breaks. */
export function odfText(node: Node): string {
  let out = "";
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) out += child.textContent ?? "";
    else if (child instanceof Element && child.namespaceURI === ODF.text) {
      if (child.localName === "s")
        out += " ".repeat(Math.min(100, Number(child.getAttributeNS(ODF.text, "c") ?? 1) || 1));
      else if (child.localName === "tab") out += "\t";
      else if (child.localName === "line-break") out += "\n";
      else out += odfText(child);
    } else out += odfText(child);
  }
  return out;
}
/** A spreadsheet's sheets from OpenDocument (.ods), with repeated rows and cells spelled out up to what is shown. */
export async function readOds(blob: Blob): Promise<Sheets> {
  const doc = await odfContent(blob);
  return Array.from(doc.getElementsByTagNameNS(ODF.table, "table"))
    .slice(0, 50)
    .map((table) => {
      const data: string[][] = [];
      for (const row of Array.from(table.getElementsByTagNameNS(ODF.table, "table-row"))) {
        const cells: string[] = [];
        for (const cell of Array.from(row.children).filter(
          (c) => c.localName === "table-cell" || c.localName === "covered-table-cell",
        )) {
          const text = Array.from(cell.getElementsByTagNameNS(ODF.text, "p")).map(odfText).join("\n");
          const times = Math.min(
            Number(cell.getAttributeNS(ODF.table, "number-columns-repeated") ?? 1) || 1,
            60 - cells.length,
          );
          for (let i = 0; i < times; i++) cells.push(text);
          if (cells.length >= 60) break;
        }
        while (cells.length && !cells[cells.length - 1]) cells.pop();
        const times = Math.min(
          Number(row.getAttributeNS(ODF.table, "number-rows-repeated") ?? 1) || 1,
          500 - data.length,
        );
        for (let i = 0; i < times; i++) data.push(cells);
        if (data.length >= 500) break;
      }
      while (data.length && !data[data.length - 1]!.length) data.pop();
      return { sheet: table.getAttributeNS(ODF.table, "name") ?? "", data };
    });
}

/** A text document from OpenDocument (.odt): headings, paragraphs and lists; only to look at. */
export function OdtView({ blob, failed }: { blob: Blob; failed: () => void }) {
  const [blocks, setBlocks] = useState<{ kind: "h" | "p" | "li"; text: string }[] | null>(null);
  const fail = useRef(failed);
  fail.current = failed;
  useEffect(() => {
    let live = true;
    void odfContent(blob).then(
      (doc) => {
        const out: { kind: "h" | "p" | "li"; text: string }[] = [];
        const walk = (el: Element, inList: boolean) => {
          for (const child of Array.from(el.children)) {
            if (out.length >= 2000) return;
            if (child.namespaceURI === ODF.text && child.localName === "h")
              out.push({ kind: "h", text: odfText(child) });
            else if (child.namespaceURI === ODF.text && child.localName === "p")
              out.push({ kind: inList ? "li" : "p", text: odfText(child) });
            else walk(child, inList || child.localName === "list");
          }
        };
        const body = doc.getElementsByTagNameNS(ODF.office, "text")[0];
        if (body) walk(body, false);
        if (live) setBlocks(out);
      },
      () => {
        if (live) fail.current();
      },
    );
    return () => {
      live = false;
    };
  }, [blob]);
  if (!blocks) return null;
  return (
    <div className="min-h-full bg-slate-100 p-2">
      <div className="mx-auto max-w-[720px] space-y-2 bg-white p-6 text-sm leading-relaxed shadow-sm">
        {blocks.map((b, i) =>
          b.kind === "h" ? (
            <h3 key={i} className="pt-2 font-semibold">
              {b.text}
            </h3>
          ) : b.kind === "li" ? (
            <p key={i} className="whitespace-pre-wrap pl-4">
              • {b.text}
            </p>
          ) : (
            <p key={i} className="min-h-4 whitespace-pre-wrap">
              {b.text}
            </p>
          ),
        )}
      </div>
    </div>
  );
}

/** A workbook's sheets as tables; only to look at. */
export function SheetView({
  blob,
  read,
  failed,
}: {
  blob: Blob;
  read: (blob: Blob) => Promise<Sheets>;
  failed: () => void;
}) {
  const [sheets, setSheets] = useState<Sheets | null>(null),
    [at, setAt] = useState(0);
  const fail = useRef(failed);
  fail.current = failed;
  useEffect(() => {
    let live = true;
    void read(blob).then(
      (r) => {
        if (live) setSheets(r);
      },
      () => {
        if (live) fail.current();
      },
    );
    return () => {
      live = false;
    };
  }, [blob, read]);
  if (!sheets) return null;
  const rows = (sheets[at]?.data ?? []).slice(0, 500);
  // zone: viewer – a spreadsheet's date has no zone; the reader made it in the browser's, so it is shown there.
  const cell = (v: unknown) =>
    v instanceof Date ? v.toLocaleDateString() : v === null || v === undefined ? "" : String(v);
  return (
    <div className="text-xs">
      {sheets.length > 1 && (
        <div className="sticky top-0 flex gap-1 border-b border-slate-200 bg-slate-50 p-1">
          {sheets.map((s, i) => (
            <button
              key={i}
              type="button"
              className={`rounded px-2 py-0.5 ${i === at ? "bg-white font-medium shadow-sm" : "text-slate-600"}`}
              onClick={() => setAt(i)}
            >
              {s.sheet}
            </button>
          ))}
        </div>
      )}
      <table className="border-collapse">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.slice(0, 60).map((v, j) => (
                <td key={j} className="max-w-48 truncate border border-slate-200 px-1.5 py-0.5">
                  {cell(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TextView({ blob }: { blob: Blob }) {
  const [text, setText] = useState("");
  useEffect(() => {
    let live = true;
    void blob
      .slice(0, 200_000)
      .text()
      .then((v) => {
        if (live) setText(v);
      });
    return () => {
      live = false;
    };
  }, [blob]);
  return <pre className="whitespace-pre-wrap break-words p-3 font-mono text-xs">{text}</pre>;
}
