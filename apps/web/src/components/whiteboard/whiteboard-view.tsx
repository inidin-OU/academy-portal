"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { Whiteboard } from "@academy/contracts";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

// Excalidraw needs the browser (canvas, fonts), so it is not rendered on the server.
const ExcalidrawBoard = dynamic(() => import("./excalidraw-board"), { ssr: false });

/** A whiteboard in a course: learners look at it (move, zoom, full screen) without changing it. */
export function WhiteboardView({ whiteboardId, className }: { whiteboardId: string; className?: string }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [board, setBoard] = useState<Whiteboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    setBoard(null);
    api.whiteboard(session.token, whiteboardId).then(
      (r) => setBoard(r.whiteboard),
      (e) => setError(errorText(e)),
    );
  }, [session, whiteboardId, errorText]);

  if (!board)
    return error ? (
      <ErrorText error={error} />
    ) : (
      <p className="text-sm text-slate-500">{t("whiteboard.editor.loading")}</p>
    );
  return (
    <div className={`overflow-hidden rounded-xl border border-slate-200 bg-white ${className ?? "h-[70vh] min-h-80"}`}>
      <ExcalidrawBoard key={board.id} scene={board.scene} name={board.title} readOnly />
    </div>
  );
}
