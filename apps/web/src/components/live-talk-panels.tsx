"use client";

/** A live session's chat, questions and polls. */

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ChatMessage, LiveFile, Poll, Question } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { useAction } from "./live-actions";
import { FILE_ACCEPT, FileLink, useFileUpload } from "./live-files";
import { Icon } from "./live-room/shell";
import { Badge, Button, ErrorText, Input } from "./ui";

export type Api = ReturnType<typeof import("@/lib/api").api.live>;

export function ChatPanel({
  messages,
  files,
  live,
  canAttach,
  actions,
  selfId,
}: {
  messages: ChatMessage[];
  /** The session's files, for the attachments' download links. */
  files: LiveFile[];
  live: boolean;
  canAttach: boolean;
  actions: Api;
  selfId: string;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const { error, run } = useAction();
  const { upload, progress } = useFileUpload(actions);
  const attach = useRef<HTMLInputElement>(null);
  const links = new Map(files.map((f) => [f.id, f]));
  const end = useRef<HTMLLIElement>(null);
  // Braces: scrollIntoView returns a promise in newer browsers, which React would call as a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length]);
  return (
    <div className="flex h-full flex-col">
      <ol className="flex-1 space-y-2 overflow-y-auto p-3 text-sm" aria-live="polite">
        {messages.length === 0 && <li className="text-slate-500">{t("live.chat.empty")}</li>}
        {messages.map((m) => (
          <li key={m.id} className="break-words">
            <span className={`font-medium ${m.userId === selfId ? "text-brand-600" : ""}`}>{m.name}</span>{" "}
            <span className="text-slate-700 dark:text-slate-300">{m.text}</span>
            {m.file !== undefined && (
              <span className="mt-1 block max-w-full rounded-lg border border-[#e1e8f3] bg-[#f8fafd] px-2 py-1.5">
                {m.file ? (
                  <FileLink file={links.get(m.file.id) ?? m.file} />
                ) : (
                  <span className="text-xs text-slate-500">{t("live.files.gone")}</span>
                )}
              </span>
            )}
          </li>
        ))}
        <li ref={end} />
      </ol>
      {live && (
        <form
          className="flex gap-2 border-t border-slate-200 p-2 dark:border-slate-800"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!text.trim()) return;
            void run(async () => {
              await actions.chat(text);
              setText("");
            });
          }}
        >
          {canAttach && (
            <>
              <button
                type="button"
                disabled={progress !== null}
                onClick={() => attach.current?.click()}
                aria-label={t("live.files.attach")}
                title={
                  progress === null
                    ? t("live.files.attach")
                    : t("live.files.uploading", { percent: Math.round(progress * 100) })
                }
                className="shrink-0 rounded-lg px-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
              >
                <Icon name="clip" className="size-5" />
              </button>
              <input
                ref={attach}
                type="file"
                accept={FILE_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f)
                    void run(async () => {
                      const file = await upload(f);
                      await actions.chat(text, file.id);
                      setText("");
                    });
                }}
              />
            </>
          )}
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("live.chat.placeholder")}
            aria-label={t("live.chat.label")}
            maxLength={1000}
            className="min-w-0"
          />
          <Button type="submit" variant="secondary">
            {t("common.send")}
          </Button>
        </form>
      )}
      <ErrorText error={error} />
    </div>
  );
}

