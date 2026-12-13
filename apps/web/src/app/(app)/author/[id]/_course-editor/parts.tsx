"use client";

/** The course editor's parts: the header, the overview, the content tab and a programme's page. */

import { ProgramEditor } from "@/components/programs";
import { PolicyAcknowledgements } from "@/components/policies";
import { CourseVersions } from "@/components/course-versions";
import { PublishButton } from "@/components/author/publish-button";
import Link from "next/link";
import { type CourseDetail, type CourseSummary } from "@academy/contracts";
import { CourseFilesEditor } from "@/components/course-files";
import { SkillGraphEditor } from "@/components/skill-graph";
import { CourseOverview } from "@/components/course-overview";
import { PillTabs } from "@/components/tabs";
import { CourseStructure } from "@/components/author/course-structure";
import { CourseDescription } from "@/components/author/course-description";
import { CourseTitleButton } from "@/components/author/course-title";
import { FormDialog } from "@/components/form-dialog";
import { Fold, Folds } from "@/components/fold";
import { Badge, Button, buttonClass, ErrorText } from "@/components/ui";
import { AiDraftNotice } from "@/components/knowledge/course-sources";
import { CourseFreshnessNotice, LessonFreshness } from "@/components/knowledge/lesson-freshness";
import { CourseAudience } from "@/components/knowledge/course-audience";
import { type MessageKey } from "@/lib/i18n";
import { type Derived } from "./common";
import type { CourseEditorState } from "./use-course-editor";
import { LessonDialogBody } from "./lesson-dialog";
import { LearningObjectForm } from "../_learning-object/form";

