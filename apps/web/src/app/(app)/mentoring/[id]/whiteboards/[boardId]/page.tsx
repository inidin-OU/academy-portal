"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { Whiteboard, WhiteboardScene } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ErrorText } from "@/components/ui";
import { EditorFrame, useAutosave, useRemoteChange } from "@/components/mentoring/editor-frame";

// Excalidraw needs the browser (canvas, fonts), so it is not rendered on the server.
const ExcalidrawBoard = dynamic(() => import("@/components/whiteboard/excalidraw-board"), { ssr: false });

const SAVE_AFTER_MS = 1500;

/** A whiteboard of a mentoring workspace: Excalidraw, saved as it changes. */
export default function MentoringWhiteboardPage() {
  const { id, boardId } = useParams<{ id: string; boardId: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [board, setBoard] = useState<Whiteboard | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // A new key remounts the editor with the scene the other person saved.
  const [generation, setGeneration] = useState(0);
  const token = session?.token;

  const load = useCallback(() => {
    if (!token) return;
    api
      .mentoringLibrary(token, id)
      .whiteboard(boardId)
      .then((r) => (setBoard(r.whiteboard), setReadOnly(r.readOnly), setGeneration((g) => g + 1)))
      .catch((e) => setLoadError(errorText(e)));
  }, [token, id, boardId, errorText]);
  useEffect(load, [load]);

  const autosave = useAutosave<WhiteboardScene>(
    (scene) => api.mentoringLibrary(token!, id).saveWhiteboard(boardId, { scene }),
    SAVE_AFTER_MS,
  );
  useRemoteChange(id, "whiteboard", boardId, () => autosave.idle && load());

  if (!session) return null;
  if (!board)
    return loadError ? (
      <ErrorText error={loadError} />
    ) : (
      <p className="text-sm text-slate-500">{t("whiteboard.editor.loading")}</p>
    );
  return (
    <EditorFrame
      workspaceId={id}
      title={board.title}
      readOnly={readOnly}
      status={autosave.state}
      error={autosave.error}
      onRename={(title) =>
        api
          .mentoringLibrary(session.token, id)
          .saveWhiteboard(boardId, { title })
          .then(
            () => setBoard((b) => (b ? { ...b, title } : b)),
            (e) => autosave.setError(errorText(e)),
          )
      }
    >
      <div className="h-[calc(100dvh-13rem)] min-h-[28rem] overflow-hidden rounded-xl border border-[#e1e8f3] bg-white">
        <ExcalidrawBoard
          key={generation}
          scene={board.scene}
          name={board.title}
          readOnly={readOnly}
          onSceneChange={readOnly ? undefined : autosave.change}
        />
      </div>
    </EditorFrame>
  );
}
