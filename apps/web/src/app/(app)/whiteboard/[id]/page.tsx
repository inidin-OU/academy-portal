"use client";

import { AiUploadCheck } from "@/components/ai-upload";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Whiteboard, WhiteboardScene } from "@academy/contracts";
import { ErrorText, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

// Excalidraw needs the browser (canvas, fonts), so it is not rendered on the server.
const ExcalidrawBoard = dynamic(() => import("@/components/whiteboard/excalidraw-board"), { ssr: false });

const SAVE_AFTER_MS = 1500;
type SaveState = "saved" | "dirty" | "saving" | "error";

/** One whiteboard: Excalidraw, saved a moment after each change and once more when leaving. */
export default function WhiteboardPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [board, setBoard] = useState<Whiteboard | null>(null);
  const [title, setTitle] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const scene = useRef<WhiteboardScene | null>(null);
  const version = useRef(0);
  const token = session?.token;
  const teaches = can(session?.user, "teach");

  useEffect(() => {
    if (!token || !teaches) return;
    api.whiteboard(token, id).then(
      (r) => {
        setBoard(r.whiteboard);
        setTitle(r.whiteboard.title);
      },
      (e) => setError(errorText(e)),
    );
  }, [token, id, teaches, errorText]);

  /** Said before a picture is put on the board: a model made it (ADR 0320). Read at each save. */
  const [aiNew, setAiNew] = useState(false);
  const aiPictures = useRef(false);
  aiPictures.current = aiNew;

  const save = useCallback(async () => {
    if (!token || !scene.current) return;
    const v = version.current;
    setSaveState("saving");
    try {
      await api.updateWhiteboard(token, id, {
        scene: scene.current,
        ...(aiPictures.current ? { aiPictures: true } : {}),
      });
      setSaveState(version.current === v ? "saved" : "dirty");
      setError(null);
    } catch (e) {
      setSaveState("error");
      setError(errorText(e));
    }
  }, [token, id, errorText]);

  const onSceneChange = useCallback((next: WhiteboardScene) => {
    scene.current = next;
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

  async function rename() {
    if (!token || !board || !title.trim() || title.trim() === board.title) return setTitle(board?.title ?? title);
    try {
      const { whiteboard } = await api.updateWhiteboard(token, id, { title: title.trim() });
      setBoard((b) => (b ? { ...b, title: whiteboard.title } : b));
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!session) return null;
  if (!can(session.user, "teach")) return <p className="text-sm text-slate-500">{t("whiteboard.onlyTeachers")}</p>;
  if (!board)
    return error ? (
      <ErrorText error={error} />
    ) : (
      <p className="text-sm text-slate-500">{t("whiteboard.editor.loading")}</p>
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Link href="/whiteboard" className="text-sm text-slate-500 hover:text-slate-900">
        {t("whiteboard.editor.back")}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <Input
          aria-label={t("whiteboard.renameLabel")}
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => void rename()}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className="max-w-xl text-lg font-semibold"
        />
        <span className="text-xs text-slate-500" role="status">
          {saveState === "saved"
            ? t("whiteboard.editor.saved")
            : saveState === "saving"
              ? t("whiteboard.editor.saving")
              : saveState === "error"
                ? t("whiteboard.editor.failed")
                : t("whiteboard.editor.unsaved")}
        </span>
      </div>
      <AiUploadCheck
        checked={aiNew}
        onChange={setAiNew}
        label={t("common.aiUpload.pictures")}
        hint={t("common.aiUpload.picturesHint")}
      />
      <ErrorText error={error} />
      <div className="h-[calc(100dvh-12rem)] min-h-[28rem] overflow-hidden rounded-xl border border-slate-200 bg-white xl:h-auto xl:min-h-0 xl:flex-1">
        <ExcalidrawBoard scene={board.scene} name={board.title} onSceneChange={onSceneChange} />
      </div>
    </div>
  );
}
