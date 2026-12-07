"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { OpenLiveQuestion, Question } from "@academy/contracts";
import { Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useLiveErrorText } from "@/components/live-panels";

/** Following up a question left open: a written answer goes to every participant's messages. */
export function FollowUpAnswer({
  sessionId,
  question,
  onDone,
}: {
  sessionId: string;
  question: Question;
  onDone: () => void;
}) {
  const { session: auth } = useAuth();
  const { t } = useI18n();
  const errorText = useLiveErrorText();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = async (status: "answered" | "dismissed", answer?: string) => {
    if (!auth) return;
    setBusy(true);
    setError(null);
    try {
      await api.live(auth.token, sessionId).setQuestion(question.id, status, answer);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 space-y-2 pl-8">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={2000}
        aria-label={t("live.followUp.label")}
        placeholder={t("live.followUp.placeholder")}
        className="w-full rounded-md border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900"
      />
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !text.trim()} onClick={() => void set("answered", text.trim())}>
          {t("live.followUp.send")}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => void set("answered")}>
          {t("live.followUp.answeredAloud")}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => void set("dismissed")}>
          {t("live.questions.dismiss")}
        </Button>
      </div>
    </div>
  );
}

/** For trainers on the live page: questions their ended sessions left open, by session. */
export function OpenLiveQuestions() {
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const [questions, setQuestions] = useState<OpenLiveQuestion[]>([]);
  useEffect(() => {
    if (session)
      void api.openLiveQuestions(session.token).then(
        (r) => setQuestions(r.questions),
        () => {},
      );
  }, [session]);
  if (!questions.length) return null;

  const sessions = questions.reduce<
    { id: string; title: string; endedAt: string | null; questions: OpenLiveQuestion[] }[]
  >((acc, q) => {
    const s = acc.find((x) => x.id === q.sessionId);
    if (s) s.questions.push(q);
    else acc.push({ id: q.sessionId, title: q.sessionTitle, endedAt: q.endedAt, questions: [q] });
    return acc;
  }, []);
  return (
    <Card className="border-amber-300 dark:border-amber-700">
      <h2 className="font-medium">{t("live.followUp.title", { count: questions.length })}</h2>
      <p className="mt-1 text-sm text-slate-500">{t("live.followUp.hint")}</p>
      <ul className="mt-3 space-y-3">
        {sessions.map((s) => (
          <li key={s.id}>
            <Link
              href={`/live/${s.id}#questions`}
              className="block rounded-xl border border-slate-200 p-3 hover:border-teal-400 dark:border-slate-800"
            >
              <p className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">{s.title}</span>
                {s.endedAt && <span className="text-xs text-slate-500">{dateTime(s.endedAt)}</span>}
              </p>
              <ul className="mt-1 space-y-0.5 text-sm text-slate-600 dark:text-slate-400">
                {s.questions.slice(0, 3).map((q) => (
                  <li key={q.id} className="truncate">
                    ▲{q.votes} {q.text}
                  </li>
                ))}
              </ul>
              {s.questions.length > 3 && (
                <p className="mt-1 text-xs text-slate-500">
                  {t("live.followUp.more", { count: s.questions.length - 3 })}
                </p>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
