"use client";
/**
 * The typed and chosen fields of quiz questions in the course design (ADR 0594): a text or number field, a styled
 * choice field (the browser's own select underneath, so keyboard, touch and screen readers work as everywhere), and
 * the order question's cards, moved by dragging or with their arrow buttons.
 */
import { useState, type InputHTMLAttributes, type SelectHTMLAttributes } from "react";
import type { PublicQuestion } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { InlineText } from "./inline-text";

const frame =
  "w-full rounded-lg border-2 border-course-line bg-course-surface text-sm text-course-text transition-colors focus-visible:border-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-70";

/** The field for a typed word or number answer, in the course's colours. */
export const AnswerInput = (props: InputHTMLAttributes<HTMLInputElement>) => (
  <input {...props} className={`${frame} px-3 py-2`} />
);

/** A choice among answers, drawn in the course design with its own arrow. */
export function AnswerSelect({ chosen, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { chosen?: boolean }) {
  return (
    <span className="relative block">
      <select {...props} className={`${frame} appearance-none py-2 pr-9 pl-3 ${chosen ? "border-brand-500" : ""}`} />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-course-muted"
      >
        ▾
      </span>
    </span>
  );
}

/** The cards of an order question; `order` the answers' ids as they stand, `onChange` with the new order. */
export function OrderCards({
  question,
  order,
  onChange,
  locked,
}: {
  question: PublicQuestion;
  order: string[];
  onChange: (ids: string[]) => void;
  locked: boolean;
}) {
  const { t } = useI18n();
  const [dragged, setDragged] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = order.filter((_, k) => k !== from);
    next.splice(to, 0, order[from] ?? "");
    onChange(next);
  };
  return (
    <ol className="space-y-2">
      {order.map((id, i) => (
        <li
          key={id}
          draggable={!locked}
          onDragStart={() => setDragged(i)}
          onDragEnd={() => setDragged(null)}
          onDragOver={(e) => !locked && e.preventDefault()}
          onDrop={() => dragged !== null && move(dragged, i)}
          className={`flex items-center gap-3 rounded-(--course-answer-radius) border-2 bg-course-surface px-3 py-2 text-sm text-course-text ${
            dragged === i ? "border-brand-500 opacity-60" : "border-course-line"
          } ${locked ? "" : "cursor-grab"}`}
        >
          <span
            aria-hidden
            className="grid size-7 shrink-0 place-items-center rounded-full bg-course-soft text-xs font-bold"
          >
            {i + 1}
          </span>
          <span className="min-w-0 flex-1 break-words">
            <InlineText text={question.options.find((o) => o.id === id)?.text ?? ""} />
          </span>
          <button
            type="button"
            disabled={locked || i === 0}
            onClick={() => move(i, i - 1)}
            aria-label={t("learn.question.up")}
            className="rounded px-2 py-1 hover:bg-course-soft disabled:opacity-30"
          >
            ↑
          </button>
          <button
            type="button"
            disabled={locked || i === order.length - 1}
            onClick={() => move(i, i + 1)}
            aria-label={t("learn.question.down")}
            className="rounded px-2 py-1 hover:bg-course-soft disabled:opacity-30"
          >
            ↓
          </button>
        </li>
      ))}
    </ol>
  );
}
