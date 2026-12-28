"use client";

/** The fields of a question by its kind: options, number, spoken, role play. */

import { type QuestionType, type QuizQuestion } from "@academy/contracts";
import { Button, Field, Input, Textarea } from "../ui";
import { useI18n } from "@/lib/i18n";
import { newId } from "./topics";
import { OptionPicture } from "./question-media-editor";

/** The options of a choice, true/false, order, match or listening question. */
export function OptionFields({
  value,
  set,
  type,
  courseId,
}: {
  value: QuizQuestion;
  set: (patch: Partial<QuizQuestion>) => void;
  type: QuestionType;
  /** With the course, choice answers may get a picture (ADR 0594). */
  courseId?: string | undefined;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
        {type === "order"
          ? t("author.quiz.orderHint")
          : type === "match"
            ? t("author.quiz.matchHint")
            : t("author.quiz.options")}
      </span>
      {value.options.map((o, i) => (
        <div key={o.id} className="flex items-center gap-2">
          {(type === "choice" || type === "truefalse" || type === "listen") && (
            <input
              type={type === "truefalse" ? "radio" : "checkbox"}
              name={`correct-${value.id}`}
              aria-label={t("author.quiz.optionCorrect", { n: i + 1 })}
              checked={value.correctOptionIds.includes(o.id)}
              onChange={(e) =>
                set({
                  correctOptionIds:
                    type === "truefalse"
                      ? [o.id]
                      : e.target.checked
                        ? [...value.correctOptionIds, o.id]
                        : value.correctOptionIds.filter((id) => id !== o.id),
                })
              }
              className="accent-brand-600"
            />
          )}
          <Input
            value={o.text}
            placeholder={t("author.quiz.option", { n: i + 1 })}
            aria-label={t("author.quiz.option", { n: i + 1 })}
            onChange={(e) =>
              set({ options: value.options.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)) })
            }
          />
          {courseId && (type === "choice" || type === "truefalse" || type === "listen") && (
            <OptionPicture
              courseId={courseId}
              n={i + 1}
              picture={o.picture}
              onChange={(picture) =>
                set({
                  options: value.options.map((x) =>
                    x.id === o.id ? { id: x.id, text: x.text, ...(picture ? { picture } : {}) } : x,
                  ),
                })
              }
            />
          )}
          {type === "match" && (
            <Input
              value={o.match ?? ""}
              placeholder={t("author.quiz.matchPlaceholder")}
              aria-label={t("author.quiz.matchOf", { n: i + 1 })}
              onChange={(e) =>
                set({ options: value.options.map((x) => (x.id === o.id ? { ...x, match: e.target.value } : x)) })
              }
            />
          )}
          {type !== "truefalse" && value.options.length > 2 && (
            <Button
              type="button"
              variant="ghost"
              aria-label={t("author.quiz.removeOption", { n: i + 1 })}
              onClick={() =>
                set({
                  options: value.options.filter((x) => x.id !== o.id),
                  correctOptionIds: value.correctOptionIds.filter((id) => id !== o.id),
                })
              }
            >
              ✕
            </Button>
          )}
        </div>
      ))}
      {type !== "truefalse" && value.options.length < 8 && (
        <Button
          type="button"
          variant="ghost"
          onClick={() =>
            set({
              options: [...value.options, { id: newId(), text: "", ...(type === "match" ? { match: "" } : {}) }],
            })
          }
        >
          {t("author.quiz.addOption")}
        </Button>
      )}
    </div>
  );
}

/** The answer of a number question and how close it must be. */
export function NumberFields({ value, set }: { value: QuizQuestion; set: (patch: Partial<QuizQuestion>) => void }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={t("author.quiz.numberValue")}>
        <Input
          type="number"
          step="any"
          value={value.number?.value ?? 0}
          onChange={(e) => set({ number: { value: Number(e.target.value), tolerance: value.number?.tolerance ?? 0 } })}
        />
      </Field>
      <Field label={t("author.quiz.tolerance")} hint={t("author.quiz.toleranceHint")}>
        <Input
          type="number"
          step="any"
          min={0}
          value={value.number?.tolerance ?? 0}
          onChange={(e) =>
            set({
              number: { value: value.number?.value ?? 0, tolerance: Math.max(0, Number(e.target.value) || 0) },
            })
          }
        />
      </Field>
    </div>
  );
}

/** A spoken question's language and what is heard or said. */
export function SpokenFields({
  value,
  set,
  type,
}: {
  value: QuizQuestion;
  set: (patch: Partial<QuizQuestion>) => void;
  type: QuestionType;
}) {
  const { t } = useI18n();
  return (
    <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
      <Field label={t("author.quiz.spoken.language")} hint={t("author.quiz.spoken.languageHint")}>
        <Input
          value={value.language ?? ""}
          pattern="[a-z]{2}(-[A-Z]{2})?"
          onChange={(e) => set({ language: e.target.value.trim() || undefined })}
          placeholder="es"
        />
      </Field>
      {(type === "listen" || type === "dictation" || type === "repeat") && (
        <Field label={t(`author.quiz.spoken.say.${type}`)} hint={t("author.quiz.spoken.sayHint")}>
          <Textarea rows={2} value={value.say ?? ""} onChange={(e) => set({ say: e.target.value })} />
        </Field>
      )}
    </div>
  );
}

/** A role play's scenario, the AI's role and the goal. */
export function RoleplayFields({ value, set }: { value: QuizQuestion; set: (patch: Partial<QuizQuestion>) => void }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(["scenario", "aiRole", "goal"] as const).map((k) => (
        <Field key={k} label={t(`author.quiz.spoken.roleplay.${k}`)}>
          <Input
            value={value.roleplay?.[k] ?? ""}
            onChange={(e) =>
              set({
                roleplay: {
                  scenario: "",
                  aiRole: "",
                  goal: "",
                  phrases: [],
                  ...value.roleplay,
                  [k]: e.target.value,
                },
              })
            }
          />
        </Field>
      ))}
      <Field label={t("author.quiz.spoken.roleplay.phrases")} hint={t("author.quiz.spoken.roleplay.phrasesHint")}>
        <Input
          value={(value.roleplay?.phrases ?? []).join("; ")}
          onChange={(e) =>
            set({
              roleplay: {
                scenario: "",
                aiRole: "",
                goal: "",
                ...value.roleplay,
                phrases: e.target.value
                  .split(";")
                  .map((x) => x.trim())
                  .filter(Boolean)
                  .slice(0, 12),
              },
            })
          }
        />
      </Field>
    </div>
  );
}
