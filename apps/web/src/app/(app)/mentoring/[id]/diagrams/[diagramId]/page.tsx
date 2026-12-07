"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { Diagram, DiagramDoc } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, ErrorText } from "@/components/ui";
import { EditorFrame, useAutosave, useRemoteChange } from "@/components/mentoring/editor-frame";

// React Flow measures nodes in the browser, so the editor is not rendered on the server.
const DiagramEditor = dynamic(() => import("@/components/diagram/diagram-editor"), { ssr: false });
const KanbanBoard = dynamic(() => import("@/components/diagram/kanban-board"), { ssr: false });

const SAVE_AFTER_MS = 1200;

/**
 * A diagram or mind map of a mentoring workspace, saved as it changes. Without attachments: links to
 * the organisation's content and files belong to the trainers' own diagrams.
 */
export default function MentoringDiagramPage() {
  const { id, diagramId } = useParams<{ id: string; diagramId: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const token = session?.token;

  const load = useCallback(() => {
    if (!token) return;
    api
      .mentoringLibrary(token, id)
      .diagram(diagramId)
      .then((r) => (setDiagram(r.diagram), setReadOnly(r.readOnly), setGeneration((g) => g + 1)))
      .catch((e) => setLoadError(errorText(e)));
  }, [token, id, diagramId, errorText]);
  useEffect(load, [load]);

  const autosave = useAutosave<DiagramDoc>(
    (doc) => api.mentoringLibrary(token!, id).saveDiagram(diagramId, { doc }),
    SAVE_AFTER_MS,
  );
  useRemoteChange(id, "diagram", diagramId, () => autosave.idle && load());

  if (!session) return null;
  if (!diagram)
    return loadError ? (
      <ErrorText error={loadError} />
    ) : (
      <p className="text-sm text-slate-500">{t("diagrams.editor.loading")}</p>
    );
  const onChange = readOnly ? undefined : autosave.change;
  return (
    <EditorFrame
      workspaceId={id}
      title={diagram.title}
      readOnly={readOnly}
      status={autosave.state}
      error={autosave.error}
      onRename={(title) =>
        api
          .mentoringLibrary(session.token, id)
          .saveDiagram(diagramId, { title })
          .then(
            () => setDiagram((d) => (d ? { ...d, title } : d)),
            (e) => autosave.setError(errorText(e)),
          )
      }
    >
      <Badge tone="brand">{t(`diagrams.types.${diagram.type}`)}</Badge>
      <div className="h-[calc(100dvh-14rem)] min-h-[28rem] overflow-hidden rounded-xl border border-[#e1e8f3] bg-white">
        {diagram.type === "kanban" ? (
          <KanbanBoard
            key={generation}
            doc={diagram.doc}
            title={diagram.title}
            onChange={onChange}
            readOnly={readOnly}
          />
        ) : (
          <DiagramEditor
            key={generation}
            doc={diagram.doc}
            type={diagram.type}
            title={diagram.title}
            onChange={onChange}
            readOnly={readOnly}
          />
        )}
      </div>
    </EditorFrame>
  );
}
