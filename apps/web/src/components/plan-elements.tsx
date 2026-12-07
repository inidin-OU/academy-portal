"use client";

import { useState } from "react";
import Link from "next/link";
import type {
  CourseMatch,
  LearningWish,
  Placement,
  PlacementResult,
  PlanElement,
  PlanIcon,
  PlanOption,
} from "@academy/contracts";
import { api, ApiRequestError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/features";
import { useErrorText } from "@/lib/use-error-text";
import { useI18n } from "@/lib/i18n";
import { ReadAloudButton } from "./read-aloud";
import { Button, buttonClass, ErrorText } from "./ui";

/** Line icons of the planning choices, drawn like the canvas's (24×24 strokes in currentColor). */
const PATHS: Record<PlanIcon, string> = {
  web: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18ZM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9M12 3c-2.5 2.5-3.8 5.5-3.8 9s1.3 6.5 3.8 9",
  layout: "M4 4h16v16H4ZM4 9h16M10 9v11",
  server: "M4 4h16v6H4ZM4 14h16v6H4ZM8 7h.01M8 17h.01",
  layers: "m12 3 9 5-9 5-9-5ZM3 13l9 5 9-5",
  blocks: "M4 4h7v7H4ZM13 4h7v7h-7ZM4 13h7v7H4ZM13 13h7v7h-7Z",
  database:
    "M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3ZM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  palette:
    "M12 3a9 9 0 1 0 0 18c.9 0 1.5-.6 1.5-1.4 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.8.7-1.4 1.5-1.4H16a5 5 0 0 0 5-5c0-4.4-4-8-9-8ZM7.5 11.5h.01M9.5 7.5h.01M14.5 7.5h.01",
  phone: "M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM11 18h2",
  chart: "M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3",
  robot: "M6 8h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 8V4M9 13h.01M15 13h.01M10 16h4",
  cloud: "M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 11a3.5 3.5 0 0 0 1 7Z",
  shield: "M12 3 5 6v6c0 4 3 7.5 7 9 4-1.5 7-5 7-9V6ZM9 12l2 2 4-4",
  code: "m8 8-5 4 5 4M16 8l5 4-5 4M14 5l-4 14",
  book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2ZM4 19V5M8 7h7",
  briefcase: "M4 8h16v11H4ZM9 8V5h6v3M4 13h16",
  rocket: "M5 19c1-3 2-4 4-5M14 4c3 0 6 3 6 6l-7 7-6-6ZM15.5 9.5h.01M7 13l-3 1 2 2M11 17l-1 3-2-2",
  puzzle: "M10 4h4v3a2 2 0 1 0 4 0V4h2v6h-3a2 2 0 1 0 0 4h3v6h-6v-3a2 2 0 1 0-4 0v3H4v-6h3a2 2 0 1 0 0-4H4V4Z",
  cap: "m12 5 10 5-10 5L2 10ZM6 12v5c3 2 9 2 12 0v-5M22 10v5",
  clock: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18ZM12 7v5l3 2",
  people: "M9 11a3 3 0 1 0 0-6a3 3 0 1 0 0 6ZM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17 11a3 3 0 1 0 0-6M21 20c0-3-2-5.5-4.5-6",
  question: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18ZM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01",
  star: "m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z",
  video: "M4 6h11v12H4ZM15 10l5-3v10l-5-3",
  headphones: "M4 15v-3a8 8 0 0 1 16 0v3M4 15h3v5H4ZM17 15h3v5h-3Z",
};

export function PlanIconView({ name, className = "size-6" }: { name: PlanIcon; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

const card =
  "flex w-full items-start gap-3 rounded-xl border p-3 text-left text-sm transition hover:border-brand-500 disabled:opacity-60 dark:border-slate-700";

function OptionCard({
  option,
  selected,
  onClick,
  disabled,
}: {
  option: PlanOption;
  selected: boolean;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={`${card} ${selected ? "border-brand-500 bg-brand-50 dark:bg-brand-700/20" : "border-slate-200 bg-white dark:bg-slate-900"}`}
    >
      {option.icon && (
        <span className="mt-0.5 shrink-0 text-brand-600 dark:text-brand-100">
          <PlanIconView name={option.icon} />
        </span>
      )}
      <span className="min-w-0">
        <span className="block font-medium">{option.label}</span>
        {option.hint && <span className="block text-xs text-slate-500">{option.hint}</span>}
      </span>
    </button>
  );
}

/** Answers to send: the words for the conversation and what was clicked, exactly. */
export type PlanAnswer = { text: string; answer: { choices?: string[]; scale?: number; confirm?: boolean } };

/**
 * What a planning answer offers to click (ADR 0142): choices, several choices, a scale, or the
 * summary of the wish to confirm. Only the latest answer's element is active.
 */
export function PlanElementView({
  element,
  wish,
  wishId,
  active,
  onAnswer,
  onWishChanged,
}: {
  element: PlanElement;
  wish: LearningWish | null;
  wishId: string | null;
  active: boolean;
  onAnswer: (a: PlanAnswer) => void;
  /** The wish changed outside the conversation (a placement set its level). */
  onWishChanged: () => void;
}) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<string[]>([]);
  if (element.type === "summary")
    return (
      <WishSummary
        wish={wish}
        wishId={wishId}
        question={element.question}
        active={active}
        onAnswer={onAnswer}
        onWishChanged={onWishChanged}
      />
    );
  if (element.type === "courses") return <CourseCards courses={element.courses} wishId={wishId} />;
  return (
    <fieldset className="mt-3 space-y-2" disabled={!active} data-testid={`plan-${element.type}`}>
      <legend className="mb-2 text-sm font-medium">{element.question}</legend>
      {element.type === "scale" ? (
        <div className="space-y-1">
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onAnswer({ text: String(n), answer: { scale: n } })}
                className="size-10 rounded-full border border-slate-300 text-sm font-medium hover:border-brand-500 disabled:opacity-60 dark:border-slate-700"
                aria-label={`${n} / 5`}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="flex justify-between text-xs text-slate-500" style={{ maxWidth: "15.5rem" }}>
            <span>{element.low}</span>
            <span>{element.high}</span>
          </div>
        </div>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {element.options.map((o) => (
              <OptionCard
                key={o.id}
                option={o}
                disabled={!active}
                selected={picked.includes(o.id)}
                onClick={() =>
                  element.type === "choice"
                    ? onAnswer({ text: o.label, answer: { choices: [o.label] } })
                    : setPicked((p) => (p.includes(o.id) ? p.filter((x) => x !== o.id) : [...p, o.id]))
                }
              />
            ))}
          </div>
          {element.type === "multi" && active && (
            <Button
              type="button"
              disabled={!picked.length}
              onClick={() => {
                const labels = element.options.filter((o) => picked.includes(o.id)).map((o) => o.label);
                onAnswer({ text: labels.join(", "), answer: { choices: labels } });
              }}
            >
              {t("mentor.plan.continue")}
            </Button>
          )}
        </>
      )}
    </fieldset>
  );
}

/** The courses found for a wish (ADR 0144): why each fits, what it leaves out, open it or put it on the path. */
function CourseCards({ courses, wishId }: { courses: CourseMatch[]; wishId: string | null }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const [onPath, setOnPath] = useState<Set<string>>(
    () => new Set(courses.filter((c) => c.onPath).map((c) => c.courseId)),
  );
  const [error, setError] = useState<string | null>(null);
  const add = async (c: CourseMatch) => {
    if (!session) return;
    setError(null);
    try {
      await api.addPathStep(session.token, { courseId: c.courseId, ...(wishId ? { wishId } : {}), reason: c.reason });
      setOnPath((s) => new Set(s).add(c.courseId));
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <div className="mt-3 space-y-2" data-testid="plan-courses">
      {courses.map((c) => (
        <div
          key={c.courseId}
          className="rounded-xl border border-slate-200 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-medium">{c.title}</p>
            <span
              className={`rounded-full px-2 py-0.5 text-xs ${c.fit === "good" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300" : "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"}`}
            >
              {t(`mentor.courses.fit.${c.fit}`)}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            {t(`mentor.courses.source.${c.source}`, { organisation: c.organisation ?? "" })}
            {c.priceCents !== null && c.currency
              ? ` · ${(c.priceCents / 100).toLocaleString(undefined, { style: "currency", currency: c.currency })}`
              : ""}
          </p>
          <p className="mt-1 text-slate-700 dark:text-slate-300">{c.reason}</p>
          {c.gap && <p className="mt-1 text-xs text-slate-500">{t("mentor.courses.gap", { gap: c.gap })}</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <Link href={c.href} className={buttonClass("secondary")}>
              {t("mentor.courses.open")}
            </Link>
            {c.source !== "catalog" &&
              (onPath.has(c.courseId) ? (
                <span className="self-center text-xs text-emerald-700 dark:text-emerald-400">
                  {t("mentor.courses.onPath")}
                </span>
              ) : (
                <Button type="button" onClick={() => void add(c)}>
                  {t("mentor.courses.addToPath")}
                </Button>
              ))}
          </div>
        </div>
      ))}
      <ErrorText error={error} />
    </div>
  );
}

/** A few questions from checked sources that set the wish's level (ADR 0144); only on the person's own start, which says what it is for (ADR 0301). */
function PlacementCheck({ wishId, onDone }: { wishId: string; onDone: () => void }) {
  const { t } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<PlacementResult | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "none">("idle");
  const [error, setError] = useState<string | null>(null);
  // The organisation may have switched placement off (ADR 0291): then there is nothing to offer.
  const features = useFeatures();
  const start = async () => {
    if (!session) return;
    setState("loading");
    setError(null);
    try {
      setPlacement((await api.startPlacement(session.token, wishId)).placement);
      setState("idle");
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === "no_material") setState("none");
      else {
        setError(errorText(err));
        setState("idle");
      }
    }
  };
  const submit = async () => {
    if (!session || !placement) return;
    try {
      setResult(await api.answerPlacement(session.token, placement.id, answers));
      onDone();
    } catch (err) {
      setError(errorText(err));
    }
  };
  if (state === "none") return <p className="mt-2 text-xs text-slate-500">{t("mentor.placement.none")}</p>;
  if (!placement && features?.placement === false) return null;
  if (!placement)
    return (
      <div className="mt-2 space-y-1">
        <p className="text-xs text-slate-500" data-testid="plan-placement-use">
          {t("mentor.placement.use")}
        </p>
        <Button
          type="button"
          variant="secondary"
          disabled={state === "loading"}
          onClick={() => void start()}
          data-testid="plan-placement"
        >
          {state === "loading" ? t("common.loading") : t("mentor.placement.start")}
        </Button>
        <ErrorText error={error} />
      </div>
    );
  return (
    <div className="mt-3 space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      {placement.questions.map((q, i) => {
        const r = result?.results.find((x) => x.questionId === q.id);
        return (
          <fieldset key={q.id} className="space-y-1">
            <legend className="font-medium">
              {i + 1}. {q.prompt} <ReadAloudButton text={[q.prompt, ...q.options.map((o) => o.text)].join("\n")} />
            </legend>
            {q.options.map((o) => (
              <label
                key={o.id}
                className={`flex items-center gap-2 ${r && o.id === r.correctOptionId ? "text-emerald-700 dark:text-emerald-400" : ""}`}
              >
                <input
                  type="radio"
                  name={q.id}
                  disabled={!!result}
                  checked={answers[q.id] === o.id}
                  onChange={() => setAnswers((a) => ({ ...a, [q.id]: o.id }))}
                />
                {o.text}
              </label>
            ))}
            {r && (
              <p className="text-xs text-slate-500">
                {r.explanation} <ReadAloudButton text={r.explanation} />
              </p>
            )}
          </fieldset>
        );
      })}
      {result ? (
        <p className="font-medium" role="status">
          {t("mentor.placement.result", {
            right: result.results.filter((r) => r.correct).length,
            total: result.results.length,
            level: t(`mentor.plan.levels.${result.level}`),
          })}
        </p>
      ) : (
        <Button
          type="button"
          disabled={Object.keys(answers).length < placement.questions.length}
          onClick={() => void submit()}
        >
          {t("mentor.placement.submit")}
        </Button>
      )}
      <ErrorText error={error} />
    </div>
  );
}

