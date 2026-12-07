"use client";

import type { MyCourse, MyLearningOrganisation } from "@academy/contracts";
import { Fold } from "@/components/fold";
import { PillTabs } from "@/components/tabs";
import { Badge, Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/** What the list of organisations shows (with more than one organisation): everything, or one kind. */
export type LearningKind = "all" | "courses" | "live" | "mentoring";
export const LEARNING_KINDS: readonly LearningKind[] = ["all", "courses", "live", "mentoring"];

const courseHref = (c: MyCourse) => {
  const next = c.nextStep?.learningObjectId ?? c.nextLearningObjectId;
  return next ? `/learn/${c.course.id}/${next}` : `/courses/${c.course.id}`;
};

/** Whether an organisation has anything of the kind shown. */
export function hasKind(o: MyLearningOrganisation, kind: LearningKind) {
  const courses = o.courses.filter((c) => c.state !== "archived").length > 0;
  if (kind === "courses") return courses;
  if (kind === "live") return o.live.length > 0;
  if (kind === "mentoring") return o.mentoring.length > 0;
  return courses || o.live.length > 0 || o.mentoring.length > 0 || o.certificates > 0;
}

/** The row of kinds above the organisations (filters above long lists). */
export function LearningKindFilter({ value, onChange }: { value: LearningKind; onChange: (k: LearningKind) => void }) {
  const { t } = useI18n();
  return (
    <PillTabs
      label={t("learn.everywhere.filter.label")}
      value={value}
      onChange={onChange}
      tabs={LEARNING_KINDS.map((id) => ({ id, label: t(`learn.everywhere.filter.${id}`) }))}
    />
  );
}

function Row({
  title,
  meta,
  action,
  disabled,
  onOpen,
  testId,
}: {
  title: string;
  meta: string;
  action: string;
  disabled: boolean;
  onOpen: () => void;
  testId?: string;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 py-3" data-testid={testId}>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{title}</p>
        <p className="text-xs text-slate-500">{meta}</p>
      </div>
      <Button variant="secondary" disabled={disabled} onClick={onOpen}>
        {action}
      </Button>
    </li>
  );
}

/**
 * One organisation of "My learning" as a folded line: its courses, live sessions and mentoring
 * inside (only the kind chosen above), the consent to its offers and its certificates.
 */
export function LearningOrganisationFold({
  org,
  kind,
  defaultOpen,
  busy,
  onOpen,
  onConsent,
}: {
  org: MyLearningOrganisation;
  kind: LearningKind;
  defaultOpen: boolean;
  busy: boolean;
  onOpen: (key: string, to: string) => void;
  onConsent: (consent: boolean) => void;
}) {
  const { t, dateTime } = useI18n();
  const o = org;
  const courses = kind === "all" || kind === "courses" ? o.courses.filter((c) => c.state !== "archived") : [];
  const live = kind === "all" || kind === "live" ? o.live : [];
  const mentoring = kind === "all" || kind === "mentoring" ? o.mentoring : [];
  return (
    <Fold
      testId={`learning-${o.slug}`}
      defaultOpen={defaultOpen}
      title={o.name}
      meta={[
        t("learn.everywhere.courseCount", { count: o.courses.filter((c) => c.state !== "archived").length }),
        o.live.length > 0 && t("learn.everywhere.liveCount", { count: o.live.length }),
        o.mentoring.length > 0 && t("learn.everywhere.mentoringCount", { count: o.mentoring.length }),
      ]
        .filter(Boolean)
        .join(" · ")}
      aside={o.current ? <Badge tone="brand">{t("learn.everywhere.current")}</Badge> : undefined}
    >
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {courses.map((c) => (
          <Row
            key={c.course.id}
            title={c.course.title}
            meta={
              c.state === "done"
                ? t("learn.everywhere.done")
                : t("learn.everywhere.percent", { percent: Math.round(c.percent) })
            }
            action={c.state === "done" ? t("learn.everywhere.open") : t("learn.everywhere.continue")}
            disabled={busy}
            onOpen={() => onOpen(c.course.id, courseHref(c))}
          />
        ))}
        {live.map((s) => (
          <Row
            key={s.id}
            testId="learning-live"
            title={s.title}
            meta={
              s.status === "live"
                ? t("learn.everywhere.liveNow")
                : t("learn.everywhere.liveAt", { date: dateTime(s.scheduledStart) })
            }
            action={t("learn.everywhere.open")}
            disabled={busy}
            onOpen={() => onOpen(s.id, `/live/${s.id}`)}
          />
        ))}
        {mentoring.map((m) => (
          <Row
            key={m.id}
            testId="learning-mentoring"
            title={m.title || t("learn.everywhere.mentoringWith", { mentor: m.mentor })}
            meta={
              m.sessionsLeft === null
                ? t("learn.everywhere.mentoring")
                : t("learn.everywhere.sessionsLeft", { count: m.sessionsLeft })
            }
            action={t("learn.everywhere.open")}
            disabled={busy}
            onOpen={() => onOpen(m.id, `/mentoring/${m.id}`)}
          />
        ))}
      </ul>
      <label className="flex items-center gap-2 text-xs text-slate-500" data-testid={`contact-${o.slug}`}>
        <input type="checkbox" checked={o.contactConsent} onChange={(e) => onConsent(e.target.checked)} />
        {t("consents.texts.organisation_offers", { organisation: o.name })}
      </label>
      {o.certificates > 0 && (
        <button
          type="button"
          className="text-sm text-brand-600 hover:underline"
          disabled={busy}
          onClick={() => onOpen(`${o.slug}:certificates`, "/home")}
        >
          {t("learn.everywhere.certificates", { count: o.certificates })}
        </button>
      )}
    </Fold>
  );
}
