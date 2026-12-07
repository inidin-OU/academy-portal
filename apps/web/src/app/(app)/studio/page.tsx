"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Notice } from "@/components/auth-card";
import { AiAvatars } from "@/components/studio/ai-avatars";
import { Library } from "@/components/studio/recordings";
import { VideoEditorTab } from "@/components/studio/video-editor";
import { useRecorder } from "@/components/studio/recorder-bar";
import { TabBar, useTab } from "@/components/tabs";
import { Button, ErrorText, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { recognisedBy, useSpeechRecognition } from "@/lib/speech-recognition";
import { useErrorText } from "@/lib/use-error-text";

const TABS = ["recordings", "edit", "avatars"] as const;

/** Former Studio tabs that are pages of their own now; old links and bookmarks land there. */
const MOVED: Record<string, string> = { "#presentations": "/presentations", "#translate": "/translate" };

/** Media creation for trainers: record, upload, cut, and put recordings into courses. */
export default function StudioPage() {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [tab, setTab] = useTab(TABS);
  /** Who transcribes the recordings, for the note to trainers (ADR 0318); none: no transcripts, no note. */
  const transcribedBy = useSpeechRecognition()?.media ?? null;
  const recorder = useRecorder();
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<{ text: string; href?: string } | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  /** The AI provider a video uploaded next was made with (in its own web app), to mark it as AI-generated. */
  const madeWith = useRef<"synthesia" | "heygen" | "other" | null>(null);

  useEffect(() => {
    if (session && !can(session.user, "teach")) router.replace("/home");
  }, [session, router]);

  useEffect(() => {
    const moved = MOVED[window.location.hash];
    if (moved) router.replace(moved);
  }, [router]);

  // Recordings saved from the recorder bar show up in the library right away.
  useEffect(() => {
    if (recorder.savedCount) setVersion((v) => v + 1);
  }, [recorder.savedCount]);

  async function upload(file: File | undefined) {
    if (!session || !file) return;
    setError(null);
    setNotice(null);
    setUploadPct(0);
    try {
      const contentType = file.type || (/\.(m4a|mp3|wav|ogg|opus|aac)$/i.test(file.name) ? "audio/mp4" : "video/mp4");
      const { uploadUrl } = await api.createVideo(session.token, {
        filename: file.name,
        contentType,
        sizeBytes: file.size,
        title: file.name.replace(/\.[^.]+$/, "").slice(0, 200) || undefined,
        language: locale,
        ...(madeWith.current ? { aiProvider: madeWith.current } : {}),
      });
      await api.uploadVideoSource(session.token, uploadUrl, file, setUploadPct);
      setNotice({ text: t("studio.recorder.saved") });
      setVersion((v) => v + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setUploadPct(null);
      madeWith.current = null;
    }
  }

  if (!session) return null;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{t("studio.title")}</h1>
          <p className="mt-1 max-w-2xl text-slate-600 dark:text-slate-400">{t("studio.subtitle")}</p>
        </div>
        <div className={`flex flex-wrap gap-2 ${tab === "recordings" ? "" : "hidden"}`}>
          <Button onClick={recorder.open} disabled={recorder.isOpen}>
            {t("studio.newRecording")}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="video/*,audio/*"
            className="hidden"
            onChange={(e) => {
              void upload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <Button
            variant="secondary"
            disabled={uploadPct !== null}
            title={t("studio.uploadHint")}
            onClick={() => {
              madeWith.current = null;
              fileInput.current?.click();
            }}
          >
            {uploadPct !== null
              ? t("studio.uploading", { percent: Math.round(uploadPct * 100) })
              : t("studio.uploadFile")}
          </Button>
          <Select
            aria-label={t("studio.uploadAi")}
            title={t("studio.uploadAiHint")}
            value=""
            disabled={uploadPct !== null}
            className="w-auto"
            onChange={(e) => {
              madeWith.current =
                e.target.value === "heygen" ? "heygen" : e.target.value === "other" ? "other" : "synthesia";
              fileInput.current?.click();
            }}
          >
            <option value="">{t("studio.uploadAi")}</option>
            <option value="synthesia">{t("studio.uploadAiFrom", { provider: "Synthesia" })}</option>
            <option value="heygen">{t("studio.uploadAiFrom", { provider: "HeyGen" })}</option>
            <option value="other">{t("studio.uploadAiOther")}</option>
          </Select>
        </div>
      </div>
      {notice && (
        <Notice>
          {notice.text}{" "}
          {notice.href && (
            <Link href={notice.href} className="font-medium underline">
              {t("studio.insert.open")}
            </Link>
          )}
        </Notice>
      )}
      <ErrorText error={error} />
      <TabBar tabs={TABS.map((id) => ({ id, label: t(`studio.tabs.${id}`) }))} value={tab} onChange={setTab} />
      {tab === "recordings" && transcribedBy && (
        <p className="max-w-3xl text-xs text-slate-500" data-testid="studio-transcript-note">
          {t("studio.transcriptNote", recognisedBy({ t, locale }, transcribedBy))}
        </p>
      )}
      {tab === "recordings" && <Library version={version} onNotice={setNotice} />}
      {tab === "edit" && <VideoEditorTab />}
      {tab === "avatars" && (
        <AiAvatars onShowLibrary={() => setTab("recordings")} onImported={() => setVersion((v) => v + 1)} />
      )}
    </div>
  );
}
