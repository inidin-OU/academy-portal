// Displays and edits a diagram or Kanban tile and sends the changed document back to the creative board.

"use client";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DiagramDoc, diagramTypes, type DiagramType } from "@academy/contracts";
import { DiagramThumb, TEMPLATES, TEMPLATE_TYPE, starterDoc } from "@/components/diagram/look";
import { useI18n } from "@/lib/i18n";

// React Flow measures in the browser, as on the diagrams pages.
const DiagramEditor = dynamic(() => import("@/components/diagram/diagram-editor"), { ssr: false });
const KanbanBoard = dynamic(() => import("@/components/diagram/kanban-board"), { ssr: false });

/** A short fingerprint of the document, so the read-only view starts again when someone changed it. */
const fingerprint = (value: unknown) => {
  const s = JSON.stringify(value) ?? "";
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return `${s.length}:${h}`;
};

/**
 * A diagram on the canvas (ADR 0106), made with the editor of the diagrams pages: chosen from the
 * same templates, kept in the tile itself. The tile shows it; editing opens the editor over the
 * whole window, and changes are kept as they are made.
 */
export function DiagramTile({
  data,
  editable,
  write,
}: {
  data: Record<string, unknown>;
  editable: boolean;
  write: (v: Record<string, unknown>) => void;
}) {
  const { t, locale } = useI18n();
  const type =
    typeof data.type === "string" && (diagramTypes as readonly string[]).includes(data.type)
      ? (data.type as DiagramType)
      : null;
  const title = typeof data.title === "string" ? data.title : "";
  const parsed = useMemo(() => DiagramDoc.safeParse(data.doc), [data.doc]);
  const [open, setOpen] = useState(false);
  // Copy and paste in the editor are its own: the canvas listens for them on the whole page and would
  // paste onto itself. Keys need no shield: the canvas hears them only inside its own area.
  const shield = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = shield.current;
    if (!el) return;
    const stop = (e: Event) => e.stopPropagation();
    for (const type of ["paste", "copy", "cut"]) el.addEventListener(type, stop);
    return () => {
      for (const type of ["paste", "copy", "cut"]) el.removeEventListener(type, stop);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  });

  if (!type || !parsed.success) {
    if (!editable) return <p className="p-3 text-sm text-slate-500">{t("creative.canvasPreview.noDiagram")}</p>;
    return (
      <div className="flex h-full flex-col gap-2 p-3">
        <p className="text-sm font-medium">{t("creative.canvasPreview.chooseDiagram")}</p>
        <ul className="creative-tile grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2 overflow-auto">
          {TEMPLATES.map((tpl) => (
            <li key={tpl}>
              <button
                type="button"
                className="flex w-full flex-col items-center gap-1 rounded-lg border border-slate-200 p-2 text-xs hover:border-teal-400"
                onClick={() =>
                  write({
                    type: TEMPLATE_TYPE[tpl],
                    title: t(`diagrams.types.${tpl}`),
                    doc: DiagramDoc.parse(starterDoc(tpl, t, locale)),
                  })
                }
              >
                <DiagramThumb type={tpl} className="h-12 w-full" />
                <span className="truncate">{t(`diagrams.types.${tpl}`)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const view = (readOnly: boolean) => (
    <DiagramTileDocument type={type} doc={parsed.data} title={title} data={data} write={readOnly ? undefined : write} />
  );
  return (
    <div className="relative h-full w-full">
      <div key={fingerprint(data.doc)} className="h-full w-full">
        {!open && view(true)}
      </div>
      {editable && (
        <button
          type="button"
          className="absolute top-2 right-2 z-10 rounded-md border border-slate-200 bg-white/95 px-2 py-0.5 text-xs shadow-sm hover:bg-white"
          onClick={() => setOpen(true)}
        >
          {t("creative.canvasPreview.editDiagramTile")}
        </button>
      )}
      {/* Over the whole window, outside the canvas's moved and scaled layer. */}
      {open &&
        createPortal(
          <div
            ref={shield}
            className="fixed inset-0 z-[1000] flex flex-col bg-white dark:bg-slate-950"
            role="dialog"
            aria-modal="true"
            aria-label={title}
          >
            <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
              <input
                className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 text-sm font-medium hover:border-slate-200 focus:border-slate-300"
                value={title}
                maxLength={200}
                aria-label={t("creative.canvasPreview.boardTitle")}
                readOnly={!editable}
                onChange={editable ? (e) => write({ ...data, title: e.target.value }) : undefined}
              />
              <button
                type="button"
                className="rounded-md bg-teal-600 px-3 py-1 text-sm font-medium text-white hover:bg-teal-700"
                onClick={() => setOpen(false)}
              >
                {t("creative.canvasPreview.done")}
              </button>
            </div>
            <div className="min-h-0 flex-1">{view(!editable)}</div>
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Send editor changes straight to the board, whose provider already coalesces pending writes by element. */
export function DiagramTileDocument({
  type,
  doc,
  title,
  data,
  write,
}: {
  type: DiagramType;
  doc: DiagramDoc;
  title: string;
  data: Record<string, unknown>;
  write?: (next: Record<string, unknown>) => void;
}) {
  const changed = write && ((doc: DiagramDoc) => write({ ...data, doc }));
  return type === "kanban" ? (
    <KanbanBoard doc={doc} title={title} readOnly={!write} onChange={changed} />
  ) : (
    <DiagramEditor doc={doc} type={type} title={title} readOnly={!write} overview={false} onChange={changed} />
  );
}
