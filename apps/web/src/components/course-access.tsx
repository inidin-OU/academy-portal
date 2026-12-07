"use client";

/** Who can take a course and who it is assigned to, on the course's settings page. */

import { MoreText } from "@/components/more-text";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { FormDialog } from "@/components/form-dialog";
import {
  currencies,
  type ClassSummary,
  type CourseAssignmentsView,
  type CourseSettingsRequest,
  type CourseSummary,
  type PersonView,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { dueText } from "@/lib/due";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Card, ErrorText, Field, Input, Select } from "./ui";
import { courseAudienceOptions, useInternalAudience } from "@/lib/organisation-audience";
import { hintClass, sectionTitle, Status } from "./course-access/common";
import { CurrentAssignments } from "./course-access/current-assignments";
import { initialAmount, initialCurrency, priceState, type Currency } from "./course-access-price";

/** "12.50" or "12,50" → 1250; NaN when not a number. */
const toCents = (value: string) => Math.round(Number(value.trim().replace(",", ".")) * 100);

/** Who a course is for. "everyone" is the public catalog, which includes the organisation's members. */
export type Audience = "people" | "organisation" | "everyone";
/** The audience a course has now, from its access and whether it is listed publicly. */
export const audienceOf = (c: Pick<CourseSummary, "access" | "listedPublicly">): Audience =>
  c.listedPublicly ? "everyone" : c.access === "restricted" ? "people" : "organisation";

/**
 * Who can take a course: chosen people and classes, everyone in the organisation, or everyone (the
 * public catalog, with a price). Below it, only the options that fit the chosen audience.
 */
