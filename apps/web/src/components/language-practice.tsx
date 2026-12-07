"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { PartnerFeedback, PronunciationResult, PublicQuestion, SpeakingFeedback } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/features";
import { useI18n } from "@/lib/i18n";
import { listenUtterance, openMicrophone } from "@/lib/utterance";
import { microphoneError, useDictation, voiceErrorKey, voiceNoticeOk } from "./dictation";
import { ReadAloudButton } from "./read-aloud";
import { Button, ErrorText } from "./ui";
import { MascotStill } from "./mascot";
import { moodSlot } from "@/lib/mascot";

const MentorPanel = dynamic(() => import("./mentor-panel").then((m) => m.MentorPanel), { ssr: false });

/** One spoken answer: a pause of 1.5 s ends it, nothing said for 10 s too, at most 30 s (what pronunciation takes). */
const ANSWER = { pauseMs: 1500, waitMs: 10_000, maxMs: 30_000, minSpeechMs: 300 };

/** A blob as base64 (for keeping a recording). */
async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Plays a blob; the slow one at three quarters of the pace (the pitch stays). */
function play(blob: Blob, slow = false) {
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.playbackRate = slow ? 0.75 : 1;
  audio.onended = () => URL.revokeObjectURL(url);
  void audio.play().catch(() => URL.revokeObjectURL(url));
}

