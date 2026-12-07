"use client";
/**
 * The memory page's lists without state (`page.tsx` holds it): the learning path, the course wishes and the
 * summaries of earlier conversations, each with its delete button.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import type { CompanionMemoryView } from "@academy/contracts";
import { ClampMore } from "@/components/clamp-more";
import { useI18n } from "@/lib/i18n";

type I18n = ReturnType<typeof useI18n>;

/** The learning path: its steps with progress, a delete button each, and the hand-over to the planner. */
export function pathSection(
  t: I18n["t"],
  path: CompanionMemoryView["path"],
  actions: { toPlanner: () => void; removeStep: (id: string) => void },
): ReactNode {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">{t("mentor.memory.path")}</h2>
        {path.length > 0 && (
          <button
            type="button"
            className="text-sm text-brand-700 hover:underline dark:text-brand-100"
            onClick={() => actions.toPlanner()}
          >
            {t("mentor.memory.pathToPlanner")}
          </button>
        )}
      </div>
      {path.length === 0 ? (
        <p className="text-sm text-slate-500">{t("mentor.memory.pathEmpty")}</p>
      ) : (
        <ol className="space-y-2" data-testid="memory-path">
          {path.map((s) => (
            <li key={s.id} className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
              <div className="flex items-start justify-between gap-3">
                <Link href={`/courses/${s.courseId}`} className="font-medium hover:underline">
                  {s.position}. {s.title}
                </Link>
                <button
                  type="button"
                  className="shrink-0 text-xs text-red-700 hover:underline dark:text-red-400"
                  onClick={() => actions.removeStep(s.id)}
                >
                  {t("mentor.memory.delete")}
                </button>
              </div>
              {s.reason && <p className="text-slate-600 dark:text-slate-300">{s.reason}</p>}
              <div
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                role="progressbar"
                aria-valuenow={Math.round(s.progress * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full bg-brand-500" style={{ width: `${Math.round(s.progress * 100)}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** What the wishes list needs besides the wishes: texts, the date format and the two actions. */
export type WishesContext = {
  t: I18n["t"];
  date: I18n["date"];
  /** Members of an organisation may report demand for a wish no course matches. */
  inOrganisation: boolean;
  demand: (id: string, report: boolean) => void;
  removeWish: (id: string) => void;
};

/** The course wishes with their state, the demand box where it applies, and a delete button each. */
export function wishesSection(wishes: CompanionMemoryView["wishes"], ctx: WishesContext): ReactNode {
  const { t, date } = ctx;
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">{t("mentor.memory.wishes")}</h2>
        <Link href="/mentor?mode=plan" className="text-sm text-brand-700 hover:underline dark:text-brand-100">
          {t("mentor.memory.planNew")}
        </Link>
      </div>
      {wishes.length === 0 ? (
        <p className="text-sm text-slate-500">{t("mentor.memory.wishesEmpty")}</p>
      ) : (
        <ul className="space-y-2" data-testid="memory-wishes">
          {wishes.map((w) => (
            <li
              key={w.id}
              className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800"
            >
              <div className="min-w-0">
                <p className="font-medium">{w.wish.topic ?? "—"}</p>
                {w.wish.goal && <p className="text-slate-600 dark:text-slate-300">{w.wish.goal}</p>}
                <p className="text-xs text-slate-400">
                  {t(`mentor.memory.wishStatus.${w.status}`)} · {date(w.updatedAt)}
                </p>
                {ctx.inOrganisation && w.status === "no_match" && (
                  <label className="mt-1 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={w.demandReported}
                      onChange={(e) => ctx.demand(w.id, e.target.checked)}
                      data-testid="wish-demand"
                    />
                    {t("mentor.memory.demand")}
                  </label>
                )}
              </div>
              <button
                type="button"
                className="shrink-0 text-xs text-red-700 hover:underline dark:text-red-400"
                onClick={() => ctx.removeWish(w.id)}
              >
                {t("mentor.memory.delete")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The summaries of earlier conversations, each with a button that deletes the conversation. */
export function conversationsSection(
  t: I18n["t"],
  date: I18n["date"],
  summaries: CompanionMemoryView["summaries"],
  removeConversation: (id: string) => void,
): ReactNode {
  return (
    <section className="space-y-3">
      {summaries.length === 0 ? (
        <p className="text-sm text-slate-500">{t("mentor.memory.summariesEmpty")}</p>
      ) : (
        <ul className="space-y-2">
          {summaries.map((s) => (
            <li key={s.conversationId} className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{s.title}</p>
                  <p className="text-xs text-slate-400">{date(s.createdAt)}</p>
                </div>
                <button
                  type="button"
                  className="shrink-0 text-xs text-red-700 hover:underline dark:text-red-400"
                  onClick={() => removeConversation(s.conversationId)}
                >
                  {t("mentor.memory.deleteConversation")}
                </button>
              </div>
              <ClampMore className="mt-1 text-slate-700 dark:text-slate-300">
                <p className="whitespace-pre-line">{s.text}</p>
              </ClampMore>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
