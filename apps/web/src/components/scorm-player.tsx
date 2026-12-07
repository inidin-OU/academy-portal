"use client";

import { AiFileBadge, AiUploadCheck } from "@/components/ai-upload";
import { useEffect, useRef, useState } from "react";
import type { ScormLaunch } from "@academy/contracts";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * Plays a SCORM 1.2 unit (ADR 0041). The package runs on the separate content host inside this
 * frame; its launch page talks to us by postMessage only. A message counts only when it comes
 * from that frame's window, from the content host's exact origin and with this attempt's
 * capability; then it is saved through the API with the learner's session, which the package
 * never sees.
 */
export function ScormPlayer({
  learningObjectId,
  onCompleted,
  ai = false,
  aiUnchecked = false,
}: {
  learningObjectId: string;
  onCompleted: () => void;
  /** The package holds AI-made media (ADR 0320). */ ai?: boolean;
  /** Not all its media could be read for that. */ aiUnchecked?: boolean;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const frame = useRef<HTMLIFrameElement>(null);
  const [launch, setLaunch] = useState<ScormLaunch | null>(null);
  const [sco, setSco] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const token = session?.token;
  useEffect(() => {
    if (!token) return;
    setLaunch(null);
    api.scormLaunch(token, learningObjectId, sco).then(setLaunch, (e) => setError(errorText(e)));
  }, [token, learningObjectId, sco, errorText]);

  useEffect(() => {
    if (!launch || !token) return;
    let done = false;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== launch.contentOrigin || e.source !== frame.current?.contentWindow) return;
      const d = e.data as {
        type?: string;
        capability?: string;
        values?: Record<string, string>;
        finish?: boolean;
        sessionSeconds?: number;
      } | null;
      if (!d || typeof d !== "object") return;
      if (d.type === "scorm-ready") {
        frame.current?.contentWindow?.postMessage(
          { type: "scorm-init", capability: launch.capability, cmi: launch.cmi },
          launch.contentOrigin,
        );
        return;
      }
      if (d.type !== "scorm-commit" || d.capability !== launch.capability) return;
      api
        .scormCommit(token, launch.attemptId, {
          capability: launch.capability,
          values: d.values ?? {},
          finish: !!d.finish,
          sessionSeconds: Math.max(0, Math.floor(d.sessionSeconds ?? 0)),
        })
        .then((r) => {
          if (!done && (r.attempt.lessonStatus === "completed" || r.attempt.lessonStatus === "passed")) {
            done = true;
            onCompleted();
          }
        })
        .catch((err) => setError(errorText(err)));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [launch, token, onCompleted, errorText]);

  return (
    <div className="flex size-full flex-col gap-2">
      {ai && (
        <p>
          <AiFileBadge ai label={t("common.aiUpload.holdsMedia")} />
        </p>
      )}
      {!ai && aiUnchecked && (
        <p className="text-xs text-slate-600 dark:text-slate-400">{t("common.aiUpload.notFullyChecked")}</p>
      )}
      {launch && launch.scos.length > 1 && (
        <label className="flex items-center gap-2 text-sm">
          {t("learn.scormUnit")}
          <select
            className="rounded-md border border-slate-300 px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-900"
            value={launch.sco}
            onChange={(e) => setSco(e.target.value)}
          >
            {launch.scos.map((s) => (
              <option key={s.identifier} value={s.identifier}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {launch && (
        <iframe
          ref={frame}
          key={launch.attemptId}
          src={launch.launchUrl}
          title={t("learn.scormTitle")}
          className="min-h-[60vh] w-full flex-1 rounded-2xl border border-slate-200 bg-white dark:border-slate-800"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
          allow="fullscreen; autoplay"
          referrerPolicy="no-referrer"
        />
      )}
      <ErrorText error={error} />
    </div>
  );
}

/** Import of a SCORM 1.2 package (ZIP) into a SCORM item, for authors. */
export function ScormImport({ learningObjectId, onImported }: { learningObjectId: string; onImported: () => void }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ai, setAi] = useState(false);

  async function upload(file: File) {
    if (!session) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { package: pkg } = await api.scormImport(session.token, learningObjectId, file, ai);
      setNotice(
        `${t("author.scorm.imported", { title: pkg.title, units: pkg.scos.length })}${pkg.aiCheckIncomplete ? ` ${t("common.aiUpload.notFullyChecked")}` : ""}`,
      );
      onImported();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 text-sm">
      <p className="text-slate-500">{t("author.scorm.hint")}</p>
      <input
        type="file"
        accept=".zip,application/zip"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
          e.target.value = "";
        }}
      />
      <AiUploadCheck checked={ai} onChange={setAi} disabled={busy} label={t("common.aiUpload.package")} />
      {busy && <p className="text-slate-500">{t("author.scorm.uploading")}</p>}
      {notice && (
        <p className="text-green-700 dark:text-green-400" role="status">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
    </div>
  );
}
