"use client";

import { FormDialog } from "@/components/form-dialog";
import Link from "next/link";
import { ClassBranches } from "@/components/classes/branches";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { ClassDetail, ClassProgress, ClassRole, CourseSummary, PersonView } from "@academy/contracts";
import { api, ApiRequestError } from "@/lib/api";
import { useRoleNames } from "@/lib/roles";
import { useI18n } from "@/lib/i18n";
import { dueText } from "@/lib/due";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { askConfirm } from "@/components/dialogs";

/** A thin progress bar; green once complete. */
export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div
      className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
      role="progressbar"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <div
        className={`h-full ${percent >= 100 ? "bg-teal-600" : "bg-teal-500"}`}
        style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
      />
    </div>
  );
}

export function OverdueBadge() {
  const { t } = useI18n();
  return (
    <span className="inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-950 dark:text-red-300">
      {t("classes.overdue")}
    </span>
  );
}

/** Message area shared by the class page sections. */
export function Notice({ error, notice }: { error: string | null; notice: string | null }) {
  return (
    <>
      <ErrorText error={error} />
      {notice && (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
        >
          {notice}
        </p>
      )}
    </>
  );
}

/** Runs an action and turns its result into a success message or a friendly error. */
export function useAction() {
  const errorText = useErrorText();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<string | void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, error, notice, setError };
}

// ── Members ───────────────────────────────────────────────────────────────

export function MembersCard({ token, klass, onChange }: { token: string; klass: ClassDetail; onChange: () => void }) {
  const { t, relative } = useI18n();
  const { run, error, notice } = useAction();
  const [adding, setAdding] = useState(false);
  const groups: { role: ClassRole; title: string }[] = [
    { role: "teacher", title: t("classes.members.teachers") },
    { role: "learner", title: t("classes.members.learners") },
  ];

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="font-semibold">{t("classes.members.title")}</h2>
        <Button onClick={() => setAdding(true)}>{t("classes.add.open")}</Button>
      </div>
      {/* Adding people happens in a window; the list stays underneath. */}
      <FormDialog open={adding} onClose={() => setAdding(false)} size="lg" title={t("classes.add.open")}>
        <AddPeople
          token={token}
          klass={klass}
          onAdded={(msg) => {
            setAdding(false);
            void run(async () => msg);
            onChange();
          }}
        />
      </FormDialog>
      <Notice error={error} notice={notice} />
      {klass.members.length === 0 && <p className="text-sm text-slate-500">{t("classes.members.none")}</p>}
      {groups.map(({ role, title }) => {
        const list = klass.members.filter((m) => m.role === role);
        if (!list.length) return null;
        return (
          <section key={role} className="space-y-1">
            <h3 className="text-sm font-medium text-slate-500">
              {title} <span className="font-normal">({list.length})</span>
            </h3>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {list.map((m) => (
                <li key={m.userId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                  <div className="min-w-0 flex-1 basis-48">
                    <Link href={`/students/${m.userId}`} className="block truncate font-medium hover:text-brand-600">
                      {m.name}
                    </Link>
                    <p className="truncate text-sm text-slate-500">{m.email}</p>
                    <p className="text-xs text-slate-500">
                      {m.lastSignInAt
                        ? t("classes.members.lastSeen", { when: relative(m.lastSignInAt) })
                        : t("classes.members.neverSignedIn")}
                    </p>
                  </div>
                  <Badge tone={m.role === "teacher" ? "brand" : "slate"}>{t(`classes.roles.${m.role}`)}</Badge>
                  <Button
                    variant="ghost"
                    className="px-2 py-1 text-red-600! dark:text-red-400!"
                    aria-label={t("classes.members.removeLabel", { name: m.name })}
                    onClick={async () =>
                      (await askConfirm(t("classes.members.removeConfirm", { name: m.name }))) &&
                      run(async () => {
                        await api.removeClassMember(token, klass.id, m.userId);
                        onChange();
                        return t("classes.members.removed", { name: m.name });
                      })
                    }
                  >
                    {t("classes.members.remove")}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </Card>
  );
}

function AddPeople({ token, klass, onAdded }: { token: string; klass: ClassDetail; onAdded: (msg: string) => void }) {
  const { t } = useI18n();
  const roleNames = useRoleNames();
  const errorText = useErrorText();
  const [people, setPeople] = useState<PersonView[] | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<ClassRole>("learner");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { run, busy, error } = useAction();

  useEffect(() => {
    api
      .people(token)
      .then((r) => setPeople(r.people))
      .catch((e) =>
        e instanceof ApiRequestError && e.status === 403 ? setForbidden(true) : setLoadError(errorText(e)),
      );
  }, [token, errorText]);

  const inClass = useMemo(() => new Set(klass.members.map((m) => m.userId)), [klass.members]);
  const candidates = useMemo(
    () => (people ?? []).filter((p) => p.status !== "erased" && !inClass.has(p.id)),
    [people, inClass],
  );
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? candidates.filter((p) => p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q))
      : candidates;
  }, [candidates, query]);
  const shown = matches.slice(0, 50);

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!selected.size) return;
    const ids = [...selected];
    const ok = await run(async () => {
      await api.addClassMembers(token, klass.id, ids, role);
    });
    if (ok) {
      setSelected(new Set());
      setQuery("");
      onAdded(t("classes.add.added", { count: ids.length }));
    }
  }

  if (forbidden)
    return (
      <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
        {t("classes.add.adminsOnly")}
      </p>
    );

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
        <Field label={t("classes.add.search")}>
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("classes.add.searchPlaceholder")}
          />
        </Field>
        <Field label={t("classes.add.role")}>
          <Select value={role} onChange={(e) => setRole(e.target.value as ClassRole)}>
            <option value="learner">{t("classes.roles.learner")}</option>
            <option value="teacher">{t("classes.roles.teacher")}</option>
          </Select>
        </Field>
      </div>
      <ErrorText error={loadError} />
      {people === null && !loadError ? (
        <p className="text-sm text-slate-500">{t("common.loading")}</p>
      ) : candidates.length === 0 ? (
        <p className="text-sm text-slate-500">{t("classes.add.allAdded")}</p>
      ) : matches.length === 0 ? (
        <p className="text-sm text-slate-500">{t("classes.add.noMatches")}</p>
      ) : (
        <fieldset>
          <legend className="sr-only">{t("classes.add.choose")}</legend>
          <ul className="max-h-72 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {shown.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-brand-600"
                    checked={selected.has(p.id)}
                    onChange={() => toggle(p.id)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{p.name}</span>
                    <span className="block truncate text-xs text-slate-500">{p.email}</span>
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">{roleNames(p)}</span>
                </label>
              </li>
            ))}
          </ul>
          {matches.length > shown.length && (
            <p className="mt-1 text-xs text-slate-500">
              {t("classes.add.more", { count: matches.length - shown.length })}
            </p>
          )}
        </fieldset>
      )}
      <ErrorText error={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || selected.size === 0}>
          {t("classes.add.submit", { count: selected.size })}
        </Button>
        {selected.size > 0 && (
          <Button type="button" variant="ghost" onClick={() => setSelected(new Set())}>
            {t("classes.add.clear")}
          </Button>
        )}
      </div>
    </form>
  );
}