export function CourseAccess({
  course,
  onChanged,
}: {
  course: CourseSummary;
  onChanged: (course: CourseSummary) => void;
}) {
  const { session } = useAuth();
  const { t, number } = useI18n();
  const errorText = useErrorText();
  const token = session?.token;
  const admin = can(session?.user, "manageOrg");
  const internal = useInternalAudience();
  const current = audienceOf(course);

  const [audience, setAudience] = useState<Audience>(current);
  const [paid, setPaid] = useState(course.priceCents !== null);
  const [amount, setAmount] = useState(initialAmount(course));
  const [currency, setCurrency] = useState<Currency>(initialCurrency(course));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => setAudience(audienceOf(course)), [course.access, course.listedPublicly]); // eslint-disable-line react-hooks/exhaustive-deps

  const cents = toCents(amount);
  const { priceValid, priceChanged } = priceState(course, paid, cents, currency);
  // Offering a course to the public, and its price, are the organisation's decision.
  const locked = !admin && current === "everyone";
  const changed = audience !== current || (audience === "everyone" && priceChanged);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!token) return;
    if (audience === "everyone" && !priceValid) {
      setError(t("author.access.priceTooLow"));
      return;
    }
    const body: CourseSettingsRequest =
      audience === "everyone"
        ? { access: "organisation", listedPublicly: true, priceCents: paid ? cents : null, currency }
        : {
            access: audience === "people" ? "restricted" : "organisation",
            // Only admins can take a course off the catalog or drop its price.
            ...(admin ? { listedPublicly: false, ...(course.priceCents !== null ? { priceCents: null } : {}) } : {}),
          };
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      onChanged((await api.courseSettings(token, course.id, body)).course);
      setSaved(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const options = courseAudienceOptions<Audience>(locked, admin, internal, ["people", "organisation", "everyone"]);

  return (
    <Card className="space-y-8">
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">{t("author.access.title")}</h2>
        <form onSubmit={save} className="space-y-4">
          <fieldset className="grid gap-3 md:grid-cols-3">
            <legend className="sr-only">{t("author.access.legend")}</legend>
            {options.map(({ value, disabled }) => (
              <label
                key={value}
                className={`flex items-start gap-3 rounded-xl border border-slate-200 p-4 has-[:checked]:border-teal-500 has-[:checked]:bg-teal-50 ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:border-slate-300"}`}
              >
                <input
                  type="radio"
                  name="course-audience"
                  value={value}
                  checked={audience === value}
                  disabled={disabled}
                  onChange={() => {
                    setAudience(value);
                    setSaved(false);
                    setError(null);
                  }}
                  className="mt-1"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-brand-600">
                    {t(`author.access.audience.${value}`)}
                  </span>
                  <MoreText text={t(`author.access.audience.${value}Hint`)} className="mt-0.5 text-sm text-slate-500" />
                </span>
              </label>
            ))}
          </fieldset>
          {!admin && (
            <p className="text-xs text-slate-500">
              {locked ? t("author.access.publicLocked") : t("author.access.publicAdminOnly")}
            </p>
          )}

          {audience === "everyone" && admin && (
            <fieldset className="space-y-3 rounded-xl bg-slate-50 p-4">
              <legend className="sr-only">{t("author.access.price")}</legend>
              <p className="text-sm font-semibold text-brand-600">{t("author.access.price")}</p>
              <div className="flex flex-wrap gap-x-6 gap-y-2">
                {([false, true] as const).map((value) => (
                  <label key={String(value)} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="course-price"
                      checked={paid === value}
                      onChange={() => {
                        setPaid(value);
                        setSaved(false);
                      }}
                    />
                    {value ? t("author.access.paid") : t("author.access.free")}
                  </label>
                ))}
              </div>
              {paid && (
                <div className="grid max-w-sm grid-cols-[1fr_7rem] gap-3 [&>*]:min-w-0">
                  <Field label={t("author.access.amount")} hint={t("author.access.amountHint")}>
                    <Input
                      inputMode="decimal"
                      required
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        setSaved(false);
                      }}
                      placeholder="19.00"
                      aria-invalid={!priceValid}
                    />
                  </Field>
                  <Field label={t("author.access.currency")}>
                    <Select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
                      {currencies.map((c) => (
                        <option key={c} value={c}>
                          {c.toUpperCase()}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              )}
              <p className="text-xs text-slate-500">{t("author.access.paymentHint")}</p>
            </fieldset>
          )}
          {audience === "everyone" && !admin && course.priceCents !== null && (
            <p className="text-sm">
              {t("author.access.priceLabel", {
                price: number(course.priceCents / 100, { style: "currency", currency: course.currency.toUpperCase() }),
              })}
            </p>
          )}
          {audience === "organisation" && <p className="text-xs text-slate-500">{t("author.access.catalogNote")}</p>}

          <ErrorText error={error} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="secondary" disabled={busy || !changed || locked}>
              {busy ? t("common.saving") : t("common.save")}
            </Button>
            <Status text={saved ? t("common.saved") : null} />
          </div>
        </form>
      </div>
      {current === "everyone" && <PublicLink course={course} />}
      <Assignments courseId={course.id} audience={current} />
    </Card>
  );
}

function Assignments({ courseId, audience }: { courseId: string; audience: Audience }) {
  const { session } = useAuth();
  const { t, date, locale, today } = useI18n();
  const errorText = useErrorText();
  const token = session?.token;

  const [view, setView] = useState<CourseAssignmentsView | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [people, setPeople] = useState<PersonView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [classId, setClassId] = useState("");
  const [chosen, setChosen] = useState<PersonView[]>([]);
  const [query, setQuery] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!token) return;
    api.courseAssignments(token, courseId).then(setView, (e) => setLoadError(errorText(e)));
  }, [token, courseId, errorText]);
  useEffect(load, [load]);

  useEffect(() => {
    if (!token) return;
    api.classes(token).then(
      (r) => setClasses(r.classes),
      () => setClasses([]),
    );
    api.people(token).then(
      (r) => setPeople(r.people),
      () => setPeople(null),
    );
  }, [token]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !people) return [];
    return people
      .filter(
        (p) =>
          !chosen.some((c) => c.id === p.id) && (p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [query, people, chosen]);

  async function assign(e: FormEvent) {
    e.preventDefault();
    if (!token || (!classId && chosen.length === 0)) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const r = await api.assignCourse(token, courseId, {
        ...(classId ? { classId } : {}),
        ...(chosen.length ? { userIds: chosen.map((p) => p.id) } : {}),
        // A date: until 24:00 of it in each learner's own zone (ADR 0535).
        dueOn: dueDate || null,
      });
      setDone(t("author.access.assigned", { count: r.people }));
      setAssigning(false);
      setClassId("");
      setChosen([]);
      setQuery("");
      setDueDate("");
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(action: () => Promise<unknown>) {
    setError(null);
    setDone(null);
    try {
      await action();
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const due = (value: { dueAt: string | null; dueOn?: string | null }, text = dueText(value, locale, date)) =>
    text ? t("author.access.due", { date: text }) : t("author.access.noDue");
  const minDate = today();

  return (
    <div className="space-y-4 border-t border-slate-100 pt-6 dark:border-slate-800">
      <div>
        <h3 className={sectionTitle}>
          {audience === "people" ? t("author.access.assignTitlePeople") : t("author.access.assignTitle")}
        </h3>
        <p className={`mt-1 ${hintClass}`}>
          {audience === "people"
            ? t("author.access.assignHintRestricted")
            : audience === "everyone"
              ? t("author.access.assignHintPublic")
              : t("author.access.assignHintOrganisation")}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={() => (setDone(null), setAssigning(true))}>
          {t("author.access.assign")}
        </Button>
        <Status text={done} />
      </div>
      {!assigning && <ErrorText error={error} />}
      {/* Assigning happens in a window; the current assignments stay listed below. */}
      <FormDialog
        open={assigning}
        onClose={() => setAssigning(false)}
        size="lg"
        title={audience === "people" ? t("author.access.assignTitlePeople") : t("author.access.assignTitle")}
        dirty={!!classId || chosen.length > 0}
      >
        <form onSubmit={assign} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
            <Field
              label={t("author.access.class")}
              hint={classes.length === 0 ? t("author.access.noClasses") : undefined}
            >
              <Select value={classId} onChange={(e) => setClassId(e.target.value)} disabled={classes.length === 0}>
                <option value="">{t("author.access.noClass")}</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("author.access.dueDate")} hint={t("author.access.dueDateHint")}>
              <Input
                type="date"
                min={minDate}
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                lang={locale}
              />
            </Field>
          </div>
          {people ? (
            <div className="space-y-2">
              <Field label={t("author.access.people")}>
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("author.access.peopleSearch")}
                  autoComplete="off"
                />
              </Field>
              {query.trim() && (
                <ul
                  className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900"
                  aria-label={t("author.access.matches")}
                >
                  {matches.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setChosen((c) => [...c, p]);
                          setQuery("");
                        }}
                        className="block w-full min-w-0 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <span className="block break-words font-medium">{p.name}</span>
                        <span className="block break-all text-xs text-slate-500">{p.email}</span>
                      </button>
                    </li>
                  ))}
                  {matches.length === 0 && (
                    <li className="px-3 py-2 text-sm text-slate-500">{t("author.access.peopleNoMatch")}</li>
                  )}
                </ul>
              )}
              {chosen.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs text-slate-500">{t("author.access.chosen", { count: chosen.length })}</p>
                  <ul className="flex flex-wrap gap-2">
                    {chosen.map((p) => (
                      <li
                        key={p.id}
                        className="flex max-w-full items-center gap-1 rounded-full bg-brand-100 py-0.5 pl-3 pr-1 text-xs text-brand-700 dark:bg-brand-700/30 dark:text-brand-100"
                      >
                        <span className="min-w-0 truncate">{p.name}</span>
                        <button
                          type="button"
                          onClick={() => setChosen((c) => c.filter((x) => x.id !== p.id))}
                          aria-label={t("author.access.removeChosen", { name: p.name })}
                          className="rounded-full px-1.5 hover:bg-brand-200 dark:hover:bg-brand-700"
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">{t("author.access.peopleAdminOnly")}</p>
          )}
          <ErrorText error={error} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy || (!classId && chosen.length === 0)}>
              {busy ? t("author.access.assigning") : t("author.access.assign")}
            </Button>
          </div>
        </form>
      </FormDialog>

      <CurrentAssignments
        view={view}
        loadError={loadError}
        due={due}
        onRemoveClass={(classId) => token && remove(() => api.unassignClass(token, courseId, classId))}
        onRemovePerson={(userId) => token && remove(() => api.unassignPerson(token, courseId, userId))}
      />
    </div>
  );
}

/** The public course page's address, to share. */
function PublicLink({ course }: { course: CourseSummary }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const [slug, setSlug] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!session) return;
    api.account(session.token).then(
      (a) => setSlug(a.organisation?.slug ?? null),
      () => setSlug(null),
    );
  }, [session]);
  const publicUrl = slug
    ? `${typeof window === "undefined" ? "" : window.location.origin}/o/${slug}/courses/${course.id}`
    : null;
  if (!publicUrl) return null;
  return (
    <div className="space-y-1 border-t border-slate-100 pt-6">
      <p className="text-sm font-medium text-slate-700">{t("author.access.link")}</p>
      <div className="flex min-w-0 items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded bg-slate-100 px-2 py-1 text-xs">{publicUrl}</code>
        <Button
          type="button"
          variant="secondary"
          className="shrink-0 px-3 py-1 text-xs"
          onClick={() => {
            void navigator.clipboard?.writeText(publicUrl);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? t("common.copied") : t("common.copy")}
        </Button>
      </div>
      {course.status !== "published" && <p className="text-xs text-amber-700">{t("author.access.draftLink")}</p>}
    </div>
  );
}
