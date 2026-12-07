"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CourseTranslationView, Formality } from "@academy/contracts";
import { defaultTarget, TargetPicker, useTranslationLanguages } from "@/components/translation";
import { Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";

const SMALL = "px-2.5 py-1 text-xs";

/** Library → Subtitles: the video's transcript as subtitles in other languages. */
export function CaptionsDialog({ videoId, onClose }: { videoId: string; onClose: () => void }) {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const languages = useTranslationLanguages();
  const [tracks, setTracks] = useState<string[] | null>(null);
  const [hasTranscript, setHasTranscript] = useState(false);
  const [target, setTarget] = useState("");
  const [formality, setFormality] = useState<Formality>("default");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const token = session?.token;
  const load = useCallback(() => {
    if (!token) return;
    api.getVideo(token, videoId).then(
      ({ video }) => {
        setTracks(video.captionTracks.map((c) => c.language));
        setHasTranscript(video.transcript.length > 0);
      },
      (err) => setError(errorText(err)),
    );
  }, [token, videoId, errorText]);
  useEffect(load, [load]);
  useEffect(() => {
    if (languages && languages !== "off" && !target) setTarget(defaultTarget(languages, locale));
  }, [languages, locale, target]);

  if (!languages || !tracks) return null;
  if (languages === "off") {
    return (
      <div className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
        <p>{t("translate.notConnected")}</p>
        <Button variant="ghost" className={SMALL} onClick={onClose}>
          {t("common.cancel")}
        </Button>
      </div>
    );
  }

  async function translate() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await api.translateCaptions(session.token, videoId, { target, formality });
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(language: string) {
    if (!session) return;
    try {
      await api.deleteCaptionTrack(session.token, videoId, language);
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const name = (code: string) => languages.target.find((l) => l.code === code)?.name ?? code;
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <p className="text-sm font-medium">{t("translate.captions.title")}</p>
      {!hasTranscript ? (
        <p className="text-sm text-slate-500">{t("translate.captions.noTranscript")}</p>
      ) : (
        <>
          {tracks.length > 0 && (
            <ul className="flex flex-wrap gap-2 text-sm">
              {tracks.map((code) => (
                <li
                  key={code}
                  className="flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pr-1 pl-3 dark:bg-slate-800"
                >
                  {name(code)}
                  <button
                    type="button"
                    onClick={() => void remove(code)}
                    aria-label={t("translate.captions.remove", { language: name(code) })}
                    className="rounded-full px-1.5 text-slate-500 hover:text-red-600"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <TargetPicker
              languages={languages}
              target={target}
              formality={formality}
              onTarget={setTarget}
              onFormality={setFormality}
            />
          </div>
          <p className="text-xs text-slate-500">{t("translate.captions.hint")}</p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {hasTranscript && (
          <Button
            type="button"
            variant="secondary"
            className={SMALL}
            disabled={busy || !target}
            onClick={() => void translate()}
          >
            {busy
              ? t("translate.busy")
              : tracks.includes(target)
                ? t("translate.captions.again")
                : t("translate.captions.go")}
          </Button>
        )}
        <Button type="button" variant="ghost" className={SMALL} onClick={onClose}>
          {t("translate.captions.close")}
        </Button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}

/** Course editor → Settings: copy the whole course into another language. */
export function CourseTranslateCard({ courseId }: { courseId: string }) {
  const { session } = useAuth();
  const { t, locale, dateTime } = useI18n();
  const errorText = useErrorText();
  const languages = useTranslationLanguages();
  const [target, setTarget] = useState("");
  const [formality, setFormality] = useState<Formality>("default");
  const [jobs, setJobs] = useState<CourseTranslationView[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (languages && languages !== "off" && !target) setTarget(defaultTarget(languages, locale));
  }, [languages, locale, target]);
  // The list refreshes itself while a translation is under way.
  const running = jobs.some((j) => j.status === "queued" || j.status === "running");
  useEffect(() => {
    if (!session || !languages || languages === "off") return;
    const load = () =>
      api.courseTranslations(session.token, courseId).then(
        (r) => setJobs(r.translations),
        () => {},
      );
    void load();
    if (!running) return;
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [session, courseId, languages, running]);

  if (!languages || languages === "off") return null;

  async function start() {
    if (!session || !(await askConfirm(t("translate.course.confirm")))) return;
    setBusy(true);
    setError(null);
    try {
      const { translation } = await api.translateCourse(session.token, courseId, { target, formality });
      setJobs((all) => [translation, ...all]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const name = (code: string) => languages.target.find((l) => l.code === code)?.name ?? code;
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("translate.course.title")}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-slate-500">{t("translate.course.intro")}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <TargetPicker
          languages={languages}
          target={target}
          formality={formality}
          onTarget={setTarget}
          onFormality={setFormality}
        />
      </div>
      <Button type="button" variant="secondary" disabled={busy || !target} onClick={() => void start()}>
        {busy ? t("translate.busy") : t("translate.course.go", { language: name(target) })}
      </Button>
      <ErrorText error={error} />
      {jobs.length > 0 && (
        <ul className="divide-y divide-slate-200 text-sm dark:divide-slate-800">
          {jobs.map((j) => (
            <li key={j.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="font-medium">{name(j.target)}</span>
              <span className={j.status === "failed" ? "text-red-600" : "text-slate-500"}>
                {t(`translate.course.statuses.${j.status}`)}
              </span>
              <span className="text-xs text-slate-500">{dateTime(j.createdAt)}</span>
              {j.targetCourseId && (
                <Link href={`/author/${j.targetCourseId}`} className="text-teal-700 underline dark:text-teal-300">
                  {j.targetTitle ?? t("translate.course.open")}
                </Link>
              )}
              {j.error && <p className="basis-full text-xs text-slate-500">{j.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