/** The course's title, state and actions. */
export function EditorHeader({ e, d }: { e: CourseEditorState; d: Derived }) {
  const { setCourse, setError, session, t, freshness } = e;
  const { loCount, course } = d;
  const merge = (c: CourseSummary) => setCourse((prev) => (prev ? { ...prev, ...c } : prev));
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">
              {course.title}
            </h1>
            <Badge tone={course.status === "published" ? "green" : "amber"}>
              {t(`common.status.${course.status}` as MessageKey)}
            </Badge>
            {course.aiGenerated && <Badge tone="amber">{t("common.aiDrafted")}</Badge>}
            {session && <CourseTitleButton token={session.token} course={course} onChange={merge} />}
          </div>
          {session && <CourseDescription token={session.token} course={course} onChange={merge} />}
          {/* An AI draft's three notes folded into one line (the header stays short). */}
          {course.aiGenerated && (
            <div className="mt-3 max-w-2xl">
              <Fold
                tone="muted"
                title={t("author.editor.aiDraftTitle")}
                meta={
                  freshness.alerts.length
                    ? t("author.editor.needsAttention", {
                        count: new Set(freshness.alerts.map((a) => a.learningObjectId)).size,
                      })
                    : undefined
                }
                defaultOpen={freshness.alerts.length > 0 || freshness.revisions.length > 0}
              >
                <AiDraftNotice />
                <CourseFreshnessNotice freshness={freshness} />
                {session && <CourseAudience token={session.token} courseId={course.id} />}
              </Fold>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {course.status === "published" && (
            <Link href={`/analytics/${course.id}`} className={buttonClass("secondary")}>
              {t("author.editor.insights")}
            </Link>
          )}
          <Link
            href={`/courses/${course.id}`}
            className={buttonClass("secondary")}
            title={course.status === "published" ? undefined : t("author.editor.tryAsLearnerHint")}
          >
            {course.status === "published" ? t("author.editor.viewAsLearner") : t("author.editor.tryAsLearner")}
          </Link>
          {session && (
            <PublishButton
              token={session.token}
              course={course}
              versions
              blockedHint={loCount === 0 ? t("author.editor.addContentFirst") : undefined}
              onChange={setCourse}
              onError={setError}
            />
          )}
        </div>
      </div>
    </>
  );
}

/** The overview tab. */
export function OverviewTab({ e, d }: { e: CourseEditorState; d: Derived }) {
  const { setCourse, tab, setTab, session } = e;
  const { course } = d;
  return (
    <>
      {tab === "overview" && (
        <div className="space-y-6">
          <CourseOverview course={course} onChange={setCourse} onTab={setTab} />
          <Folds>
            {session && <CourseVersions token={session.token} course={course} />}
            {session && course.modules.some((m) => m.learningObjects.some((lo) => lo.type === "policy")) && (
              <PolicyAcknowledgements token={session.token} courseId={course.id} />
            )}
          </Folds>
        </div>
      )}
    </>
  );
}

/** The content tab: structure, files and the graph. */
export function ContentTab({ e, d }: { e: CourseEditorState; d: Derived }) {
  const {
    skills,
    setError,
    videoVersion,
    setAdding,
    editing,
    setEditing,
    contentPart,
    setContentPart,
    tab,
    setSourcesVersion,
    sources,
    load,
    addModulePrompt,
    session,
    t,
    freshness,
    reloadFreshness,
  } = e;
  const { editingLesson, addingTo, course } = d;
  return (
    <>
      {tab === "content" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PillTabs
              tabs={[
                { id: "structure" as const, label: t("author.editor.parts.structure"), count: course.modules.length },
                { id: "files" as const, label: t("author.editor.parts.files") },
                { id: "graph" as const, label: t("author.editor.parts.graph") },
              ]}
              value={contentPart}
              onChange={setContentPart}
              label={t("author.editor.parts.structure")}
            />
            {contentPart === "structure" && (
              <Button variant="secondary" onClick={() => void addModulePrompt()}>
                + {t("author.editor.addModule")}
              </Button>
            )}
          </div>
          {contentPart === "files" && <CourseFilesEditor courseId={course.id} />}
          {contentPart === "graph" && <SkillGraphEditor course={course} />}
          {contentPart === "structure" && (
            <CourseStructure
              course={course}
              session={session}
              skills={skills}
              freshness={freshness}
              onEdit={setEditing}
              onAdd={setAdding}
              onLessonDeleted={(lessonId) => editing === lessonId && setEditing(null)}
              onChanged={load}
              onError={setError}
            />
          )}
          {course.modules.length === 0 && contentPart === "structure" && (
            <p className="text-sm text-slate-500">{t("author.editor.noModules")}</p>
          )}

          {/* A lesson is edited in a large window: its content, its video and its sources as parts. */}
          {editingLesson && (
            <FormDialog open onClose={() => setEditing(null)} size="xl" title={editingLesson.lo.title}>
              <LessonDialogBody
                lo={editingLesson.lo}
                module={editingLesson.module}
                skills={skills}
                videoVersion={videoVersion}
                sources={sources.get(editingLesson.lo.id)}
                freshness={
                  session && (
                    <LessonFreshness
                      token={session.token}
                      courseId={course.id}
                      lessonId={editingLesson.lo.id}
                      alerts={freshness.alerts.filter((a) => a.learningObjectId === editingLesson.lo.id)}
                      revision={freshness.revisions.find((r) => r.learningObjectId === editingLesson.lo.id)}
                      onChanged={(lessonChanged) => {
                        reloadFreshness();
                        setSourcesVersion((v) => v + 1);
                        if (lessonChanged) load();
                      }}
                    />
                  )
                }
                onSaved={() => {
                  setEditing(null);
                  load();
                }}
                onChanged={load}
              />
            </FormDialog>
          )}
          {addingTo && (
            <FormDialog
              open
              onClose={() => setAdding(null)}
              size="xl"
              title={t("author.editor.newLessonIn", { module: addingTo.title })}
            >
              <LearningObjectForm
                module={addingTo}
                skills={skills}
                onDone={() => {
                  setAdding(null);
                  load();
                }}
              />
            </FormDialog>
          )}
        </div>
      )}
    </>
  );
}

/** A programme's page (ADR 0042): blocks of courses instead of modules. */
export function ProgramView({ e, course }: { e: CourseEditorState; course: CourseDetail }) {
  const { setCourse, error, setError, session, t } = e;
  if (!session) return null;
  return (
    <div className="space-y-6">
      <Link href="/author" className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
        {t("author.editor.allCourses")}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight text-brand-600 sm:text-3xl">
            {course.title}
          </h1>
          <Badge tone="brand">{t("author.programs.badge")}</Badge>
          <Badge tone={course.status === "published" ? "green" : "amber"}>
            {t(`common.status.${course.status}` as MessageKey)}
          </Badge>
        </div>
        <PublishButton token={session.token} course={course} onChange={setCourse} onError={setError} />
      </div>
      <ErrorText error={error} />
      <ProgramEditor token={session.token} programId={course.id} />
    </div>
  );
}
