"use client";
// One quiz question of any kind, as learners answer it, in the course design (ADR 0050, 0594).

import { isPracticeQuestion, type PublicQuestion } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { LessonAudio, RepeatPractice, RolePlay, SpeakPractice } from "./language-practice";
import { ReadAloudButton } from "./read-aloud";
import { ChoiceAnswers, type Feedback } from "./quiz/answers";
import { AnswerInput, AnswerSelect, OrderCards } from "./quiz/fields";
import { InlineText, plainText } from "./quiz/inline-text";
import { QuestionMediaView } from "./quiz/question-media";

export type { Feedback };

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
          <AnswerInput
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
        <AnswerInput
          inputMode={type === "number" ? "decimal" : undefined}
          value={selected[0] ?? ""}
          disabled={locked}
          aria-label={plainText(question.prompt)}
          onChange={(e) => onChange([e.target.value])}
        />
      );
    }
    if (type === "order")
      return (
        <OrderCards
          question={question}
          order={selected.length ? selected : initialAnswer(question)}
          onChange={onChange}
          locked={locked}
        />
      );
    if (type === "match") {
      const pairs = new Map(selected.map((s) => [s.slice(0, s.indexOf("=")), s.slice(s.indexOf("=") + 1)]));
      const set = (id: string, right: string) => {
        pairs.set(id, right);
        onChange(question.options.map((o) => `${o.id}=${pairs.get(o.id) ?? ""}`));
      };
      return (
        <div className="space-y-2">
          {question.options.map((o) => (
            <label key={o.id} className="grid gap-2 text-sm text-course-text sm:grid-cols-2 sm:items-center">
              <span className="break-words">
                <InlineText text={o.text} />
              </span>
              <AnswerSelect
                chosen={!!pairs.get(o.id)}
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
              </AnswerSelect>
            </label>
          ))}
        </div>
      );
    }
    return <ChoiceAnswers question={question} selected={selected} onChange={onChange} feedback={feedback} />;
  })();

  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 font-medium text-course-heading">
        {index !== undefined && <span className="text-course-faint">{index + 1}. </span>}
        <InlineText text={question.prompt} />
        {question.multiple && (
          <span className="ml-2 text-xs font-normal text-course-muted">{t("learn.question.multiple")}</span>
        )}
        {type === "order" && (
          <span className="ml-2 text-xs font-normal text-course-muted">{t("learn.question.orderHint")}</span>
        )}
        {readAloud && (
          <ReadAloudButton
            text={[question.prompt, ...question.options.map((o) => o.text)].map(plainText).join("\n")}
            className="ml-1"
          />
        )}
      </legend>
      {question.media && <QuestionMediaView media={question.media} />}
      {type === "listen" && learningObjectId && (
        <LessonAudio learningObjectId={learningObjectId} questionId={question.id} />
      )}
      {body}
      {/* Practice (ADR 0204) has its own feedback: no right or wrong. */}
      {feedback && !isPracticeQuestion(question) && (
        <p className={`text-sm ${feedback.correct ? "text-emerald-700" : "text-course-danger-text"}`} role="status">
          {feedback.correct ? t("learn.question.correct") : t("learn.question.wrong")} {feedback.explanation}
          {readAloud && feedback.explanation && <ReadAloudButton text={feedback.explanation} className="ml-1" />}
        </p>
      )}
    </fieldset>
  );
}
