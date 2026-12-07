"use client";

import { isPracticeQuestion, type PublicQuestion } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { LessonAudio, RepeatPractice, RolePlay, SpeakPractice } from "./language-practice";
import { ReadAloudButton } from "./read-aloud";

export interface Feedback {
  correct: boolean;
  correctOptionIds: string[];
  explanation: string;
}

/** The answer a question starts with: order questions start in the order shown. */
export const initialAnswer = (q: PublicQuestion): string[] => (q.type === "order" ? q.options.map((o) => o.id) : []);

/** Whether a question has an answer to hand in. */
export const answered = (q: PublicQuestion, a: string[] | undefined): boolean => {
  if (q.type === "order") return (a ?? initialAnswer(q)).length === q.options.length;
  if (q.type === "match")
    return (a ?? []).length === q.options.length && (a ?? []).every((x) => x.slice(x.indexOf("=") + 1) !== "");
  if (q.type === "number" || q.type === "text" || q.type === "dictation") return !!a?.[0]?.trim();
  // Practice (ADR 0204) has nothing to hand in.
  if (q.type === "repeat" || q.type === "speak" || q.type === "roleplay") return true;
  return (a?.length ?? 0) > 0;
};

const field =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900";

/** One question of any kind (ADR 0050); after grading it shows whether the answer was right. */
export function QuestionFields({
  question,
  selected,
  onChange,
  feedback,
  index,
  readAloud,
  learningObjectId,
  courseId,
}: {
  question: PublicQuestion;
  selected: string[];
  onChange: (ids: string[]) => void;
  feedback?: Feedback;
  index?: number;
  /** A speaker for the question and the explanation (questions the AI wrote, ADR 0197). */
  readAloud?: boolean;
  /** Spoken questions (ADR 0204) fetch their audio and feedback through their lesson. */
  learningObjectId?: string;
  courseId?: string;
}) {
  const { t } = useI18n();
  const locked = feedback !== undefined;
  const type = question.type ?? "choice";

  const body = (() => {
    // Spoken questions of language courses (ADR 0204).
    if (type === "repeat")
      return learningObjectId ? <RepeatPractice learningObjectId={learningObjectId} question={question} /> : null;
    if (type === "speak")
      return learningObjectId ? <SpeakPractice learningObjectId={learningObjectId} question={question} /> : null;
    if (type === "roleplay") return <RolePlay question={question} courseId={courseId} />;
    if (type === "dictation") {
      return (
        <div className="space-y-2">
          {learningObjectId && <LessonAudio learningObjectId={learningObjectId} questionId={question.id} />}
          <input
            className={field}
            lang={question.language}
            value={selected[0] ?? ""}
            disabled={locked}
            onChange={(e) => onChange([e.target.value])}
            aria-label={t("learn.language.typeWhatYouHear")}
          />
        </div>
      );
    }
    if (type === "number" || type === "text") {
      return (
        <input
          className={field}
          inputMode={type === "number" ? "decimal" : undefined}
          value={selected[0] ?? ""}
          disabled={locked}
          aria-label={question.prompt}
          onChange={(e) => onChange([e.target.value])}
        />
      );
    }
    if (type === "order") {
      const order = selected.length ? selected : initialAnswer(question);
      const move = (i: number, d: number) => {
        const next = [...order];
        [next[i], next[i + d]] = [next[i + d]!, next[i]!];
        onChange(next);
      };
      return (
        <ol className="space-y-2">
          {order.map((id, i) => (
            <li
              key={id}
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700"
            >
              <span className="min-w-0 flex-1 break-words">{question.options.find((o) => o.id === id)?.text}</span>
              <button
                type="button"
                disabled={locked || i === 0}
                onClick={() => move(i, -1)}
                aria-label={t("learn.question.up")}
                className="px-2 disabled:opacity-30"
              >
                ↑
              </button>
              <button
                type="button"
                disabled={locked || i === order.length - 1}
                onClick={() => move(i, 1)}
                aria-label={t("learn.question.down")}
                className="px-2 disabled:opacity-30"
              >
                ↓
              </button>
            </li>
          ))}
        </ol>
      );
    }
    if (type === "match") {
      const pairs = new Map(selected.map((s) => [s.slice(0, s.indexOf("=")), s.slice(s.indexOf("=") + 1)]));
      const set = (id: string, right: string) => {
        pairs.set(id, right);
        onChange(question.options.map((o) => `${o.id}=${pairs.get(o.id) ?? ""}`));
      };
      return (
        <div className="space-y-2">
          {question.options.map((o) => (
            <label key={o.id} className="grid gap-2 text-sm sm:grid-cols-2 sm:items-center">
              <span className="break-words">{o.text}</span>
              <select
                className={field}
                value={pairs.get(o.id) ?? ""}
                disabled={locked}
                onChange={(e) => set(o.id, e.target.value)}
              >
                <option value="">{t("learn.question.choose")}</option>
                {(question.matches ?? []).map((m, i) => (
                  <option key={`${m}-${i}`} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      );
    }
    return question.options.map((o) => {
      const checked = selected.includes(o.id);
      const isCorrect = feedback?.correctOptionIds.includes(o.id);
      const tone = !feedback
        ? checked
          ? "border-brand-500 bg-brand-50 dark:bg-brand-700/20"
          : "border-slate-200 hover:border-slate-300 dark:border-slate-700"
        : isCorrect
          ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950"
          : checked
            ? "border-red-400 bg-red-50 dark:bg-red-950"
            : "border-slate-200 opacity-70 dark:border-slate-700";
      return (
        <label
          key={o.id}
          className={`flex cursor-pointer items-center gap-3 break-words rounded-lg border px-3 py-2 text-sm ${tone}`}
        >
          <input
            type={question.multiple ? "checkbox" : "radio"}
            name={question.id}
            checked={checked}
            disabled={locked}
            onChange={(e) =>
              onChange(
                question.multiple
                  ? e.target.checked
                    ? [...selected, o.id]
                    : selected.filter((id) => id !== o.id)
                  : [o.id],
              )
            }
            className="accent-brand-600"
          />
          {o.text}
        </label>
      );
    });
  })();

  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 font-medium">
        {index !== undefined && <span className="text-slate-400">{index + 1}. </span>}
        {question.prompt}
        {question.multiple && (
          <span className="ml-2 text-xs font-normal text-slate-500">{t("learn.question.multiple")}</span>
        )}
        {type === "order" && (
          <span className="ml-2 text-xs font-normal text-slate-500">{t("learn.question.orderHint")}</span>
        )}
        {readAloud && (
          <ReadAloudButton
            text={[question.prompt, ...question.options.map((o) => o.text)].join("\n")}
            className="ml-1"
          />
        )}
      </legend>
      {type === "listen" && learningObjectId && (
        <LessonAudio learningObjectId={learningObjectId} questionId={question.id} />
      )}
      {body}
      {/* Practice (ADR 0204) has its own feedback: no right or wrong. */}
      {feedback && !isPracticeQuestion(question) && (
        <p
          className={`text-sm ${feedback.correct ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}
          role="status"
        >
          {feedback.correct ? t("learn.question.correct") : t("learn.question.wrong")} {feedback.explanation}
          {readAloud && feedback.explanation && <ReadAloudButton text={feedback.explanation} className="ml-1" />}
        </p>
      )}
    </fieldset>
  );
}
