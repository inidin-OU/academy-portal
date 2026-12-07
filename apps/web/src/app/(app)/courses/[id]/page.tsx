"use client";

// A course page: a programme's path, or a course's head, key numbers and parts (content, path, material, notes).
import { ReportButton } from "@/components/report-content";
import { ProgramPath } from "@/components/programs";
import Link from "next/link";
import { ModuleBranches } from "@/components/learning/branches";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { topics, type CourseDetail, type CourseProgress, type CoursePath } from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useTopic } from "@/lib/realtime";
import { Badge, ErrorText, buttonClass } from "@/components/ui";
import { PracticeRunner } from "@/components/course/practice-runner";
import { DiagnosticRunner } from "@/components/course/diagnostic-runner";
import { CourseStats } from "@/components/course/course-stats";
import { useFeatures } from "@/lib/features";
import { DueLabel } from "@/components/course-card";
import { PathPanel, SaveOfflineButton } from "@/components/adaptive";
import { useI18n, type I18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { PreviewBanner } from "@/components/preview-banner";
import { CourseNotes } from "@/components/learner-notes";
import { CourseHandouts } from "@/components/course-files";
import { CourseKitCard } from "@/components/course-kit";
import { CourseRatingCard, Stars } from "@/components/rating";
import { Fold, Folds } from "@/components/fold";
import { CourseAudioPlayer, CourseAudioSwitch } from "@/components/course-audio";
import { TabBar, useTab } from "@/components/tabs";
import { MoreText } from "@/components/more-text";

/** The course page's parts (#content, #path, #material, #notes): one shown at a time. */
const PARTS = ["content", "path", "material", "notes"] as const;

/** Where to continue: a way's lesson when only a choice is open (ADR 0559), else the main path's. */
const nextLessonOf = (onPath: string | null, progress: CourseProgress | null) =>
  onPath ?? progress?.nextStep?.learningObjectId ?? progress?.nextLearningObjectId ?? null;

/** A programme (ADR 0042): its title and summary, and its blocks as a path. */
function programElement(course: CourseDetail, token: string) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">{course.title}</h1>
        {course.summary && (
          <p className="mt-1 max-w-2xl whitespace-pre-line text-slate-600 dark:text-slate-400">{course.summary}</p>
        )}
      </div>
      <ProgramPath token={token} programId={course.id} />
    </div>
  );
}

/** What the course page's head shows: the course, the person, their progress and due date, and who is here. */
interface Head {
  course: CourseDetail;
  session: ReturnType<typeof useAuth>["session"];
  progress: CourseProgress | null;
  nextLesson: string | null;
  dueAt: string | null;
  members: ReturnType<typeof useTopic>["members"];
}

