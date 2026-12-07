"use client";

/** A video learning object: upload, processing, captions and checkpoints. */

import { AiUploadCheck } from "@/components/ai-upload";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  VideoContent,
  transcriptLanguages,
  type Checkpoint,
  type LearningObject,
  type QuizQuestion,
  type VideoDetail,
} from "@academy/contracts";
import { api, apiUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { VideoPlayer, formatTime } from "../video-player";
import { Badge, Button, ErrorText, Field, Input, Select } from "../ui";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { emptyQuestion, questionComplete, QuestionEditor } from "./quiz";

/** How far the upload has come, while it runs. */
function UploadProgress({ pct: uploadPct }: { pct: number | null }) {
  const { t } = useI18n();
  return (
    <>
      {uploadPct !== null && (
        <div
          className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
          role="progressbar"
          aria-label={t("author.video.uploadProgress")}
          aria-valuenow={Math.round(uploadPct * 100)}
        >
          <div className="h-full bg-brand-600 transition-all" style={{ width: `${uploadPct * 100}%` }} />
        </div>
      )}
    </>
  );
}

/** The upload button, with the percentage while it runs. */
function UploadButton({ pct, disabled, onUpload }: { pct: number | null; disabled: boolean; onUpload: () => void }) {
  const { t, number } = useI18n();
  return (
    <Button type="button" variant="secondary" disabled={disabled} onClick={onUpload}>
      {pct !== null
        ? t("author.video.uploading", {
            percent: number(pct, { style: "percent", maximumFractionDigits: 0 }),
          })
        : t("author.video.upload")}
    </Button>
  );
}

export const statusTone = {
  uploading: "slate",
  queued: "amber",
  processing: "amber",
  ready: "green",
  failed: "slate",
} as const;

/**
 * Upload, processing status, captions and checkpoints for one video learning
 * object. `refreshKey` changes when the course channel reports a processed video.
 */
export function VideoPanel({
  lo,
  refreshKey,
  onChanged,
}: {
  lo: LearningObject;
  refreshKey: number;
  onChanged: () => void;
}) {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const content = VideoContent.parse(lo.content);
  const [video, setVideo] = useState<VideoDetail | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [captions, setCaptions] = useState<File | null>(null);
  const [language, setLanguage] = useState<string>(locale);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const captionInput = useRef<HTMLInputElement>(null);

  const languageName = (code: string) => {
    try {
      const name = new Intl.DisplayNames([locale], { type: "language" }).of(code);
      return name ? name.charAt(0).toLocaleUpperCase(locale) + name.slice(1) : code;
    } catch {
      return code;
    }
  };

  const assetId = content.videoAssetId;
  const reload = useCallback(() => {
    if (!session || !assetId) return;
    api
      .getVideo(session.token, assetId)
      .then((r) => setVideo(r.video))
      .catch((e) => setError(errorText(e)));
  }, [session, assetId, errorText]);
  // refreshKey is listed to load again when the course channel reports a processed video.
  useEffect(() => reload(), [reload, refreshKey]);

  // Realtime notifications drive updates; a slow poll covers a missed event.
  const busy = video?.status === "queued" || video?.status === "processing";
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [busy, reload]);

  /** Said before the video is uploaded: a model made it (ADR 0317). */
  const [aiVideo, setAiVideo] = useState(false);

  async function upload() {
    if (!session || !file) return;
    setError(null);
    setUploadPct(0);
    try {
      const { video: created, uploadUrl } = await api.createVideo(session.token, {
        filename: file.name,
        contentType: file.type || "video/mp4",
        sizeBytes: file.size,
        learningObjectId: lo.id,
        language,
        ...(aiVideo ? { aiProvider: "other" as const } : {}),
      });
      // Captions first, so the first processing pass already has a transcript.
      if (captions) await api.uploadCaptions(session.token, created.id, captions);
      await api.uploadVideoSource(session.token, uploadUrl, file, setUploadPct);
      setFile(null);
      setCaptions(null);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setUploadPct(null);
    }
  }

  async function replaceCaptions(f: File) {
    if (!session || !assetId) return;
    setError(null);
    try {
      await api.uploadCaptions(session.token, assetId, f);
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!assetId) {
    return (
      <div className="mt-2 space-y-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_140px] [&>*]:min-w-0">
          <Field label={t("author.video.file")}>
            <Input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <AiUploadCheck checked={aiVideo} onChange={setAiVideo} className="mt-2" />
          </Field>
          <Field label={t("author.video.captions")} hint={t("author.video.captionsHint")}>
            <Input type="file" accept=".vtt,.srt,text/vtt" onChange={(e) => setCaptions(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label={t("author.video.language")}>
            <Select value={language} onChange={(e) => setLanguage(e.target.value)}>
              {transcriptLanguages.map((l) => (
                <option key={l} value={l}>
                  {languageName(l)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <UploadProgress pct={uploadPct} />
        <ErrorText error={error} />
        <UploadButton pct={uploadPct} disabled={!file || uploadPct !== null} onUpload={upload} />
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
      {video && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {video.thumbnailUrl && <img src={apiUrl(video.thumbnailUrl)} alt="" className="h-12 rounded" />}
          <Badge tone={statusTone[video.status]}>{t(`author.video.status.${video.status}` as MessageKey)}</Badge>
          {video.status === "ready" && (
            <span className="text-slate-500">
              {t("author.video.readyInfo", {
                duration: formatTime(video.durationMs ?? 0),
                height: video.height ?? 0,
                lines: video.transcript.length,
                chapters: video.chapters.length,
              })}
            </span>
          )}
          {busy && <span className="text-slate-500">{t("author.video.processing")}</span>}
          {video.status === "failed" && <span className="text-red-600">{video.error}</span>}
          {video.status === "ready" && (
            <>
              <input
                ref={captionInput}
                type="file"
                accept=".vtt,.srt,text/vtt"
                hidden
                onChange={(e) => e.target.files?.[0] && replaceCaptions(e.target.files[0])}
              />
              <Button type="button" variant="ghost" onClick={() => captionInput.current?.click()}>
                {video.hasCaptions ? t("author.video.replaceCaptions") : t("author.video.addCaptions")}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setPreviewing((p) => !p)}>
                {previewing
                  ? t("author.video.hidePreview")
                  : t("author.video.preview", { count: content.checkpoints.length })}
              </Button>
            </>
          )}
        </div>
      )}
      <ErrorText error={error} />
      {previewing && video?.status === "ready" && (
        <CheckpointEditor lo={lo} checkpoints={content.checkpoints} onChanged={onChanged} />
      )}
    </div>
  );
}

export function CheckpointEditor({
  lo,
  checkpoints,
  onChanged,
}: {
  lo: LearningObject;
  checkpoints: Checkpoint[];
  onChanged: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const content = VideoContent.parse(lo.content);
  const [atMs, setAtMs] = useState(0);
  const [question, setQuestion] = useState<QuizQuestion>(emptyQuestion);
  const [error, setError] = useState<string | null>(null);

  async function save(next: Checkpoint[]) {
    if (!session) return;
    setError(null);
    try {
      await api.updateLearningObject(session.token, lo.id, {
        content: { ...content, checkpoints: next.sort((a, b) => a.atMs - b.atMs) },
      });
      onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="space-y-4">
      <VideoPlayer videoAssetId={content.videoAssetId!} learningObjectId={lo.id} preview onTime={setAtMs} />
      {checkpoints.length > 0 && (
        <ul className="space-y-1 text-sm">
          {checkpoints.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3">
              <span>
                <span className="mr-2 tabular-nums text-slate-500">{formatTime(c.atMs)}</span>
                {c.question.prompt}
              </span>
              <Button type="button" variant="ghost" onClick={() => save(checkpoints.filter((x) => x.id !== c.id))}>
                {t("author.checkpoints.remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2">
        <p className="text-sm font-medium">
          {t("author.checkpoints.newAt", { time: formatTime(atMs) })}
          <span className="font-normal text-slate-500">{t("author.checkpoints.pauseHint")}</span>
        </p>
        <QuestionEditor value={question} onChange={setQuestion} />
        <ErrorText error={error} />
        <Button
          type="button"
          disabled={!questionComplete(question)}
          onClick={async () => {
            await save([
              ...checkpoints,
              { id: Math.random().toString(36).slice(2, 10), atMs: Math.round(atMs), question },
            ]);
            setQuestion(emptyQuestion());
          }}
        >
          {t("author.checkpoints.add")}
        </Button>
      </div>
    </div>
  );
}
