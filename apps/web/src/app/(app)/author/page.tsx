"use client";

import { NewProgram } from "@/components/programs";
import { GradingQueue } from "@/components/author/grading-queue";
import { ArchivedCourses } from "@/components/author/archived-courses";
import { QuestionBanksPanel } from "@/components/question-banks";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { CourseSummary } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { CourseCard } from "@/components/course-card";
import { Badge, Button, Field, Input, PageHeading, Select, Textarea } from "@/components/ui";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { ListToolbar, matches } from "@/components/summary-list";
import { TabBar, useTab } from "@/components/tabs";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** The page's parts (#courses, #grading, #banks, #archive): one shown at a time instead of a side column of tools. */
const PARTS = ["courses", "grading", "banks", "archive"] as const;
type Filter = "" | "draft" | "published" | "deactivated" | "program" | "outdated";

/** A part's name in the tab row; the archive's lives with the course's way out (ADR 0566). */
const partLabel = (id: (typeof PARTS)[number], t: ReturnType<typeof useI18n>["t"]) =>
  id === "archive" ? t("courseLifecycle.archiveTab.label") : t(`author.list.parts.${id}`);

/** The parts beside the course list: hand-ins to grade, question banks, archived courses. */
function OtherPart({
  part,
  token,
  onRestored,
}: {
  part: (typeof PARTS)[number];
  token: string;
  onRestored: () => void;
}) {
  if (part === "grading") return <GradingQueue token={token} />;
  if (part === "banks") return <QuestionBanksPanel token={token} />;
  if (part === "archive") return <ArchivedCourses token={token} onRestored={onRestored} />;
  return null;
}

/** Whether a course passes the "Show" filter. */
function passes(c: CourseSummary, filter: Filter, outdated: Map<string, number>): boolean {
  if (!filter) return true;
  if (filter === "program") return c.kind === "program";
  if (filter === "outdated") return outdated.has(c.id);
  if (filter === "deactivated") return !!c.deactivatedAt;
  return c.status === filter;
}

/** The badges on a course's card in the list, or nothing when it has none. */
function courseTags(
  c: CourseSummary,
  outdated: Map<string, number>,
  { t, number }: Pick<ReturnType<typeof useI18n>, "t" | "number">,
): ReactNode {
  const any =
    c.kind === "program" ||
    !!c.deactivatedAt ||
    c.access === "restricted" ||
    c.listedPublicly ||
    c.priceCents !== null ||
    c.aiGenerated;
  if (!any) return false;
  return (
    <>
      {c.kind === "program" && <Badge tone="brand">{t("author.programs.badge")}</Badge>}
      {c.deactivatedAt && <Badge tone="amber">{t("courseLifecycle.meta.deactivated")}</Badge>}
      {outdated.has(c.id) && (
        <Badge tone="amber">{t("knowledge.freshness.badge", { count: outdated.get(c.id)! })}</Badge>
      )}
      {c.aiGenerated && <Badge tone="amber">{t("common.aiDrafted")}</Badge>}
      {c.access === "restricted" && <Badge>{t("author.list.restricted")}</Badge>}
      {c.listedPublicly && <Badge tone="brand">{t("author.list.public")}</Badge>}
      {c.priceCents !== null && (
        <Badge tone="green">
          {number(c.priceCents / 100, { style: "currency", currency: c.currency.toUpperCase() })}
        </Badge>
      )}
    </>
  );
}

export default function AuthorPage() {
  const { session } = useAuth();
  const { t, number } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [part, setPart] = useTab(PARTS);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("");
  const newCourse = useDialog();
  const newProgram = useDialog();
  // Courses drafted from knowledge whose sources changed since (ADR 0019), by course.
  const [outdated, setOutdated] = useState<Map<string, number>>(new Map());

  const load = useCallback(() => {
    if (!session) return;
    api
      .listCourses(session.token)
      .then((r) => setCourses(r.courses))
      .catch((e) => setError(errorText(e)));
    api.companyKnowledge.outdatedCourses(session.token).then(
      (r) => setOutdated(new Map(r.courses.map((c) => [c.courseId, c.lessons]))),
      () => {},
    );
  }, [session, errorText]);
  useEffect(() => {
    if (!session) return;
    if (!can(session.user, "teach")) {
      router.replace("/home");
      return;
    }
    load();
  }, [session, router, load]);

  async function create() {
    if (!session) return false;
    setError(null);
    try {
      const { course } = await api.createCourse(session.token, { title, summary });
      router.push(`/author/${course.id}`);
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  const shown = (courses ?? []).filter((c) => matches(search, c.title, c.summary) && passes(c, filter, outdated));

  return (
    <div className="space-y-6">
      <PageHeading
        title={t("author.list.title")}
        intro={t("author.list.subtitle")}
        actions={
          <>
            <Button onClick={() => (setError(null), newCourse.show())}>{t("author.list.newCourse")}</Button>
            <Button variant="secondary" onClick={() => newProgram.show()}>
              {t("author.programs.new")}
            </Button>
          </>
        }
      />
      <TabBar
        tabs={PARTS.map((id) => ({ id, label: partLabel(id, t) }))}
        value={part}
        onChange={setPart}
        label={t("author.list.title")}
      />

      {part === "courses" && (
        <section className="space-y-4">
          {courses && courses.length > 0 && (
            <ListToolbar
              search={search}
              onSearch={setSearch}
              count={courses.length}
              shown={shown.length}
              filters={
                <Select
                  value={filter}
                  onChange={(e) => setFilter(e.target.value as Filter)}
                  aria-label={t("author.list.filter")}
                  className="!w-auto"
                >
                  <option value="">{t("author.list.filters.all")}</option>
                  <option value="draft">{t("common.status.draft")}</option>
                  <option value="published">{t("common.status.published")}</option>
                  <option value="deactivated">{t("courseLifecycle.meta.deactivated")}</option>
                  <option value="program">{t("author.programs.badge")}</option>
                  {outdated.size > 0 && <option value="outdated">{t("author.list.filters.outdated")}</option>}
                </Select>
              }
            />
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((c) => (
              <CourseCard
                key={c.id}
                course={c}
                href={`/author/${c.id}`}
                tags={courseTags(c, outdated, { t, number })}
              />
            ))}
          </div>
          {courses === null && !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>}
          {courses?.length === 0 && <p className="text-sm text-slate-500">{t("author.list.empty")}</p>}
          {courses && courses.length > 0 && shown.length === 0 && (
            <p className="text-sm text-slate-500">{t("admin.people.noMatch")}</p>
          )}
        </section>
      )}
      {part !== "courses" && session && <OtherPart part={part} token={session.token} onRestored={load} />}

      {/* New course and new programme in windows; saving opens the new one. */}
      <FormDialog
        {...newCourse.props}
        title={t("author.list.newCourse")}
        onSubmit={create}
        submitLabel={t("author.list.create")}
        error={error}
        dirty={!!title.trim() || !!summary.trim()}
      >
        <Field label={t("author.list.courseTitle")}>
          <Input
            required
            minLength={2}
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("author.list.courseTitlePlaceholder")}
          />
        </Field>
        <Field label={t("author.list.summary")}>
          <Textarea
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={t("author.list.summaryPlaceholder")}
          />
        </Field>
      </FormDialog>
      <FormDialog {...newProgram.props} title={t("author.programs.new")}>
        {session && <NewProgram token={session.token} />}
      </FormDialog>
    </div>
  );
}
