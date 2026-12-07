"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { toPng } from "html-to-image";
import type { Diagram, DiagramFile } from "@academy/contracts";
import { ErrorText } from "@/components/ui";
import { api, saveBlob } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Attach, linkKey, type Attachments } from "./panels";

// React Flow measures nodes in the browser, so the views are not rendered on the server.
const DiagramEditor = dynamic(() => import("./diagram-editor"), { ssr: false });
const KanbanBoard = dynamic(() => import("./kanban-board"), { ssr: false });

/** A diagram in a course: learners look at it, open a node's info and download its files, without changing anything. */
export function DiagramView({ diagramId, className }: { diagramId: string; className?: string }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [error, setError] = useState<string | null>(null);
  const token = session?.token;

  useEffect(() => {
    if (!token) return;
    setDiagram(null);
    api.diagram(token, diagramId).then(
      (r) => setDiagram(r.diagram),
      (e) => setError(errorText(e)),
    );
  }, [token, diagramId, errorText]);

  const download = (f: DiagramFile) => {
    if (!token) return;
    api.diagramFile(token, diagramId, f.id).then(
      (blob) => saveBlob(blob, f.filename),
      (e) => setError(errorText(e)),
    );
  };

  if (!diagram)
    return error ? (
      <ErrorText error={error} />
    ) : (
      <p className="text-sm text-slate-500">{t("diagrams.editor.loading")}</p>
    );
  return (
    <div className="space-y-2">
      <ErrorText error={error} />
      <div
        className={`overflow-hidden rounded-xl border border-slate-200 bg-white ${className ?? "h-[70vh] min-h-80"}`}
      >
        <Canvas diagram={diagram} download={download} />
      </div>
    </div>
  );
}

/**
 * A diagram on a live session's stage: everyone sees it as the presenter shows it, step by step;
 * the presenter moves the steps (`onStep`). Files come through the session (`download`).
 */
export function DiagramStage({
  diagram,
  step,
  onStep,
  download,
}: {
  diagram: Diagram;
  step: number;
  onStep?: (step: number) => void;
  download: (file: DiagramFile) => void;
}) {
  const follow = useMemo(() => ({ step, onStep }), [step, onStep]);
  return <Canvas diagram={diagram} download={download} follow={follow} />;
}

/** Parts of React Flow that are tools, not the diagram: left out of a picture of it. */
const TOOLS = ["react-flow__controls", "react-flow__minimap", "react-flow__panel", "react-flow__attribution"];

/**
 * Takes a picture of a diagram (for a slide): drawn out of sight at 1600 × 1000, fitted, then
 * captured as PNG without its tools. Renders nothing visible; calls `onDone` once.
 */
export function DiagramPicture({
  diagramId,
  onDone,
  onError,
}: {
  diagramId: string;
  onDone: (picture: { blob: Blob; title: string }) => void;
  onError: (error: unknown) => void;
}) {
  const { session } = useAuth();
  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const token = session?.token;
  useEffect(() => {
    if (!token) return;
    api.diagram(token, diagramId).then((r) => setDiagram(r.diagram), onError);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the diagram is loaded once per token and id; onError is a new arrow on each parent render and must not fetch it again.
  }, [token, diagramId]);
  useEffect(() => {
    if (!diagram) return;
    // React Flow measures and fits the nodes first.
    const timer = setTimeout(async () => {
      try {
        const el = box.current?.querySelector<HTMLElement>(".react-flow") ?? box.current;
        if (!el) return;
        const url = await toPng(el, {
          backgroundColor: "#ffffff",
          pixelRatio: 1.5,
          filter: (n) => !(n instanceof HTMLElement && TOOLS.some((c) => n.classList.contains(c))),
        });
        onDone({ blob: await (await fetch(url)).blob(), title: diagram.title });
      } catch (e) {
        onError(e);
      }
    }, 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the picture is taken once per loaded diagram; onDone and onError are new arrows on each parent render, and listing them would restart the 1.2 s timer and could take the picture twice.
  }, [diagram]);
  if (!diagram) return null;
  return (
    <div
      ref={box}
      aria-hidden
      className="pointer-events-none fixed top-0 bg-white"
      style={{ left: -20_000, width: 1600, height: 1000 }}
    >
      <Canvas diagram={diagram} download={() => {}} />
    </div>
  );
}

/** The diagram, read-only: a node's info shows what it points to and its files, for download. */
function Canvas({
  diagram,
  download,
  follow,
}: {
  diagram: Diagram;
  download: (file: DiagramFile) => void;
  follow?: { step: number; onStep?: (step: number) => void };
}) {
  const attach = useMemo<Attachments>(
    () => ({
      files: new Map(diagram.files.map((f) => [f.id, f])),
      linked: new Map(diagram.linked.map((c) => [linkKey(c), c])),
      content: [],
      loadContent: () => {},
      remember: () => {},
      upload: async () => null,
      removeFile: async () => {},
      download,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- callers pass a new download arrow on each render that fetches files of this same diagram, so the attachments are rebuilt only for a new diagram, not on every render.
    [diagram],
  );
  return (
    <Attach.Provider value={attach}>
      {diagram.type === "kanban" ? (
        <KanbanBoard key={diagram.id} doc={diagram.doc} title={diagram.title} readOnly />
      ) : (
        <DiagramEditor
          key={diagram.id}
          doc={diagram.doc}
          type={diagram.type}
          title={diagram.title}
          readOnly
          follow={follow}
        />
      )}
    </Attach.Provider>
  );
}