/** Listening to a spoken question: normal and slow (ADR 0204). The audio is made once and kept. */
export function LessonAudio({ learningObjectId, questionId }: { learningObjectId: string; questionId: string }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!session) return null;
  async function listen(slow: boolean) {
    setError(null);
    try {
      let b = blob;
      if (!b) {
        setBusy(true);
        b = await api.questionAudio(session!.token, learningObjectId, questionId);
        setBlob(b);
      }
      play(b, slow);
    } catch {
      setError(t("learn.language.audioFailed"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="lesson-audio">
      <Button type="button" variant="secondary" disabled={busy} onClick={() => void listen(false)}>
        ▶ {t("learn.language.listen")}
      </Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => void listen(true)}>
        🐢 {t("learn.language.slow")}
      </Button>
      <ErrorText error={error} />
    </div>
  );
}

/** Records one answer from the microphone. */
function useRecorder() {
  const i18n = useI18n();
  const { t } = i18n;
  const { session } = useAuth();
  const view = useDictation();
  const [state, setState] = useState<"idle" | "listening">("idle");
  const [error, setError] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  async function record(): Promise<Blob | null> {
    setError(null);
    // Who hears me, the first time (ADR 0292).
    if (session && view && !(await voiceNoticeOk(session.token, view, i18n))) return null;
    let stream: MediaStream;
    try {
      stream = await openMicrophone();
    } catch (err) {
      setError(t(microphoneError(err)));
      return null;
    }
    setState("listening");
    const u = await listenUtterance(stream.getAudioTracks()[0]!, ANSWER);
    if (!u) {
      stream.getTracks().forEach((x) => x.stop());
      setState("idle");
      setError(t("voice.errors.unsupported"));
      return null;
    }
    stop.current = u.stop;
    const blob = await u.done;
    stop.current = null;
    stream.getTracks().forEach((x) => x.stop());
    setState("idle");
    if (!blob) setError(t("voice.errors.nothingHeard"));
    return blob;
  }
  return { state, error, setError, record, stop: () => stop.current?.() };
}

const tone = (score: number | null) =>
  score === null
    ? ""
    : score >= 80
      ? "text-emerald-700 dark:text-emerald-400"
      : score >= 60
        ? "text-amber-700 dark:text-amber-400"
        : "text-red-700 dark:text-red-400";

/**
 * Say it after me (ADR 0204): the sentence to say, its audio, the learner's try with feedback per
 * word (and sound where the assessment gives it), their own try to hear again and, when they keep
 * recordings, their earlier tries. Feedback for practice, never a grade.
 */
export function RepeatPractice({ learningObjectId, question }: { learningObjectId: string; question: PublicQuestion }) {
  const { t, time } = useI18n();
  const { session } = useAuth();
  const rec = useRecorder();
  const [result, setResult] = useState<PronunciationResult | null>(null);
  const [mine, setMine] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [earlier, setEarlier] = useState<{ id: string; createdAt: string; scores: Record<string, unknown> | null }[]>(
    [],
  );
  // Feedback on pronunciation is language feedback, which the organisation may switch off (ADR 0291): the sentence and its audio stay.
  const feedbackOn = useFeatures()?.languageFeedback !== false;
  const token = session?.token;
  useEffect(() => {
    if (token)
      void api.recordings(token, learningObjectId, question.id).then(
        (r) => setEarlier(r.recordings),
        () => {},
      );
  }, [token, learningObjectId, question.id]);
  if (!token || !question.say || !question.language) return null;
  async function tryIt() {
    const blob = await rec.record();
    if (!blob) return;
    setMine(blob);
    setBusy(true);
    try {
      const r = await api.assessPronunciation(token!, blob, question.say!, question.language!);
      setResult(r);
      await api
        .saveRecording(token!, learningObjectId, {
          questionId: question.id,
          audio: await base64Of(blob),
          scores: { overall: r.scores.overall, completeness: r.scores.completeness },
        })
        .catch(() => {});
      void api.recordings(token!, learningObjectId, question.id).then(
        (x) => setEarlier(x.recordings),
        () => {},
      );
    } catch (err) {
      rec.setError(t(voiceErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2" data-testid="repeat-practice">
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-base font-medium dark:bg-slate-800" lang={question.language}>
        {result
          ? result.words.map((w, i) => (
              <span
                key={i}
                className={`${tone(w.accuracy ?? (w.error === "none" ? 100 : 0))} ${w.error === "omission" ? "line-through" : ""}`}
                title={w.sounds.map((s) => `${s.sound} ${s.accuracy ?? ""}`).join(" · ")}
              >
                {w.word}{" "}
              </span>
            ))
          : question.say}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <LessonAudio learningObjectId={learningObjectId} questionId={question.id} />
        {feedbackOn && (
          <Button
            type="button"
            disabled={busy}
            onClick={() => (rec.state === "listening" ? rec.stop() : void tryIt())}
            data-testid="repeat-record"
          >
            {rec.state === "listening" ? `⏹ ${t("learn.language.stop")}` : `🎙 ${t("learn.language.sayIt")}`}
          </Button>
        )}
        {mine && (
          <Button type="button" variant="ghost" onClick={() => play(mine)}>
            {t("learn.language.hearMine")}
          </Button>
        )}
      </div>
      {busy && <p className="text-xs text-slate-500">{t("voice.working")}</p>}
      {result && (
        <p className="text-sm" role="status">
          {result.detail === "azure"
            ? t("learn.language.scores", {
                overall: result.scores.overall ?? "–",
                accuracy: result.scores.accuracy ?? "–",
                fluency: result.scores.fluency ?? "–",
              })
            : t(result.understood ? "learn.language.understood" : "learn.language.notUnderstood")}{" "}
          <span className="text-xs text-slate-500">{t("learn.language.practiceOnly")}</span>
        </p>
      )}
      <ErrorText error={rec.error} />
      {earlier.length > 0 && (
        <details className="text-xs text-slate-500">
          <summary>{t("learn.language.earlier", { n: earlier.length })}</summary>
          <ul className="mt-1 space-y-1">
            {earlier.map((e) => (
              <li key={e.id} className="flex items-center gap-2">
                <button
                  type="button"
                  className="underline"
                  onClick={() => void api.recordingAudio(token, e.id).then((b) => play(b))}
                >
                  ▶ {time(e.createdAt)}
                </button>
                {typeof e.scores?.overall === "number" && <span>{e.scores.overall as number}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** A speaking task (ADR 0204): the learner answers aloud, sees what was heard, and gets feedback with the answer said better; only where the person may use AI (ADR 0272). */
export function SpeakPractice({ learningObjectId, question }: { learningObjectId: string; question: PublicQuestion }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const rec = useRecorder();
  const [said, setSaid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<SpeakingFeedback | null>(null);
  const [busy, setBusy] = useState(false);
  const features = useFeatures();
  // The feedback comes from an AI: only where the person may use AI (ADR 0272) and the organisation left language feedback on (ADR 0291).
  if (!session || !question.language || !features?.practice || !features.languageFeedback) return null;
  const token = session.token;
  async function answer() {
    const blob = await rec.record();
    if (!blob) return;
    setBusy(true);
    setFeedback(null);
    try {
      const { text } = await api.dictate(token, blob, question.language);
      setSaid(text);
      if (!text) return rec.setError(t("voice.errors.notUnderstood"));
      setFeedback(await api.speakingFeedback(token, learningObjectId, question.id, text));
    } catch (err) {
      rec.setError(t(voiceErrorKey(err)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2" data-testid="speak-practice">
      <Button type="button" disabled={busy} onClick={() => (rec.state === "listening" ? rec.stop() : void answer())}>
        {rec.state === "listening" ? `⏹ ${t("learn.language.stop")}` : `🎙 ${t("learn.language.answerAloud")}`}
      </Button>
      {busy && <p className="text-xs text-slate-500">{t("voice.working")}</p>}
      {said && (
        <p className="text-sm italic text-slate-600 dark:text-slate-300" lang={question.language}>
          „{said}“
        </p>
      )}
      {feedback && (
        <div className="space-y-1 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700" role="status">
          <p className="flex items-center gap-2 font-medium">
            {/* The AI's feedback with its face (ADR 0368): the mood the API checked against the list. */}
            <MascotStill slot={moodSlot(feedback.mood)} size={28} />
            {t(feedback.fulfilled ? "learn.language.fulfilled" : "learn.language.notFulfilled")}
          </p>
          <p>{feedback.feedback}</p>
          <p lang={question.language}>
            <span className="text-xs text-slate-500">{t("learn.language.better")}</span> {feedback.better}{" "}
            <ReadAloudButton text={feedback.better} language={question.language} />
          </p>
          <p className="text-xs text-slate-500">{t("learn.language.practiceOnly")}</p>
        </div>
      )}
      <ErrorText error={rec.error} />
    </div>
  );
}

/**
 * A role play (ADR 0204): its card, then a conversation with the companion as partner in the
 * language (typed, dictated or spoken), at a strictness the learner picks, and feedback afterwards.
 */
export function RolePlay({ question, courseId }: { question: PublicQuestion; courseId?: string }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [strictness, setStrictness] = useState<"gentle" | "normal" | "strict">("normal");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<PartnerFeedback | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The feedback afterwards is language feedback (ADR 0291); the role play itself stays.
  const feedbackOn = useFeatures()?.languageFeedback !== false;
  const card = question.roleplay;
  if (!session || !card || !question.language) return null;
  const language = question.language;
  async function askFeedback() {
    if (!conversationId) return;
    setError(null);
    try {
      setFeedback(await api.partnerFeedback(session!.token, conversationId, language));
    } catch (err) {
      setError(t(voiceErrorKey(err)));
    }
  }
  return (
    <div className="space-y-2" data-testid="roleplay">
      <dl className="grid gap-1 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800 sm:grid-cols-[8rem_1fr]">
        <dt className="text-slate-500">{t("learn.language.scenario")}</dt>
        <dd>{card.scenario}</dd>
        <dt className="text-slate-500">{t("learn.language.partnerIs")}</dt>
        <dd>{card.aiRole}</dd>
        <dt className="text-slate-500">{t("learn.language.yourGoal")}</dt>
        <dd>{card.goal}</dd>
        {card.phrases.length > 0 && (
          <>
            <dt className="text-slate-500">{t("learn.language.phrases")}</dt>
            <dd lang={language}>{card.phrases.join(" · ")}</dd>
          </>
        )}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm">
          {t("learn.language.strictness")}{" "}
          <select
            className="rounded border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-900"
            value={strictness}
            onChange={(e) => setStrictness(e.target.value as typeof strictness)}
          >
            {(["gentle", "normal", "strict"] as const).map((s) => (
              <option key={s} value={s}>
                {t(`learn.language.strict.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <Button type="button" variant={open ? "ghost" : "primary"} onClick={() => setOpen((o) => !o)}>
          {open ? t("learn.language.endRoleplay") : t("learn.language.startRoleplay")}
        </Button>
        {conversationId && feedbackOn && (
          <Button type="button" variant="secondary" onClick={() => void askFeedback()}>
            {t("learn.language.feedback")}
          </Button>
        )}
      </div>
      {open && (
        <MentorPanel
          courseId={courseId}
          className="h-[28rem]"
          partner={{ language, strictness, roleplay: card }}
          onConversation={setConversationId}
        />
      )}
      <ErrorText error={error} />
      {feedback && (
        <div
          className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700"
          role="status"
          data-testid="partner-feedback"
        >
          {feedback.good.length > 0 && (
            <div>
              <p className="font-medium">{t("learn.language.good")}</p>
              <ul className="list-disc pl-5">
                {feedback.good.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </div>
          )}
          {feedback.practise.length > 0 && (
            <div>
              <p className="font-medium">{t("learn.language.practise")}</p>
              <ul className="space-y-1">
                {feedback.practise.map((p, i) => (
                  <li key={i} lang={language}>
                    <span className="line-through opacity-70">{p.said}</span> → {p.better}{" "}
                    <ReadAloudButton text={p.better} language={language} />{" "}
                    <span className="text-xs text-slate-500" lang="">
                      {p.why}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {feedback.words.length > 0 && (
            <div>
              <p className="font-medium">{t("learn.language.words")}</p>
              <ul className="grid gap-1 sm:grid-cols-2">
                {feedback.words.map((w, i) => (
                  <li key={i}>
                    <span lang={language}>{w.word}</span> <ReadAloudButton text={w.word} language={language} /> –{" "}
                    {w.meaning}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-slate-500">{t("learn.language.practiceOnly")}</p>
        </div>
      )}
    </div>
  );
}
