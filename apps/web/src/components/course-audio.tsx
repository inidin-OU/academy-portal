"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CourseAudioStyle, CourseAudioView } from "@academy/contracts";
import { api } from "@/lib/api";
import { playableUrl } from "@/lib/media-pass";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, ErrorText } from "./ui";
import { Fold } from "./fold";

const STYLES: CourseAudioStyle[] = ["narrated", "dialog", "read"];

/** Minutes and seconds of a duration. */
const clock = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Listening to a course (ADR 0438): its audio versions, one episode after the other, picking up where
 * the person stopped; the lock screen and headphones control it (Media Session). Each episode has its
 * transcript and yes-or-no review questions (practice only). Heard to its end, a lesson counts as done.
 * The voices are AI voices, and the page says so. Nothing is shown when the course has no audio version.
 */
export function CourseAudioPlayer({ courseId, courseTitle }: { courseId: string; courseTitle?: string }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const [view, setView] = useState<CourseAudioView | null>(null);
  const [style, setStyle] = useState<CourseAudioStyle | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLAudioElement>(null);
  const lastSaved = useRef(0);

  useEffect(() => {
    if (!session) return;
    api.courseAudio(session.token, courseId).then(
      (v) => {
        setView(v);
        const first = STYLES.find((s) => v.versions.some((x) => x.style === s)) ?? null;
        setStyle(first);
        // Start at the first episode not yet heard.
        const eps = v.versions.find((x) => x.style === first)?.episodes ?? [];
        const next = eps.findIndex((e) => e.lessonId && !e.heard);
        setIndex(next > 0 ? next : 0);
      },
      () => setView(null),
    );
  }, [session, courseId]);

  const episodes = view?.versions.find((v) => v.style === style)?.episodes ?? [];
  const current = episodes[index];
  // The native player sends no token: the path the media cookie goes to (ADR 0337), or on
  // an organisation's own domain, where the cookie doesn't go, the same path with a pass.
  const [src, setSrc] = useState<string | null>(null);
  const position = current?.position;
  useEffect(() => {
    setSrc(null);
    if (!session || !style || position === undefined) return;
    let live = true;
    playableUrl(session.token, `/v1/course-audio/${courseId}/${style}/${position}`).then(
      (url) => live && setSrc(url),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [session, courseId, style, position]);

  const report = useCallback(
    (heard: boolean) => {
      const el = ref.current;
      if (!session || !current?.lessonId || !el) return;
      lastSaved.current = Date.now();
      void api
        .courseAudioProgress(session.token, courseId, {
          lessonId: current.lessonId,
          positionMs: Math.round(el.currentTime * 1000),
          heard,
        })
        .catch(() => {});
    },
    [session, courseId, current],
  );

  // The lock screen and headphones: title, play and pause, the next and the previous episode.
  useEffect(() => {
    if (!current || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.title,
      album: courseTitle ?? "",
      artist: t("courseAudio.aiVoices"),
    });
    navigator.mediaSession.setActionHandler("nexttrack", () => setIndex((i) => Math.min(i + 1, episodes.length - 1)));
    navigator.mediaSession.setActionHandler("previoustrack", () => setIndex((i) => Math.max(i - 1, 0)));
    return () => {
      navigator.mediaSession.setActionHandler("nexttrack", null);
      navigator.mediaSession.setActionHandler("previoustrack", null);
    };
  }, [current, courseTitle, episodes.length, t]);

  if (!session || !view || !view.versions.length || !style || !current) return null;

  const download = async () => {
    setError(null);
    try {
      await api.courseAudioDownload(session.token, courseId, style);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Fold
      title={t("courseAudio.title")}
      meta={t("courseAudio.meta", { count: episodes.length - 1 })}
      aside={<Badge tone="amber">{t("courseAudio.aiVoices")}</Badge>}
      defaultOpen
    >
      <div className="space-y-3 text-sm" data-testid="course-audio">
        {view.versions.length > 1 && (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("courseAudio.style")}>
            {STYLES.filter((s) => view.versions.some((v) => v.style === s)).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={style === s}
                onClick={() => {
                  setStyle(s);
                  setIndex(0);
                }}
                className={`rounded-lg border px-3 py-1 ${style === s ? "border-brand-500 bg-white dark:bg-slate-900" : "border-slate-200 dark:border-slate-700"}`}
              >
                {t(`courseAudio.styles.${s}`)}
              </button>
            ))}
          </div>
        )}
        <p className="font-medium">{current.title}</p>
        <audio
          key={`${style}:${current.position}`}
          ref={ref}
          controls
          preload="metadata"
          autoPlay={index > 0}
          src={src ?? undefined}
          className="w-full"
          onLoadedMetadata={(e) => {
            if (current.positionMs > 0 && !current.heard) e.currentTarget.currentTime = current.positionMs / 1000;
          }}
          onTimeUpdate={() => {
            if (Date.now() - lastSaved.current > 15_000) report(false);
          }}
          onPause={() => report(false)}
          onEnded={() => {
            report(true);
            setView(
              (v) =>
                v && {
                  ...v,
                  versions: v.versions.map((x) =>
                    x.style === style
                      ? { ...x, episodes: x.episodes.map((e, i) => (i === index ? { ...e, heard: true } : e)) }
                      : x,
                  ),
                },
            );
            if (index < episodes.length - 1) setIndex(index + 1);
          }}
        />
        {current.readInstead && <p className="text-xs text-slate-500">{t("courseAudio.readInstead")}</p>}
        {current.questions.length > 0 && (
          <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <p className="text-xs font-medium text-slate-500">{t("courseAudio.questions")}</p>
            {current.questions.map((q, qi) => {
              const key = `${style}:${current.position}:${qi}`;
              const given = answers[key];
              return (
                <div key={key} className="flex flex-wrap items-center gap-2">
                  <span>{q.question}</span>
                  <Button
                    type="button"
                    variant="secondary"
                    className="px-2 py-0.5 text-xs"
                    onClick={() => setAnswers((a) => ({ ...a, [key]: true }))}
                  >
                    {t("courseAudio.yes")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="px-2 py-0.5 text-xs"
                    onClick={() => setAnswers((a) => ({ ...a, [key]: false }))}
                  >
                    {t("courseAudio.no")}
                  </Button>
                  {given !== undefined && (
                    <span
                      className={
                        given === q.answer
                          ? "text-emerald-700 dark:text-emerald-300"
                          : "text-amber-700 dark:text-amber-300"
                      }
                    >
                      {given === q.answer ? t("courseAudio.right") : t("courseAudio.notQuite")}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <Fold title={t("courseAudio.transcript")} lazy>
          <div className="space-y-1 whitespace-pre-wrap text-slate-600 dark:text-slate-300">
            {current.transcript.map((l, i) => (
              <p key={i}>
                {current.transcript.length > 1 ? (
                  <span className="font-medium">{l.speaker === "a" ? "A" : "B"}: </span>
                ) : null}
                {l.text}
              </p>
            ))}
          </div>
        </Fold>
        <ol className="space-y-1">
          {episodes.map((e, i) => (
            <li key={e.position}>
              <button
                type="button"
                onClick={() => setIndex(i)}
                className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left hover:bg-slate-50 dark:hover:bg-slate-800 ${i === index ? "font-medium" : ""}`}
              >
                <span>{e.title}</span>
                <span className="flex items-center gap-2 text-xs text-slate-500">
                  {e.heard && <Badge tone="green">{t("courseAudio.heard")}</Badge>}
                  {clock(e.durationMs)}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p className="text-xs text-slate-500">{t("courseAudio.hint")}</p>
        {view.downloadable && (
          <Button type="button" variant="secondary" onClick={() => void download()}>
            {t("courseAudio.download")}
          </Button>
        )}
        <ErrorText error={error} />
      </div>
    </Fold>
  );
}

/**
 * For an organisation's trainers: switching on an audio version of the course, made with the
 * organisation's own AI (ADR 0438), and where each stands.
 */
export function CourseAudioSwitch({ courseId }: { courseId: string }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const [requests, setRequests] = useState<{ style: CourseAudioStyle; status: string; error: string | null }[] | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!session || !can(session.user, "teach")) return;
    api.courseAudioRequests(session.token, courseId).then(
      (r) => setRequests(r.requests),
      () => setRequests(null),
    );
  }, [session, courseId]);
  useEffect(load, [load]);
  if (!session || !can(session.user, "teach") || !requests) return null;
  const start = async (style: CourseAudioStyle) => {
    setError(null);
    try {
      await api.makeCourseAudio(session.token, courseId, style);
      load();
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Fold title={t("courseAudio.switchTitle")} meta={t("courseAudio.switchHint")} lazy>
      <ul className="space-y-2 text-sm" data-testid="course-audio-switch">
        {STYLES.map((s) => {
          const r = requests.find((x) => x.style === s);
          return (
            <li key={s} className="flex flex-wrap items-center gap-2">
              <span>{t(`courseAudio.styles.${s}`)}</span>
              {r ? (
                <Badge tone={r.status === "ready" ? "green" : r.status === "failed" ? "amber" : "slate"}>
                  {t(`courseAudio.status.${r.status as "ordered"}`)}
                </Badge>
              ) : null}
              {(!r || r.status === "failed") && (
                <Button type="button" variant="secondary" className="px-2 py-0.5 text-xs" onClick={() => void start(s)}>
                  {t("courseAudio.make")}
                </Button>
              )}
              {r?.error && <span className="text-xs text-amber-700 dark:text-amber-300">{r.error}</span>}
            </li>
          );
        })}
      </ul>
      <ErrorText error={error} />
    </Fold>
  );
}
