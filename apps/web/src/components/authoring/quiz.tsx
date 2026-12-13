"use client";

/** Quiz questions: when one is complete, changing its kind, editing it, the quiz rules and the builder. */

import { useEffect, useState } from "react";
import {
  questionTypes,
  spokenQuestionTypes,
  type QuestionBankSummary,
  type QuestionType,
  type QuizQuestion,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { Button, Field, Input, Select } from "../ui";
import { useI18n } from "@/lib/i18n";
import { newId } from "./topics";
import { OptionFields, NumberFields, SpokenFields, RoleplayFields } from "./quiz-fields";
import { QuestionMediaEditor } from "./question-media-editor";

export const emptyQuestion = (): QuizQuestion => ({
  id: newId(),
  prompt: "",
  options: [
    { id: newId(), text: "" },
    { id: newId(), text: "" },
  ],
  correctOptionIds: [],
  explanation: "",
});

/** Whether a spoken question (ADR 0204) is complete: a language, and what is heard or said. */
export const spokenComplete = (q: QuizQuestion) => {
  switch (q.type) {
    case "dictation":
    case "repeat":
      return !!q.language && !!q.say?.trim();
    case "speak":
      return !!q.language;
    case "roleplay":
      return !!q.language && !!q.roleplay?.scenario.trim() && !!q.roleplay.aiRole.trim() && !!q.roleplay.goal.trim();
    default:
      return (
        !!q.language && !!q.say?.trim() && q.options.every((o) => o.text.trim() !== "") && q.correctOptionIds.length > 0
      );
  }
};

/** What a question shows is there: code written, a diagram chosen (ADR 0594). */
const mediaComplete = ({ media }: QuizQuestion) =>
  media?.kind === "code" ? media.code.trim() !== "" : media?.kind === "diagram" ? media.diagramId !== "" : true;

/** Whether a question has all it needs to be saved: its words, what it shows, and its kind's answers. */
export const questionComplete = (q: QuizQuestion) => {
  if (q.prompt.trim() === "" || !mediaComplete(q)) return false;
  switch (q.type ?? "choice") {
    case "number":
      return !!q.number && Number.isFinite(q.number.value);
    case "text":
      return (q.accepted ?? []).some((a) => a.trim() !== "");
    case "match":
      return q.options.length >= 2 && q.options.every((o) => o.text.trim() !== "" && (o.match ?? "").trim() !== "");
    case "order":
      return q.options.length >= 2 && q.options.every((o) => o.text.trim() !== "");
    // Spoken questions (ADR 0204): a language, and what is heard or said.
    case "dictation":
    case "repeat":
    case "speak":
    case "roleplay":
    case "listen":
      return spokenComplete(q);
    default:
      return q.options.every((o) => o.text.trim() !== "") && q.correctOptionIds.length > 0;
  }
};

/** A question changed to another kind keeps its prompt and options where they still make sense. */
export function retype(q: QuizQuestion, type: QuestionType, labels: { yes: string; no: string }): QuizQuestion {
  const base = { id: q.id, prompt: q.prompt, explanation: q.explanation, type, ...(q.media ? { media: q.media } : {}) };
  const options =
    q.options.length >= 2
      ? q.options.map(({ id, text, picture }) => ({ id, text, ...(picture ? { picture } : {}) }))
      : [
          { id: newId(), text: "" },
          { id: newId(), text: "" },
        ];
  switch (type) {
    case "truefalse":
      return {
        ...base,
        options: [
          { id: newId(), text: labels.yes },
          { id: newId(), text: labels.no },
        ],
        correctOptionIds: [],
      };
    case "order":
      return { ...base, options, correctOptionIds: options.map((o) => o.id) };
    case "match":
      return { ...base, options: options.map((o) => ({ ...o, match: "" })), correctOptionIds: [] };
    case "number":
      return { ...base, options: [], correctOptionIds: [], number: { value: 0, tolerance: 0 } };
    case "text":
      return { ...base, options: [], correctOptionIds: [], accepted: [""] };
    case "listen":
      return { ...base, options, correctOptionIds: [], language: q.language ?? "en", say: q.say ?? "" };
    case "dictation":
    case "repeat":
      return { ...base, options: [], correctOptionIds: [], language: q.language ?? "en", say: q.say ?? "" };
    case "speak":
      return { ...base, options: [], correctOptionIds: [], language: q.language ?? "en" };
    case "roleplay":
      return {
        ...base,
        options: [],
        correctOptionIds: [],
        language: q.language ?? "en",
        roleplay: q.roleplay ?? { scenario: "", aiRole: "", goal: "", phrases: [] },
      };
    default:
      return { ...base, type: undefined, options, correctOptionIds: [] };
  }
}

/** Editor for one question of any kind (ADR 0050). */
export function QuestionEditor({
  value,
  onChange,
  onRemove,
  courseId,
}: {
  value: QuizQuestion;
  onChange: (q: QuizQuestion) => void;
  onRemove?: () => void;
  /** The course the quiz is in: pictures may be uploaded into it (ADR 0594). */
  courseId?: string | undefined;
}) {
  const { t } = useI18n();
  const type = value.type ?? "choice";
  const set = (patch: Partial<QuizQuestion>) => {
    const next = { ...value, ...patch };
    // The order entered is the right order.
    if ((next.type ?? "choice") === "order") next.correctOptionIds = next.options.map((o) => o.id);
    onChange(next);
  };
  const withOptions =
    type === "choice" || type === "truefalse" || type === "order" || type === "match" || type === "listen";
  const spoken = spokenQuestionTypes.includes(type);
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
        <Field label={t("author.quiz.question")} hint={t("courseDesign.quizEditor.promptHint")}>
          <Input
            value={value.prompt}
            onChange={(e) => set({ prompt: e.target.value })}
            placeholder={t("author.quiz.questionPlaceholder")}
          />
        </Field>
        <Field label={t("author.quiz.type")}>
          <Select
            value={type}
            onChange={(e) =>
              onChange(
                retype(value, e.target.value as QuestionType, {
                  yes: t("author.quiz.true"),
                  no: t("author.quiz.false"),
                }),
              )
            }
          >
            {questionTypes.map((k) => (
              <option key={k} value={k}>
                {t(`author.quiz.types.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <QuestionMediaEditor value={value} set={set} courseId={courseId} />
      {withOptions && <OptionFields value={value} set={set} type={type} courseId={courseId} />}
      {type === "number" && <NumberFields value={value} set={set} />}
      {type === "text" && (
        <Field label={t("author.quiz.accepted")} hint={t("author.quiz.acceptedHint")}>
          <Input
            value={(value.accepted ?? []).join("; ")}
            onChange={(e) => set({ accepted: e.target.value.split(";").map((x) => x.trim()) })}
          />
        </Field>
      )}
      {spoken && <SpokenFields value={value} set={set} type={type} />}
      {type === "roleplay" && <RoleplayFields value={value} set={set} />}
      {(type === "repeat" || type === "speak" || type === "roleplay") && (
        <p className="text-xs text-slate-500">{t("author.quiz.spoken.practice")}</p>
      )}
      <Field label={t("author.quiz.explanation")} hint={t("author.quiz.explanationHint")}>
        <Input value={value.explanation} onChange={(e) => set({ explanation: e.target.value })} />
      </Field>
      {onRemove && (
        <Button type="button" variant="ghost" onClick={onRemove}>
          {t("author.quiz.removeQuestion")}
        </Button>
      )}
    </div>
  );
}

/** A quiz's rules: new order, time, attempts, pause and questions drawn from banks (ADR 0050). */
export interface QuizRules {
  shuffle: boolean;
  timeLimitSeconds: number | null;
  maxAttempts: number | null;
  cooldownMinutes: number | null;
  draw: { bankIds: string[]; count: number } | null;
}

export function QuizRulesEditor({
  value,
  onChange,
  token,
}: {
  value: QuizRules;
  onChange: (v: QuizRules) => void;
  token: string;
}) {
  const { t } = useI18n();
  const [banks, setBanks] = useState<QuestionBankSummary[]>([]);
  useEffect(() => {
    api.questionBanks.list(token).then(
      (r) => setBanks(r.banks),
      () => setBanks([]),
    );
  }, [token]);
  const num = (v: string) => (v.trim() === "" ? null : Math.max(1, Math.round(Number(v))) || null);
  const set = (patch: Partial<QuizRules>) => onChange({ ...value, ...patch });
  return (
    <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <legend className="px-1 text-sm font-medium">{t("author.quiz.rules")}</legend>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={value.shuffle} onChange={(e) => set({ shuffle: e.target.checked })} />
        {t("author.quiz.shuffle")}
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("author.quiz.timeLimit")} hint={t("author.quiz.emptyNoLimit")}>
          <Input
            type="number"
            min={1}
            value={value.timeLimitSeconds ? Math.round(value.timeLimitSeconds / 60) : ""}
            onChange={(e) => set({ timeLimitSeconds: num(e.target.value) ? num(e.target.value)! * 60 : null })}
          />
        </Field>
        <Field label={t("author.quiz.maxAttempts")} hint={t("author.quiz.emptyNoLimit")}>
          <Input
            type="number"
            min={1}
            value={value.maxAttempts ?? ""}
            onChange={(e) => set({ maxAttempts: num(e.target.value) })}
          />
        </Field>
        <Field label={t("author.quiz.cooldown")} hint={t("author.quiz.emptyNoLimit")}>
          <Input
            type="number"
            min={1}
            value={value.cooldownMinutes ?? ""}
            onChange={(e) => set({ cooldownMinutes: num(e.target.value) })}
          />
        </Field>
      </div>
      {banks.length > 0 && (
        <div className="space-y-2 text-sm">
          <span className="font-medium">{t("author.quiz.drawFrom")}</span>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {banks.map((b) => (
              <label key={b.id} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={value.draw?.bankIds.includes(b.id) ?? false}
                  onChange={(e) => {
                    const ids = e.target.checked
                      ? [...(value.draw?.bankIds ?? []), b.id]
                      : (value.draw?.bankIds ?? []).filter((x) => x !== b.id);
                    set({ draw: ids.length ? { bankIds: ids, count: value.draw?.count ?? 5 } : null });
                  }}
                />
                {t("author.quiz.bankEntry", { title: b.title, n: b.questionCount })}
              </label>
            ))}
          </div>
          {value.draw && (
            <Field label={t("author.quiz.drawCount")}>
              <Input
                type="number"
                min={1}
                max={50}
                value={value.draw.count}
                onChange={(e) => set({ draw: { ...value.draw!, count: num(e.target.value) ?? 1 } })}
                className="w-24"
              />
            </Field>
          )}
        </div>
      )}
    </fieldset>
  );
}

/** The questions of a quiz or a question bank, each in its editor, with a button to add one. */
export function QuizBuilder({
  questions,
  onChange,
  courseId,
}: {
  questions: QuizQuestion[];
  onChange: (qs: QuizQuestion[]) => void;
  /** The course the quiz is in: its questions and answers may get pictures (ADR 0594). */
  courseId?: string | undefined;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      {questions.map((q, i) => (
        <QuestionEditor
          key={q.id}
          courseId={courseId}
          value={q}
          onChange={(nq) => onChange(questions.map((x, j) => (j === i ? nq : x)))}
          onRemove={questions.length > 1 ? () => onChange(questions.filter((_, j) => j !== i)) : undefined}
        />
      ))}
      <Button type="button" variant="secondary" onClick={() => onChange([...questions, emptyQuestion()])}>
        {t("author.quiz.addQuestion")}
      </Button>
    </div>
  );
}
