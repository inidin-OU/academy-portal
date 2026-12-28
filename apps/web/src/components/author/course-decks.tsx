"use client";
/**
 * In a course's design settings (ADR 0595): the presentations its lessons show, whether each shows the course's
 * design, and putting the chosen ones under it. A presentation other courses show too changes there as well, so it
 * is not chosen until the trainer ticks it after reading that.
 */
import { useCallback, useEffect, useState } from "react";
import type { CourseDeck } from "@academy/contracts";
import { FormDialog } from "@/components/form-dialog";
import { Badge, Button, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const K = "courseDesign.decks";

/** The list of the course's presentations with a button that opens the window to choose which take the design. */
export function CourseDecks({ courseId, designKey }: { courseId: string; designKey: string }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const token = session?.token ?? null;
  const [decks, setDecks] = useState<CourseDeck[] | null>(null);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!token) return;
    api.courseDecks(token, courseId).then(
      (r) => setDecks(r.presentations),
      (e) => setError(errorText(e)),
    );
  }, [token, courseId, errorText]);
  // The design changed: whether each deck shows it may change too.
  useEffect(load, [load, designKey]);

  if (!decks || decks.length === 0) return null;
  const others = decks.filter((d) => !d.matches);
  const start = () => {
    setChosen(new Set(others.filter((d) => d.otherCourses === 0).map((d) => d.id)));
    setDone(null);
    setOpen(true);
  };
  const toggle = (id: string, on: boolean) =>
    setChosen((c) => {
      const next = new Set(c);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  async function apply() {
    if (!token) return false;
    const r = await api.applyCourseDesignToDecks(token, courseId, [...chosen]);
    setDecks(r.presentations);
    setDone(chosen.size);
  }

  return (
    <section className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-700">
      <h3 className="text-sm font-semibold">{t(`${K}.title`)}</h3>
      <ul className="space-y-1 text-sm">
        {decks.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-2">
            <span className="mr-auto break-words">{d.title}</span>
            {d.otherCourses > 0 && (
              <span className="text-xs text-slate-500">{t(`${K}.shared`, { n: d.otherCourses })}</span>
            )}
            <Badge tone={d.matches ? "green" : "slate"}>{t(d.matches ? `${K}.matches` : `${K}.differs`)}</Badge>
          </li>
        ))}
      </ul>
      {done !== null && (
        <p role="status" className="text-sm text-emerald-700">
          {t(`${K}.done`, { n: done })}
        </p>
      )}
      {others.length > 0 && (
        <Button variant="secondary" className="px-3 py-1.5 text-sm" onClick={start}>
          {t(`${K}.apply`)}
        </Button>
      )}
      <ErrorText error={error} />
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        title={t(`${K}.dialogTitle`)}
        intro={t(`${K}.dialogIntro`)}
        submitLabel={t(`${K}.submit`)}
        submitDisabled={chosen.size === 0}
        onSubmit={apply}
      >
        <ul className="space-y-2 text-sm">
          {others.map((d) => (
            <li key={d.id}>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1 accent-brand-600"
                  checked={chosen.has(d.id)}
                  onChange={(e) => toggle(d.id, e.target.checked)}
                />
                <span>
                  <span className="font-medium">{d.title}</span>
                  {d.otherCourses > 0 && (
                    <span className="block text-xs text-amber-800">
                      {t(`${K}.sharedWarning`, { n: d.otherCourses })}
                    </span>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </FormDialog>
    </section>
  );
}