function WishSummary({
  wish,
  wishId,
  question,
  active,
  onAnswer,
  onWishChanged,
}: {
  wish: LearningWish | null;
  wishId: string | null;
  question: string;
  active: boolean;
  onAnswer: (a: PlanAnswer) => void;
  onWishChanged: () => void;
}) {
  const { t, day } = useI18n();
  if (!wish) return null;
  const rows: [string, string | null][] = [
    [t("mentor.plan.fields.topic"), wish.topic],
    [t("mentor.plan.fields.goal"), wish.goal],
    [t("mentor.plan.fields.purpose"), wish.purpose && t(`mentor.plan.purposes.${wish.purpose}`)],
    [t("mentor.plan.fields.area"), wish.area],
    [t("mentor.plan.fields.technologies"), wish.technologies.join(", ") || null],
    [t("mentor.plan.fields.level"), wish.level && t(`mentor.plan.levels.${wish.level}`)],
    [t("mentor.plan.fields.prior"), wish.prior],
    [
      t("mentor.plan.fields.time"),
      wish.hoursPerWeek !== null ? t("mentor.plan.hoursPerWeek", { hours: wish.hoursPerWeek }) : null,
    ],
    [t("mentor.plan.fields.deadline"), wish.deadline && day(wish.deadline)],
    [t("mentor.plan.fields.formats"), wish.formats.map((f) => t(`mentor.plan.formats.${f}`)).join(", ") || null],
  ];
  return (
    <div
      className="mt-3 rounded-xl border border-brand-100 bg-brand-50/50 p-4 text-sm dark:border-brand-700 dark:bg-brand-700/10"
      data-testid="plan-summary"
    >
      <p className="mb-2 font-medium">{question || t("mentor.plan.summaryTitle")}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-slate-500">{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
      </dl>
      {active && (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => onAnswer({ text: t("mentor.plan.confirmText"), answer: { confirm: true } })}
              data-testid="plan-confirm"
            >
              {t("mentor.plan.confirm")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onAnswer({ text: t("mentor.plan.changeText"), answer: {} })}
            >
              {t("mentor.plan.change")}
            </Button>
          </div>
          {wishId && <PlacementCheck wishId={wishId} onDone={onWishChanged} />}
        </>
      )}
    </div>
  );
}
