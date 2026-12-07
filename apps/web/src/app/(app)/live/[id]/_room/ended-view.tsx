// After a session: its summary with the recording, the questions, the polls, my notes and the transcript.
"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { ChatMessage, LiveSession, MyRecordingConsent, Poll, Question } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { TabBar, useTab } from "@/components/tabs";
import { RecordingPlayer } from "@/components/live-recording";
import { NotesPanel, useLiveErrorText } from "@/components/live-panels";
import { FollowUpAnswer } from "@/components/live-followup";
import { EndedTranscript } from "@/components/live-captions";
import { askConfirm } from "@/components/dialogs";
import { Badge, Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { DraftReview } from "./draft-review";

export const ENDED_TABS = ["recording", "questions", "polls", "notes", "transcript"] as const;

interface Summary {
  session: LiveSession;
  polls: Poll[];
  questions: Question[];
  chat: ChatMessage[];
  recordingConsent: MyRecordingConsent;
}

export function EndedView({ id, uploadPct }: { id: string; uploadPct: number | null }) {
  const { session: auth } = useAuth();
  const { t, number } = useI18n();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [period, setPeriod] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const errorText = useLiveErrorText();
  const [tab, setTab] = useTab(ENDED_TABS);
  const load = useCallback(() => {
    if (auth) void api.liveSummary(auth.token, id).then(setSummary);
  }, [auth, id]);
  useEffect(() => {
    load();
    // The recording link and AI drafts appear a little after the session ends.
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);
  if (!summary) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const { session, polls, questions } = summary;
  const moderator = Boolean(auth && (session.hostId === auth.user.id || can(auth.user, "manageOrg")));
  /** Withdrawing afterwards: from now on the recording is hidden from viewers (ADR 0309). */
  const withdraw = async () => {
    if (!auth || !(await askConfirm(t("live.recordingConsent.withdrawConfirm")))) return;
    setBusy(true);
    setFailure(null);
    try {
      await api.live(auth.token, id).recordingConsent(false);
      load();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  /** A recording without a period (from before periods existed) gets one from those leading the session. */
  const savePeriod = async () => {
    if (!auth || !period) return;
    setBusy(true);
    setFailure(null);
    try {
      await api.updateLiveSession(auth.token, id, { recordingKeepDays: Number(period) });
      setPeriod("");
      load();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/live" className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
        ← {t("live.back")}
      </Link>
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight text-brand-600">{session.title}</h1>
          <Badge>{t("live.status.ended")}</Badge>
          {!summary.session.private && (
            <Link href={`/live/${id}/attendance`} className="text-brand-600 underline">
              {t("live.attendance.title")}
            </Link>
          )}
        </div>
        <p className="mt-1 text-sm text-slate-500">{t("live.hostedBy", { name: session.hostName })}</p>
      </div>
      <TabBar
        tabs={[
          { id: "recording", label: t("live.summary.recording") },
          { id: "questions", label: `${t("live.summary.questions")} (${number(questions.length)})` },
          { id: "polls", label: `${t("live.summary.polls")} (${number(polls.length)})` },
          { id: "notes", label: t("live.tabs.notes") },
          { id: "transcript", label: t("live.captions.transcript") },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "recording" && (
        <EndedRecording
          id={id}
          auth={auth}
          session={session}
          consent={summary.recordingConsent}
          moderator={moderator}
          uploadPct={uploadPct}
          failure={failure}
          busy={busy}
          period={period}
          onPeriod={setPeriod}
          onSavePeriod={() => void savePeriod()}
          onWithdraw={() => void withdraw()}
        />
      )}
      {tab === "questions" && <EndedQuestions id={id} questions={questions} moderator={moderator} onDone={load} />}
      {tab === "transcript" && auth && (
        <Card>
          <EndedTranscript token={auth.token} sessionId={id} />
        </Card>
      )}
      {tab === "notes" && auth && (
        <Card className="h-[28rem] p-0">
          <NotesPanel actions={api.live(auth.token, id)} />
        </Card>
      )}
      {tab === "polls" && <EndedPolls polls={polls} />}
    </div>
  );
}

/** The recording tab: the player (or why there is none), its period, and my consent to withdraw. */
function EndedRecording({
  id,
  auth,
  session,
  consent,
  moderator,
  uploadPct,
  failure,
  busy,
  period,
  onPeriod,
  onSavePeriod,
  onWithdraw,
}: {
  id: string;
  auth: ReturnType<typeof useAuth>["session"];
  session: LiveSession;
  consent: MyRecordingConsent;
  moderator: boolean;
  uploadPct: number | null;
  failure: string | null;
  busy: boolean;
  period: string;
  onPeriod: (period: string) => void;
  onSavePeriod: () => void;
  onWithdraw: () => void;
}) {
  const { t, number, date } = useI18n();
  return (
    <Card>
      <h2 className="font-medium">{t("live.summary.recording")}</h2>
      <ErrorText error={failure} />
      {uploadPct !== null ? (
        <p className="mt-2 text-sm text-slate-500">
          {t("live.summary.uploading", {
            percent: number(uploadPct, { style: "percent", maximumFractionDigits: 0 }),
          })}
        </p>
      ) : session.recordingExpired ? (
        <p className="mt-2 text-sm text-slate-500">{t("live.summary.expired")}</p>
      ) : session.recordingHidden && !moderator ? (
        <p className="mt-2 text-sm text-slate-500">{t("live.summary.hidden")}</p>
      ) : session.hasRecording && auth ? (
        <RecordingDetails
          id={id}
          token={auth.token}
          session={session}
          moderator={moderator}
          busy={busy}
          period={period}
          onPeriod={onPeriod}
          onSavePeriod={onSavePeriod}
        />
      ) : (
        <p className="mt-2 text-sm text-slate-500">
          {session.recordingMode === "off" ? t("live.summary.notRecorded") : t("live.summary.noRecording")}
        </p>
      )}
      {consent.decision === "agreed" && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <span>{t("live.summary.myConsent", { date: date(consent.decidedAt!) })}</span>
          <Button variant="secondary" disabled={busy} onClick={onWithdraw}>
            {t("live.recordingConsent.withdraw")}
          </Button>
        </div>
      )}
    </Card>
  );
}

/** The recording itself, its place in the course, how long it is kept and, without a period, a field to set one. */
function RecordingDetails({
  id,
  token,
  session,
  moderator,
  busy,
  period,
  onPeriod,
  onSavePeriod,
}: {
  id: string;
  token: string;
  session: LiveSession;
  moderator: boolean;
  busy: boolean;
  period: string;
  onPeriod: (period: string) => void;
  onSavePeriod: () => void;
}) {
  const { t, date } = useI18n();
  const keptUntil =
    session.recordingKeepDays !== null && session.endedAt
      ? new Date(new Date(session.endedAt).getTime() + session.recordingKeepDays * 86_400_000).toISOString()
      : null;
  return (
    <div className="mt-3 space-y-2">
      {session.recordingHidden && <p className="text-sm text-amber-800">{t("live.summary.hiddenModerator")}</p>}
      <RecordingPlayer token={token} sessionId={id} title={session.title} />
      {session.recordingLearningObjectId && session.courseId && !session.recordingHidden && (
        <Link
          href={`/learn/${session.courseId}/${session.recordingLearningObjectId}`}
          className="inline-block text-sm text-brand-600 hover:underline"
        >
          {t("live.summary.inCourse")} →
        </Link>
      )}
      <p className="text-xs text-slate-500">
        {keptUntil ? t("live.summary.keptUntil", { date: date(keptUntil) }) : t("live.summary.keptWithoutPeriod")}
      </p>
      {moderator && session.recordingKeepDays === null && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t("live.summary.setPeriod")}>
            <Input type="number" min={1} max={3650} value={period} onChange={(e) => onPeriod(e.target.value)} />
          </Field>
          <Button variant="secondary" disabled={busy || !period} onClick={onSavePeriod}>
            {t("live.summary.savePeriod")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The questions tab: each question with its votes and answer, AI drafts to review, follow-up answers. */
function EndedQuestions({
  id,
  questions,
  moderator,
  onDone,
}: {
  id: string;
  questions: Question[];
  moderator: boolean;
  onDone: () => void;
}) {
  const { t, number } = useI18n();
  return questions.length === 0 ? (
    <Card>
      <p className="text-sm text-slate-500">{t("live.summary.noQuestions")}</p>
    </Card>
  ) : (
    <Card>
      <h2 className="font-medium">{t("live.summary.questions")}</h2>
      <ul className="mt-3 space-y-3 text-sm">
        {questions.map((q) => (
          <li key={q.id}>
            <p>
              <span
                className="mr-2 tabular-nums text-slate-500"
                aria-label={t("live.summary.votesShort", { count: q.votes })}
              >
                ▲{number(q.votes)}
              </span>
              {q.text}{" "}
              {q.status === "answered" ? (
                <Badge tone="green">{t("live.questions.answered")}</Badge>
              ) : (
                <Badge tone="amber">{t("live.questions.unanswered")}</Badge>
              )}
            </p>
            {q.answer && <p className="mt-1 pl-8 text-slate-600 dark:text-slate-400">{q.answer}</p>}
            {q.aiDraft && <DraftReview sessionId={id} question={q} onDone={onDone} />}
            {moderator && q.status === "open" && !q.aiDraft && (
              <FollowUpAnswer sessionId={id} question={q} onDone={onDone} />
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The polls tab: each poll's options with their votes, the correct one marked. */
function EndedPolls({ polls }: { polls: Poll[] }) {
  const { t } = useI18n();
  return polls.length === 0 ? (
    <Card>
      <p className="text-sm text-slate-500">{t("live.summary.noPolls")}</p>
    </Card>
  ) : (
    <Card>
      <h2 className="font-medium">{t("live.summary.polls")}</h2>
      <ul className="mt-3 space-y-4 text-sm">
        {polls.map((p) => (
          <li key={p.id}>
            <p className="font-medium">{p.question}</p>
            <ul className="mt-1 text-slate-600 dark:text-slate-400">
              {p.options.map((o) => (
                <li key={o.id}>
                  {o.text}: {t("live.summary.votesShort", { count: o.votes })}{" "}
                  {p.correctOptionId === o.id && <span aria-label={t("live.summary.correct")}>✓</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Card>
  );
}