/** The head: title, AI mark and editing, summary, due date, rating, start or continue, and who is here now. */
function headElement(t: I18n["t"], { course, session, progress, nextLesson, dueAt, members }: Head) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{course.title}</h1>
          {course.aiGenerated && (
            <span title={t("common.aiDraftedHint")} data-testid="ai-drafted">
              <Badge tone="amber">{t("common.aiDrafted")}</Badge>
            </span>
          )}
          {session && can(session.user, "teach") && (
            <Link href={`/author/${course.id}#content`} className={buttonClass("secondary", "px-3 py-1.5 text-sm")}>
              {t("course.edit")}
            </Link>
          )}
        </div>
        {course.summary && (
          <MoreText text={course.summary} className="mt-1 max-w-2xl text-slate-600 dark:text-slate-400" />
        )}
        <div className="mt-1">
          <ReportButton kind="course" id={course.id} label={course.title} />
        </div>
        {dueAt && <DueLabel dueAt={dueAt} complete={(progress?.percentComplete ?? 0) >= 100} className="mt-2" />}
        <Stars average={course.ratingAverage} count={course.ratingCount} className="mt-2" />
        <div className="mt-4 flex flex-wrap gap-2">
          {progress && (
            <Link
              href={`/learn/${course.id}/${nextLesson ?? course.modules[0]?.learningObjects[0]?.id ?? ""}`}
              className={buttonClass()}
            >
              {progress.percentComplete === 0
                ? t("course.start")
                : nextLesson
                  ? t("course.continue")
                  : t("course.review")}
            </Link>
          )}
          {course.status === "published" && <SaveOfflineButton course={course} />}
        </div>
      </div>
      <div className="text-sm text-slate-500 sm:text-right" aria-live="polite">
        {members.length > 0 && (
          <>
            {t("course.hereNow", { count: members.length })}
            <div className="mt-1 flex -space-x-2 sm:justify-end">
              {members.slice(0, 6).map((m) => (
                <span
                  key={m.userId}
                  title={m.name}
                  className="flex size-7 items-center justify-center rounded-full border-2 border-white bg-brand-100 text-xs font-medium text-brand-700 dark:border-slate-950"
                >
                  {m.name.slice(0, 1).toUpperCase()}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** What the path tab needs: the progress, where the path is reported to, and whether practice is on. */
interface PathTab {
  progress: CourseProgress | null;
  onPath: (p: CoursePath) => void;
  practice: boolean;
}

/** The path tab: the learner's path, a diagnostic before the first lesson (where quizzes have skills), practice. */
function pathElement(course: CourseDetail, { progress, onPath, practice }: PathTab) {
  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <PathPanel courseId={course.id} onPath={onPath} />
      <div className="space-y-4">
        {progress?.percentComplete === 0 &&
          course.modules.some((m) => m.learningObjects.some((lo) => lo.type === "quiz" && lo.skillTags.length)) && (
            <DiagnosticRunner courseId={course.id} />
          )}
        {practice && <PracticeRunner courseId={course.id} />}
      </div>
    </div>
  );
}

/** A course: its head, key numbers and parts (content, path, material, notes) as tabs. */
export default function CoursePage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t, maybe } = useI18n();
  const features = useFeatures();
  const errorText = useErrorText();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [progress, setProgress] = useState<CourseProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The course detail has no due date; the learner's course list does.
  const [dueAt, setDueAt] = useState<string | null>(null);
  const [nextOnPath, setNextOnPath] = useState<string | null>(null);
  const nextLesson = nextLessonOf(nextOnPath, progress);
  const [part, setPart] = useTab(PARTS);
  const onPath = useCallback(
    (p: CoursePath) => setNextOnPath(p.items.find((i) => i.reason !== "optional")?.learningObjectId ?? null),
    [],
  );

  const load = useCallback(() => {
    if (!session) return;
    api
      .getCourse(session.token, id)
      .then((r) => setCourse(r.course))
      .catch((e) => setError(errorText(e)));
    api
      .courseProgress(session.token, id)
      .then((r) => setProgress(r.progress))
      .catch(() => {});
    api
      .listCourses(session.token)
      .then((r) => setDueAt(r.courses.find((c) => c.id === id)?.dueAt ?? null))
      .catch(() => {});
  }, [session, id, errorText]);
  useEffect(load, [load]);

  // Join the course channel only once the course is known to be visible to us.
  const topic = session && course ? topics.course(session.user.tenantId, course.id) : null;
  const { members } = useTopic(topic, (data) => (data as { kind?: string }).kind === "course.published" && load(), {
    presence: true,
  });

  if (error) return <ErrorText error={error} />;
  if (!course) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  // A programme (ADR 0042): its blocks as a path.
  if (course.kind === "program" && session) return programElement(course, session.token);

  const all = course.modules.flatMap((m) => m.learningObjects);
  const hasLessons = all.length > 0;
  const total = all.reduce((s, lo) => s + lo.durationSeconds, 0);
  const minutes = (seconds: number) => t("common.minutes", { count: Math.max(1, Math.round(seconds / 60)) });

  return (
    <div className="space-y-6">
      <Link href="/home" className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
        ← {t("course.back")}
      </Link>
      <PreviewBanner course={course} onReset={() => window.location.reload()} />
      {headElement(t, { course, session, progress, nextLesson, dueAt, members })}
      {/* The key numbers in one row (a page's summary first). */}
      <CourseStats
        lessons={all.length}
        seconds={total}
        percent={progress ? Math.round(progress.percentComplete) : null}
        rating={{ average: course.ratingAverage, count: course.ratingCount }}
      />
      <TabBar
        tabs={PARTS.filter((id) => id !== "path" || hasLessons).map((id) => ({ id, label: t(`course.parts.${id}`) }))}
        value={part === "path" && !hasLessons ? "content" : part}
        onChange={setPart}
        label={course.title}
      />
      {part === "content" && (
        <div className="space-y-4">
          <CourseRatingCard
            courseId={course.id}
            onRated={(r) => setCourse((c) => c && { ...c, ratingAverage: r.average, ratingCount: r.count })}
          />
          {/* Listening without a screen (ADR 0438): the course's audio versions, and the trainers' switch. */}
          <CourseAudioPlayer courseId={course.id} courseTitle={course.title} />
          <CourseAudioSwitch courseId={course.id} />
          {/* Each module one folded line; the one with the next lesson is open. */}
          <Folds>
            {course.modules.map((m, index) => {
              const done = m.learningObjects.filter((lo) =>
                progress?.completedLearningObjectIds.includes(lo.id),
              ).length;
              const here = m.learningObjects.some((lo) => lo.id === nextLesson);
              const length = m.learningObjects.reduce((sum, lo) => sum + lo.durationSeconds, 0);
              return (
                <Fold
                  key={m.id}
                  id={`module-${m.id}`}
                  defaultOpen={here || (index === 0 && !progress?.nextLearningObjectId)}
                  title={`${index + 1}. ${m.title}`}
                  meta={[
                    t("course.lessons", { count: m.learningObjects.length }),
                    length > 0 && minutes(length),
                    progress && t("course.doneCount", { done, count: m.learningObjects.length }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  aside={
                    m.learningObjects.length > 0 && done === m.learningObjects.length ? (
                      <Badge tone="green">{t("course.done")}</Badge>
                    ) : here ? (
                      <Badge tone="brand">{t("course.nextHere")}</Badge>
                    ) : undefined
                  }
                >
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {m.learningObjects.map((lo) => (
                      <li key={lo.id}>
                        <Link
                          href={`/learn/${course.id}/${lo.id}`}
                          className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                            <Badge tone="brand">{maybe(`common.types.${lo.type}`) ?? lo.type.replace("_", " ")}</Badge>
                            <span className="min-w-0 break-words">{lo.title}</span>
                            {progress?.completedLearningObjectIds.includes(lo.id) && (
                              <Badge tone="green">{t("course.done")}</Badge>
                            )}
                          </span>
                          <span className="shrink-0 text-slate-500">
                            {lo.durationSeconds > 0 && minutes(lo.durationSeconds)}
                          </span>
                        </Link>
                      </li>
                    ))}
                    {m.learningObjects.length === 0 && (
                      <li className="py-2.5 text-sm text-slate-500">{t("course.noContent")}</li>
                    )}
                  </ul>
                  <ModuleBranches course={course} moduleId={m.id} progress={progress} />
                </Fold>
              );
            })}
          </Folds>
        </div>
      )}
      {part === "path" && hasLessons && pathElement(course, { progress, onPath, practice: !!features?.practice })}
      {part === "material" && (
        <div className="space-y-4">
          <div className="peer space-y-4">
            {session && <CourseKitCard token={session.token} courseId={course.id} />}
            <CourseHandouts courseId={course.id} />
          </div>
          <p className="hidden text-sm text-slate-500 peer-empty:block">{t("course.noMaterial")}</p>
        </div>
      )}
      {part === "notes" && <CourseNotes courseId={course.id} />}
    </div>
  );
}
