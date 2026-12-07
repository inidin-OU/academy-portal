"use client";

/**
 * The classes and people a course is assigned to, each with a remove button. Its own part so the assignments
 * component keeps only its state and the form.
 */

import type { CourseAssignmentsView } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Badge, Button, ErrorText } from "../ui";
import { hintClass } from "./common";

/** Shows the current assignments of a course; the removing itself is the caller's. */
export function CurrentAssignments({
  view,
  loadError,
  due,
  onRemoveClass,
  onRemovePerson,
}: {
  view: CourseAssignmentsView | null;
  loadError: string | null;
  /** The due line of an assignment ("due …" or "no due date"). */
  due: (value: { dueAt: string | null; dueOn?: string | null }) => string;
  onRemoveClass: (classId: string) => void;
  onRemovePerson: (userId: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t("author.access.currentTitle")}</h4>
      <ErrorText error={loadError} />
      {view === null && !loadError && <p className={hintClass}>{t("common.loading")}</p>}
      {view && view.classes.length === 0 && view.people.length === 0 && (
        <p className={hintClass}>{t("author.access.none")}</p>
      )}
      {view && view.classes.length > 0 && (
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t("author.access.classesHeading")}
          </p>
          <ul className="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
            {view.classes.map((c) => (
              <li key={c.classId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
                <span className="min-w-0 break-words">
                  <span className="font-medium">{c.name}</span>
                  <span className="text-slate-500">
                    {" · "}
                    {t("author.access.learners", { count: c.learners })}
                    {" · "}
                    {due(c)}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  className="px-2 py-1 text-xs"
                  aria-label={t("author.access.removeClass", { name: c.name })}
                  onClick={() => onRemoveClass(c.classId)}
                >
                  {t("common.remove")}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {view && view.people.length > 0 && (
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t("author.access.peopleHeading")}
          </p>
          <ul className="mt-1 divide-y divide-slate-100 dark:divide-slate-800">
            {view.people.map((p) => (
              <li key={p.userId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="min-w-0 break-words font-medium">{p.name}</span>
                  <span className="min-w-0 break-all text-xs text-slate-500">{p.email}</span>
                  <Badge tone={p.source === "purchase" ? "green" : p.source === "registration" ? "brand" : "slate"}>
                    {t(`author.access.source.${p.source}`)}
                  </Badge>
                  <span className="text-xs text-slate-500">{due(p)}</span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  className="px-2 py-1 text-xs"
                  aria-label={t("author.access.removePerson", { name: p.name })}
                  onClick={() => onRemovePerson(p.userId)}
                >
                  {t("common.remove")}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