export function QuestionsPanel({
  questions,
  live,
  moderator,
  actions,
}: {
  questions: Question[];
  live: boolean;
  moderator: boolean;
  actions: Api;
}) {
  const { t, number } = useI18n();
  const [text, setText] = useState("");
  const [answering, setAnswering] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const { error, run } = useAction();
  return (
    <div className="flex h-full flex-col">
      {live && (
        <form
          className="flex gap-2 border-b border-slate-200 p-2 dark:border-slate-800"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void run(async () => {
              await actions.ask(text);
              setText("");
            });
          }}
        >
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("live.questions.placeholder")}
            aria-label={t("live.questions.label")}
            minLength={3}
            maxLength={500}
            className="min-w-0"
          />
          <Button type="submit" variant="secondary" disabled={text.trim().length < 3}>
            {t("live.questions.ask")}
          </Button>
        </form>
      )}
      <ErrorText error={error} />
      <ol className="flex-1 space-y-2 overflow-y-auto p-3">
        {questions.length === 0 && <li className="text-sm text-slate-500">{t("live.questions.empty")}</li>}
        {questions.map((q) => (
          <li key={q.id} className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
            <div className="flex gap-3">
              <button
                onClick={() => run(() => actions.upvote(q.id))}
                disabled={!live}
                aria-pressed={q.votedByMe}
                aria-label={t("live.questions.upvote", { count: q.votes })}
                title={t("live.questions.upvote", { count: q.votes })}
                className={`flex h-fit min-w-10 flex-col items-center rounded-md border px-2 py-1 text-xs ${
                  q.votedByMe
                    ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-700/20"
                    : "border-slate-200 dark:border-slate-700"
                }`}
              >
                ▲<span className="font-semibold">{number(q.votes)}</span>
              </button>
              <div className="min-w-0 flex-1">
                <p className="break-words">{q.text}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {q.authorName} {q.status === "answered" && <Badge tone="green">{t("live.questions.answered")}</Badge>}
                </p>
                {q.answer && (
                  <p className="mt-2 rounded bg-slate-50 p-2 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {q.answer}
                  </p>
                )}
                {moderator && live && q.status === "open" && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {answering === q.id ? (
                      <form
                        className="flex w-full gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void run(async () => {
                            await actions.setQuestion(q.id, "answered", answer || undefined);
                            setAnswering(null);
                            setAnswer("");
                          });
                        }}
                      >
                        <Input
                          value={answer}
                          onChange={(e) => setAnswer(e.target.value)}
                          placeholder={t("live.questions.answerPlaceholder")}
                          aria-label={t("live.questions.answerLabel")}
                          className="min-w-0"
                        />
                        <Button type="submit">{t("common.save")}</Button>
                      </form>
                    ) : (
                      <>
                        <Button variant="ghost" onClick={() => setAnswering(q.id)}>
                          {t("live.questions.markAnswered")}
                        </Button>
                        <Button variant="ghost" onClick={() => run(() => actions.setQuestion(q.id, "dismissed"))}>
                          {t("live.questions.dismiss")}
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function PollsPanel({
  polls,
  live,
  moderator,
  actions,
}: {
  polls: Poll[];
  live: boolean;
  moderator: boolean;
  actions: Api;
}) {
  const { t, number } = useI18n();
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [correct, setCorrect] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const { error, run } = useAction();
  return (
    <div className="h-full space-y-3 overflow-y-auto p-3">
      {moderator && live && (
        <div className="rounded-lg border border-dashed border-slate-300 p-3 dark:border-slate-700">
          {creating ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await actions.createPoll({
                    question,
                    options,
                    ...(correct !== null ? { correctOptionIndex: correct } : {}),
                  });
                  setCreating(false);
                  setQuestion("");
                  setOptions(["", ""]);
                  setCorrect(null);
                });
              }}
            >
              <Input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={t("live.polls.questionPlaceholder")}
                aria-label={t("live.polls.question")}
                required
              />
              {options.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="correct"
                    checked={correct === i}
                    onChange={() => setCorrect(i)}
                    aria-label={t("live.polls.correct", { number: i + 1 })}
                    title={t("live.polls.correctTitle")}
                    className="accent-brand-600"
                  />
                  <Input
                    value={o}
                    onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))}
                    placeholder={t("live.polls.option", { number: i + 1 })}
                    aria-label={t("live.polls.option", { number: i + 1 })}
                    className="min-w-0"
                    required
                  />
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                {options.length < 6 && (
                  <Button type="button" variant="ghost" onClick={() => setOptions([...options, ""])}>
                    + {t("live.polls.addOption")}
                  </Button>
                )}
                <Button type="submit">{t("live.polls.launch")}</Button>
                <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
                  {t("common.cancel")}
                </Button>
              </div>
              <p className="text-xs text-slate-500">{t("live.polls.hint")}</p>
            </form>
          ) : (
            <Button variant="secondary" onClick={() => setCreating(true)} className="w-full">
              + {t("live.polls.new")}
            </Button>
          )}
        </div>
      )}
      <ErrorText error={error} />
      {polls.length === 0 && <p className="text-sm text-slate-500">{t("live.polls.empty")}</p>}
      {[...polls].reverse().map((p) => (
        <div key={p.id} className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800">
          <div className="mb-2 flex items-start justify-between gap-2">
            <p className="min-w-0 break-words font-medium">{p.question}</p>
            <Badge tone={p.status === "open" ? "amber" : "slate"}>
              {p.status === "open" ? t("live.polls.open") : t("live.polls.closed")}
            </Badge>
          </div>
          <ul className="space-y-1.5">
            {p.options.map((o) => {
              const pct = p.totalVotes ? Math.round((o.votes / p.totalVotes) * 100) : 0;
              const isCorrect = p.correctOptionId === o.id;
              return (
                <li key={o.id}>
                  <button
                    disabled={!live || p.status !== "open"}
                    onClick={() => run(() => actions.vote(p.id, o.id))}
                    aria-pressed={p.myVote === o.id}
                    className={`relative w-full overflow-hidden rounded-md border px-3 py-1.5 text-left ${
                      p.myVote === o.id ? "border-brand-500" : "border-slate-200 dark:border-slate-700"
                    } ${p.status === "open" && live ? "hover:border-brand-500" : ""}`}
                  >
                    <span
                      className={`absolute inset-y-0 left-0 ${isCorrect ? "bg-emerald-100 dark:bg-emerald-900/50" : "bg-slate-100 dark:bg-slate-800"}`}
                      style={{ width: `${pct}%` }}
                      aria-hidden
                    />
                    <span className="relative flex justify-between gap-2">
                      <span className="min-w-0 break-words">
                        {o.text} {isCorrect && <span aria-label={t("live.summary.correct")}>✓</span>}
                      </span>
                      <span className="tabular-nums text-slate-500">{number(pct / 100, { style: "percent" })}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
            <span>{t("live.polls.votes", { count: p.totalVotes })}</span>
            {moderator && live && p.status === "open" && (
              <Button variant="ghost" onClick={() => run(() => actions.closePoll(p.id))}>
                {t("live.polls.close")}
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