// ── Assigned courses ──────────────────────────────────────────────────────

export function CoursesCard({ token, klass, onChange }: { token: string; klass: ClassDetail; onChange: () => void }) {
  const { t, date, locale } = useI18n();
  const { run, busy, error, notice } = useAction();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [courseId, setCourseId] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [due, setDue] = useState("");

  useEffect(() => {
    api
      .listCourses(token)
      .then((r) => setCourses(r.courses))
      .catch(() => setCourses([]));
  }, [token]);

  const assigned = new Set(klass.assignments.map((a) => a.courseId));
  const available = (courses ?? []).filter((c) => !assigned.has(c.id) && c.status !== "archived");

  async function assign(e: FormEvent) {
    e.preventDefault();
    const course = available.find((c) => c.id === courseId);
    if (!course) return;
    const ok = await run(async () => {
      await api.assignCourse(token, course.id, { classId: klass.id, dueOn: due || null });
      return t("classes.courses.assigned", { title: course.title });
    });
    if (ok) {
      setCourseId("");
      setDue("");
      setAssigning(false);
      onChange();
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("classes.courses.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("classes.courses.subtitle")}</p>
      </div>
      <Notice error={error} notice={notice} />
      {klass.assignments.length === 0 ? (
        <p className="text-sm text-slate-500">{t("classes.courses.none")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {klass.assignments.map((a) => (
            <li key={a.courseId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
              {/* The whole width on a phone, the button below: a long title doesn't break inside its words. */}
              <div className="min-w-0 flex-1 basis-full sm:basis-48">
                <Link href={`/author/${a.courseId}`} className="block break-words font-medium hover:text-brand-600">
                  {a.title}
                </Link>
                <p className="text-xs text-slate-500">
                  {dueText(a, locale, date)
                    ? t("classes.courses.due", { date: dueText(a, locale, date)! })
                    : t("classes.courses.noDue")}
                </p>
                <ClassBranches token={token} classId={klass.id} courseId={a.courseId} />
              </div>
              <Button
                variant="ghost"
                className="px-2 py-1 text-red-600! dark:text-red-400!"
                aria-label={t("classes.courses.removeLabel", { title: a.title })}
                onClick={async () =>
                  (await askConfirm(t("classes.courses.removeConfirm", { title: a.title }))) &&
                  run(async () => {
                    await api.unassignClass(token, a.courseId, klass.id);
                    onChange();
                    return t("classes.courses.removed", { title: a.title });
                  })
                }
              >
                {t("classes.courses.remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button onClick={() => setAssigning(true)}>{t("classes.courses.assignTitle")}</Button>
      </div>
      {/* Assigning a course happens in a window. */}
      <FormDialog open={assigning} onClose={() => setAssigning(false)} title={t("classes.courses.assignTitle")}>
        <Notice error={error} notice={null} />
        <form onSubmit={assign} className="space-y-3">
          {courses !== null && available.length === 0 ? (
            <p className="text-sm text-slate-500">
              {courses.length ? t("classes.courses.allAssigned") : t("classes.courses.noCourses")}
            </p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
                <Field label={t("classes.courses.course")}>
                  <Select required value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                    <option value="">{t("classes.courses.chooseCourse")}</option>
                    {available.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t("classes.courses.dueAt")}>
                  <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
                </Field>
              </div>
              <Button type="submit" disabled={busy || !courseId}>
                {t("classes.courses.assign")}
              </Button>
            </>
          )}
        </form>
      </FormDialog>
    </Card>
  );
}

// ── Progress matrix ───────────────────────────────────────────────────────

export function ProgressMatrix({ progress }: { progress: ClassProgress | null }) {
  const { t, relative, number, date, locale } = useI18n();
  if (!progress) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  if (!progress.rows.length || !progress.courses.length)
    return <p className="text-sm text-slate-500">{t("classes.progress.empty")}</p>;
  const pct = (p: number) => number(p / 100, { style: "percent" });

  return (
    <div
      className="relative -mx-5 overflow-x-auto px-5"
      role="region"
      aria-label={t("classes.progress.title")}
      tabIndex={0}
    >
      <table className="w-full min-w-max border-separate border-spacing-0 text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th
              scope="col"
              className="sticky left-0 z-10 border-b border-slate-200 bg-white py-2 pr-4 font-medium dark:border-slate-800 dark:bg-slate-900"
            >
              {t("classes.progress.learner")}
            </th>
            {progress.courses.map((c) => (
              <th
                key={c.courseId}
                scope="col"
                className="max-w-40 border-b border-slate-200 px-2 py-2 font-medium dark:border-slate-800"
              >
                <span className="line-clamp-2 break-words">{c.title}</span>
                {dueText(c, locale, date) && (
                  <span className="block font-normal">
                    {t("classes.courses.due", { date: dueText(c, locale, date)! })}
                  </span>
                )}
              </th>
            ))}
            <th scope="col" className="border-b border-slate-200 px-2 py-2 font-medium dark:border-slate-800">
              {t("classes.progress.lastActive")}
            </th>
          </tr>
        </thead>
        <tbody>
          {progress.rows.map((r) => (
            <tr key={r.userId}>
              <th
                scope="row"
                className="sticky left-0 z-10 max-w-48 border-b border-slate-100 bg-white py-2 pr-4 text-left font-medium dark:border-slate-800 dark:bg-slate-900"
              >
                <Link href={`/students/${r.userId}`} className="block truncate hover:text-brand-600" title={r.email}>
                  {r.name}
                </Link>
              </th>
              {progress.courses.map((c) => {
                const cell = r.cells.find((x) => x.courseId === c.courseId);
                const percent = cell?.percent ?? 0;
                const done = !!cell?.completedAt || percent >= 100;
                const overdue = !!cell?.overdue && !done;
                const label = done
                  ? t("classes.progress.cellDone", { name: r.name, course: c.title })
                  : t("classes.progress.cell", { name: r.name, course: c.title, percent: pct(percent) });
                return (
                  <td key={c.courseId} className="border-b border-slate-100 px-2 py-2 dark:border-slate-800">
                    <div
                      title={label}
                      className={`flex min-w-24 flex-col gap-1 rounded-md px-2 py-1.5 ${
                        done
                          ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                          : overdue
                            ? "bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-300"
                            : "bg-slate-50 dark:bg-slate-800/60"
                      }`}
                    >
                      <span className="sr-only">{label}</span>
                      <span aria-hidden className="flex items-center justify-between gap-2 font-medium tabular-nums">
                        {done ? (
                          <>
                            <span>{t("classes.progress.done")}</span>
                            <svg viewBox="0 0 20 20" className="size-4" fill="currentColor">
                              <path d="M8.1 13.6 4.5 10l-1.4 1.4 5 5 9-9-1.4-1.4z" />
                            </svg>
                          </>
                        ) : (
                          pct(percent)
                        )}
                      </span>
                      {!done && (
                        <span
                          aria-hidden
                          className="block h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                        >
                          <span
                            className={`block h-full ${overdue ? "bg-red-500" : "bg-brand-600"}`}
                            style={{ width: `${percent}%` }}
                          />
                        </span>
                      )}
                      {overdue && <span className="text-xs font-medium">{t("classes.overdue")}</span>}
                    </div>
                  </td>
                );
              })}
              <td className="border-b border-slate-100 px-2 py-2 text-xs whitespace-nowrap text-slate-500 dark:border-slate-800">
                {r.lastActiveAt ? relative(r.lastActiveAt) : t("classes.progress.never")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
