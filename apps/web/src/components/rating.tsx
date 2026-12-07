"use client";

import { useEffect, useState } from "react";
import type { CourseRatings, MyCourseRating } from "@academy/contracts";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { Button, Card, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const STAR = "M10 1.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.5 7.7l5.9-.9z";

/** One star, filled from the left by `fill` (0–1). */
function Star({ fill, className }: { fill: number; className: string }) {
  const id = `star-${Math.round(fill * 100)}`;
  return (
    <svg viewBox="0 0 20 20" className={`text-slate-300 dark:text-slate-600 ${className}`} aria-hidden>
      <defs>
        <linearGradient id={id}>
          <stop offset={fill} stopColor="#f59e0b" />
          <stop offset={fill} stopColor="currentColor" />
        </linearGradient>
      </defs>
      <path d={STAR} fill={`url(#${id})`} />
    </svg>
  );
}

/**
 * The average as stars (to the half), with the number of ratings. Nothing without ratings. Its
 * tooltip says who rates (ADR 0286): the rating route takes ratings only from people with access to
 * the course who finished every lesson (modules/learning/ratings.ts).
 */
export function Stars({
  average,
  count,
  className = "",
}: {
  average: number | null;
  count: number;
  className?: string;
}) {
  const { t, number } = useI18n();
  if (average === null || !count) return null;
  const halves = Math.round(average * 2) / 2;
  const who = t("rating.who");
  return (
    <span
      className={`inline-flex items-center gap-1 text-sm ${className}`}
      role="img"
      title={who}
      aria-label={`${t("rating.summary", { average: number(average), count })}. ${who}`}
    >
      <span className="flex">
        {[1, 2, 3, 4, 5].map((i) => (
          <Star key={i} fill={Math.max(0, Math.min(1, halves - (i - 1)))} className="size-4" />
        ))}
      </span>
      <span className="font-medium tabular-nums text-slate-700 dark:text-slate-300">
        {number(average, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
      </span>
      <span className="text-slate-500">({number(count)})</span>
    </span>
  );
}

function StarPicker({ value, onChange }: { value: number; onChange: (stars: number) => void }) {
  const { t } = useI18n();
  const [hover, setHover] = useState(0);
  return (
    <div className="flex gap-1" role="radiogroup" aria-label={t("rating.pick")} onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={value === i}
          aria-label={t("rating.stars", { count: i })}
          onMouseEnter={() => setHover(i)}
          onClick={() => onChange(i)}
          className="rounded p-0.5 hover:scale-110 focus-visible:outline-2 focus-visible:outline-amber-500"
        >
          <Star fill={(hover || value) >= i ? 1 : 0} className="size-8" />
        </button>
      ))}
    </div>
  );
}

/**
 * On the course page: once the course is finished, the learner rates it (and can change it later).
 * One line with a button; the stars and the comment are given in a window (no forms
 * in the page). Until rated, the line stands out (amber) as the nudge.
 */
export function CourseRatingCard({ courseId, onRated }: { courseId: string; onRated?: (r: MyCourseRating) => void }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [state, setState] = useState<MyCourseRating | null>(null);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const dialog = useDialog();

  useEffect(() => {
    if (!session) return;
    void api.myCourseRating(session.token, courseId).then(
      (r) => {
        setState(r);
        setStars(r.mine?.stars ?? 0);
        setComment(r.mine?.comment ?? "");
      },
      () => {},
    );
  }, [session, courseId]);
  if (!state || (!state.canRate && !state.mine)) return null;

  function openDialog() {
    setStars(state?.mine?.stars ?? 0);
    setComment(state?.mine?.comment ?? "");
    setError(null);
    dialog.show();
  }

  async function save() {
    if (!session || !stars) return false;
    setError(null);
    try {
      const r = await api.rateCourse(session.token, courseId, { stars, comment: comment.trim() });
      setState(r);
      onRated?.(r);
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  const mine = state.mine;
  return (
    <>
      <Card
        data-testid="course-rating"
        className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${mine ? "" : "border-amber-300 dark:border-amber-700"}`}
      >
        {mine ? (
          <>
            <p className="font-medium">{t("rating.yours")}</p>
            <Stars average={mine.stars} count={1} className="[&>span:last-child]:hidden" />
            {mine.comment && <p className="min-w-0 flex-1 truncate text-sm text-slate-500">“{mine.comment}”</p>}
          </>
        ) : (
          <div className="min-w-0 flex-1">
            <p className="font-medium">{t("rating.title")}</p>
            <p className="text-sm text-slate-500">{t("rating.hint")}</p>
          </div>
        )}
        <Button variant={mine ? "ghost" : "primary"} className="ml-auto" onClick={openDialog}>
          {mine ? t("rating.change") : t("rating.rate")}
        </Button>
      </Card>
      <FormDialog
        {...dialog.props}
        testId="course-rating-dialog"
        size="sm"
        title={t("rating.title")}
        intro={mine ? undefined : t("rating.hint")}
        onSubmit={save}
        submitLabel={t("rating.save")}
        submitDisabled={!stars}
        error={error}
        dirty={stars !== (mine?.stars ?? 0) || comment !== (mine?.comment ?? "")}
      >
        <StarPicker value={stars} onChange={setStars} />
        <Textarea
          rows={3}
          maxLength={2000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder={t("rating.commentPlaceholder")}
          aria-label={t("rating.comment")}
        />
      </FormDialog>
    </>
  );
}

/** For trainers: the average, how the stars spread and what learners wrote (anonymously). */
export function CourseRatingsPanel({ courseId }: { courseId: string }) {
  const { session } = useAuth();
  const { t, number, date } = useI18n();
  const [r, setR] = useState<CourseRatings | null>(null);
  useEffect(() => {
    if (session) void api.courseRatings(session.token, courseId).then(setR, () => {});
  }, [session, courseId]);
  if (!r) return null;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold text-brand-600">{t("rating.panelTitle")}</h2>
      {r.count === 0 ? (
        <p className="text-sm text-slate-500">{t("rating.none")}</p>
      ) : (
        <>
          <Stars average={r.average} count={r.count} />
          <ul className="space-y-1">
            {[5, 4, 3, 2, 1].map((s) => {
              const n = r.distribution[s - 1] ?? 0;
              return (
                <li key={s} className="flex items-center gap-2 text-xs">
                  <span className="w-6 tabular-nums text-slate-500">{s}★</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <span
                      className="block h-full rounded-full bg-amber-400"
                      style={{ width: `${(n / r.count) * 100}%` }}
                    />
                  </span>
                  <span className="w-6 text-right tabular-nums text-slate-500">{number(n)}</span>
                </li>
              );
            })}
          </ul>
          {r.comments.length > 0 && (
            <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <p className="text-xs text-slate-500">{t("rating.anonymous")}</p>
              <ul className="max-h-80 space-y-2 overflow-y-auto">
                {r.comments.map((c, i) => (
                  <li key={i} className="rounded-lg bg-slate-50 p-2 text-sm dark:bg-slate-800/60">
                    <p className="text-xs text-slate-500">
                      {"★".repeat(c.stars)}
                      {"☆".repeat(5 - c.stars)} · {date(c.updatedAt)}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap">{c.comment}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
