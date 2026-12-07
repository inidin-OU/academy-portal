"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Diagram, DiagramContent, DiagramDoc, DiagramFile } from "@academy/contracts";
import { Badge, ErrorText, Input } from "@/components/ui";
import { api, saveBlob } from "@/lib/api";
import { Attach, linkKey, type Attachments } from "@/components/diagram/panels";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { useFullscreen, usePageFill, ViewModeButtons } from "@/components/view-modes";

// React Flow measures nodes in the browser, so the editor is not rendered on the server.
const DiagramEditor = dynamic(() => import("@/components/diagram/diagram-editor"), { ssr: false });
const KanbanBoard = dynamic(() => import("@/components/diagram/kanban-board"), { ssr: false });

const SAVE_AFTER_MS = 1200;
type SaveState = "saved" | "dirty" | "saving" | "error";

/** One diagram: the editor, saved a moment after each change and once more when leaving. */
export default function DiagramPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [title, setTitle] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const doc = useRef<DiagramDoc | null>(null);
  const [files, setFiles] = useState(new Map<string, DiagramFile>());
  const [linked, setLinked] = useState(new Map<string, DiagramContent>());
  const [content, setContent] = useState<DiagramContent[] | null>(null);
  const asked = useRef(false);
  const version = useRef(0);
  const token = session?.token;
  // Like the whiteboard: the diagram (with its title bar) can fill the window or the whole screen.
  const box = useRef<HTMLDivElement>(null);
  const [fullscreen, toggleFullscreen] = useFullscreen(box);
  const [filled, toggleFill] = usePageFill();
  const wide = filled || fullscreen;

  useEffect(() => {
    if (!token || !can(session?.user, "teach")) return;
    api.diagram(token, id).then(
      (r) => {
        setDiagram(r.diagram);
        setTitle(r.diagram.title);
        setFiles(new Map(r.diagram.files.map((f) => [f.id, f])));
        setLinked(new Map(r.diagram.linked.map((c) => [linkKey(c), c])));
      },
      (e) => setError(errorText(e)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads the diagram once per token and id; a refreshed session object for the same token must not reload it and reset unsaved edits
  }, [token, id, errorText]);

  const save = useCallback(async () => {
    if (!token || !doc.current) return;
    const v = version.current;
    setSaveState("saving");
    try {
      await api.updateDiagram(token, id, { doc: doc.current });
      setSaveState(version.current === v ? "saved" : "dirty");
      setError(null);
    } catch (e) {
      setSaveState("error");
      setError(errorText(e));
    }
  }, [token, id, errorText]);

  const onChange = useCallback((next: DiagramDoc) => {
    doc.current = next;
    version.current++;
    setSaveState("dirty");
  }, []);

  useEffect(() => {
    if (saveState !== "dirty") return;
    const timer = setTimeout(() => void save(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [saveState, save]);

  // Leaving the page (within the app) saves what is still open; closing the tab asks first.
  const pending = useRef(false);
  pending.current = saveState === "dirty" || saveState === "error";
  useEffect(() => () => void (pending.current && save()), [save]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saveState === "dirty" || saveState === "saving") e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveState]);

  // Files go to the server at once; the document only names them (and is saved as usual).
  const attachments = useMemo<Attachments | null>(() => {
    if (!token) return null;
    return {
      files,
      linked,
      content,
      loadContent: () => {
        if (asked.current) return;
        asked.current = true;
        api.diagramContent(token).then(
          (r) => setContent(r.content),
          (e) => {
            asked.current = false;
            setContent([]);
            setError(errorText(e));
          },
        );
      },
      remember: (c) => setLinked((m) => new Map(m).set(linkKey(c), c)),
      upload: async (file, ai) => {
        try {
          const { file: saved } = await api.uploadDiagramFile(token, id, file, ai);
          setFiles((m) => new Map(m).set(saved.id, saved));
          return saved;
        } catch (e) {
          setError(errorText(e));
          return null;
        }
      },
      removeFile: async (fileId) => {
        try {
          await api.deleteDiagramFile(token, id, fileId);
          setFiles((m) => {
            const next = new Map(m);
            next.delete(fileId);
            return next;
          });
        } catch (e) {
          setError(errorText(e));
        }
      },
      download: (f) => {
        api.diagramFile(token, id, f.id).then(
          (blob) => saveBlob(blob, f.filename),
          (e) => setError(errorText(e)),
        );
      },
    };
  }, [token, id, files, linked, content, errorText]);

  async function rename() {
    if (!token || !diagram || !title.trim() || title.trim() === diagram.title) return setTitle(diagram?.title ?? title);
    try {
      const { diagram: saved } = await api.updateDiagram(token, id, { title: title.trim() });
      setDiagram((d) => (d ? { ...d, title: saved.title } : d));
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!session) return null;
  if (!can(session.user, "teach")) return <p className="text-sm text-slate-500">{t("diagrams.onlyTeachers")}</p>;
  if (!diagram)
    return error ? (
      <ErrorText error={error} />
    ) : (
      <p className="text-sm text-slate-500">{t("diagrams.editor.loading")}</p>
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Link href="/diagrams" className="text-sm text-slate-500 hover:text-slate-900">
        {t("diagrams.editor.back")}
      </Link>
      <div
        ref={box}
        className={`flex min-h-0 flex-1 flex-col gap-3 ${filled ? "fixed inset-0 z-50" : ""} ${wide ? "bg-slate-50 p-3" : ""}`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <Input
            aria-label={t("diagrams.renameLabel")}
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => void rename()}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            className="min-w-0 max-w-xl flex-1 text-lg font-semibold"
          />
          <Badge tone="brand">{t(`diagrams.types.${diagram.type}`)}</Badge>
          <span className="text-xs text-slate-500" role="status">
            {saveState === "saved"
              ? t("diagrams.editor.saved")
              : saveState === "saving"
                ? t("diagrams.editor.saving")
                : saveState === "error"
                  ? t("diagrams.editor.failed")
                  : t("diagrams.editor.unsaved")}
          </span>
          <div className="ml-auto flex gap-1.5">
            <ViewModeButtons
              filled={filled}
              fullscreen={fullscreen}
              toggleFill={toggleFill}
              toggleFullscreen={toggleFullscreen}
            />
          </div>
        </div>
        <ErrorText error={error} />
        <div
          className={`overflow-hidden rounded-xl border border-slate-200 bg-white ${wide ? "min-h-0 flex-1" : "h-[calc(100dvh-12rem)] min-h-[28rem] xl:h-auto xl:min-h-0 xl:flex-1"}`}
        >
          <Attach.Provider value={attachments}>
            {diagram.type === "kanban" ? (
              <KanbanBoard doc={diagram.doc} title={title} onChange={onChange} />
            ) : (
              <DiagramEditor doc={diagram.doc} type={diagram.type} title={title} onChange={onChange} />
            )}
          </Attach.Provider>
        </div>
      </div>
    </div>
  );
}
