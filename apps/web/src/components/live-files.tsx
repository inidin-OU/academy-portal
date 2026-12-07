"use client";

import { AiFileBadge, AiUploadCheck } from "@/components/ai-upload";
import { useRef, useState, type DragEvent } from "react";
import { LIVE_FILE_MAX_BYTES, LIVE_FILE_TYPES, type LiveFile, type LiveSessionState } from "@academy/contracts";
import { ApiRequestError, api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { downloadThroughPass } from "@/lib/media-pass";
import { mediaSrc } from "./course-cover";
import { useAction } from "./live-actions";
import { Icon } from "./live-room/shell";
import { Button, ErrorText } from "./ui";
import { askConfirm } from "@/components/dialogs";

type Api = ReturnType<typeof api.live>;

export const FILE_ACCEPT = Object.keys(LIVE_FILE_TYPES)
  .map((ext) => `.${ext}`)
  .join(",");

/** "1.2 MB", "340 kB" in the reader's language. */
export function useFileSize() {
  const { number } = useI18n();
  return (bytes: number) =>
    bytes >= 1_000_000
      ? number(bytes / 1_000_000, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 })
      : number(Math.max(1, Math.round(bytes / 1000)), { style: "unit", unit: "kilobyte" });
}

/** Uploads a file to the session, checking kind and size first (the API checks again). */
export function useFileUpload(actions: Api) {
  const [progress, setProgress] = useState<number | null>(null);
  /** Said before the files are chosen: a model made them (ADR 0317). */
  const [ai, setAi] = useState(false);
  const upload = async (file: File): Promise<LiveFile> => {
    const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
    if (!ext || !LIVE_FILE_TYPES[ext]) throw new ApiRequestError(415, "unsupported_file", file.name);
    if (file.size > LIVE_FILE_MAX_BYTES) throw new ApiRequestError(413, "file_too_large", file.name);
    setProgress(0);
    try {
      return (await actions.uploadFile(file, setProgress, ai)).file;
    } finally {
      setProgress(null);
    }
  };
  return { upload, progress, ai, setAi };
}

/** A link that downloads one of the session's files. */
export function FileLink({
  file,
  className = "",
}: {
  file: { name: string; sizeBytes: number; url?: string };
  className?: string;
}) {
  const size = useFileSize();
  const { session } = useAuth();
  const body = (
    <>
      <Icon name="clip" className="size-4 shrink-0" />
      <span className="min-w-0 truncate">{file.name}</span>
      <span className="shrink-0 text-xs text-slate-500">{size(file.sizeBytes)}</span>
    </>
  );
  return file.url ? (
    <a
      href={mediaSrc(file.url)}
      onClick={downloadThroughPass(session?.token, file.url)}
      download={file.name}
      className={`flex items-center gap-1.5 hover:underline ${className}`}
    >
      {body}
    </a>
  ) : (
    <span className={`flex items-center gap-1.5 text-slate-500 ${className}`}>{body}</span>
  );
}

/**
 * The session's files: handouts from the trainers and what participants share (once the host
 * allows it). Everyone downloads them; whoever shared one, and moderators, remove it.
 */
export function FilesPanel({
  state,
  token,
  trainer,
  moderator,
  lead,
  actions,
}: {
  state: LiveSessionState;
  token: string;
  trainer: boolean;
  moderator: boolean;
  lead: boolean;
  actions: Api;
}) {
  const { t, time } = useI18n();
  const size = useFileSize();
  const { error, run } = useAction();
  const { upload, progress, ai, setAi } = useFileUpload(actions);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const live = state.session.status === "live";
  const ended = state.session.status === "ended";
  const canUpload = !ended && (trainer || (state.session.participantUploads && live));
  const add = (files: FileList | null) => {
    for (const f of files ? [...files] : []) void run(() => upload(f));
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (canUpload) add(e.dataTransfer.files);
  };

  return (
    <div
      className={`flex h-full flex-col ${over ? "bg-teal-50" : ""}`}
      onDragOver={(e) => {
        if (!canUpload || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <div className="space-y-2 border-b border-[#e1e8f3] p-3 text-sm">
        {canUpload ? (
          <>
            <Button variant="secondary" disabled={progress !== null} onClick={() => input.current?.click()}>
              {progress === null
                ? `⬆ ${t("live.files.upload")}`
                : t("live.files.uploading", { percent: Math.round(progress * 100) })}
            </Button>
            <input
              ref={input}
              type="file"
              multiple
              accept={FILE_ACCEPT}
              className="hidden"
              onChange={(e) => {
                add(e.target.files);
                e.target.value = "";
              }}
            />
            <p className="text-xs text-slate-500">{t("live.files.hint")}</p>
            <AiUploadCheck checked={ai} onChange={setAi} disabled={progress !== null} />
          </>
        ) : (
          <p className="text-xs text-slate-500">{t("live.files.onlyTrainers")}</p>
        )}
        {lead && !ended && (
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={state.session.participantUploads}
              onChange={(e) =>
                void run(() => api.updateLiveSession(token, state.session.id, { participantUploads: e.target.checked }))
              }
            />
            {t("live.files.allowParticipants")}
          </label>
        )}
        <ErrorText error={error} />
      </div>
      <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto px-3">
        {state.files.length === 0 && <li className="py-3 text-sm text-slate-500">{t("live.files.empty")}</li>}
        {[...state.files].reverse().map((f) => {
          const mine = f.uploadedBy?.userId === state.me.userId;
          return (
            <li key={f.id} className="flex items-center gap-2 py-2 text-sm">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#eef3fa] text-[10px] font-bold text-[#1a3865] uppercase">
                {/\.([a-z0-9]+)$/i.exec(f.name)?.[1]?.slice(0, 4) ?? "?"}
              </span>
              <a
                href={mediaSrc(f.url)}
                onClick={downloadThroughPass(token, f.url)}
                download={f.name}
                className="min-w-0 flex-1 hover:underline"
              >
                <span className="block truncate font-medium">{f.name}</span>
                <AiFileBadge ai={f.aiGenerated} />
                <span className="block truncate text-xs text-slate-500">
                  {[size(f.sizeBytes), f.uploadedBy?.name, time(f.createdAt)].filter(Boolean).join(" · ")}
                </span>
              </a>
              {(mine || moderator) && !ended && (
                <button
                  type="button"
                  onClick={async () =>
                    (await askConfirm(t("live.files.removeConfirm", { name: f.name }))) &&
                    void run(() => actions.deleteFile(f.id))
                  }
                  aria-label={t("live.files.remove", { name: f.name })}
                  title={t("live.files.remove", { name: f.name })}
                  className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                  ✕
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
