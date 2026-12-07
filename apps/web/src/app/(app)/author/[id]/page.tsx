"use client";

import Link from "next/link";
import { TabBar } from "@/components/tabs";
import { CourseSettings } from "@/components/author/course-settings";
import { ErrorText } from "@/components/ui";
import { useCourseEditor } from "./_course-editor/use-course-editor";
import { ContentTab, EditorHeader, OverviewTab, ProgramView } from "./_course-editor/parts";
import { derive, TABS } from "./_course-editor/common";

export default function CourseEditorPage() {
  const e = useCourseEditor();
  const { adding, course, editing, error, session, setCourse, setTab, t, tab } = e;
  if (!course)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const d = derive(course, editing, adding);
  // A programme (ADR 0042) has blocks of courses instead of modules.
  if (course.kind === "program" && session) return <ProgramView e={e} course={course} />;

  return (
    <div className="space-y-6">
      <Link href="/author" className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">
        {t("author.editor.allCourses")}
      </Link>
      <EditorHeader e={e} d={d} />
      <ErrorText error={error} />
      <TabBar tabs={TABS.map((id) => ({ id, label: t(`author.editor.tabs.${id}`) }))} value={tab} onChange={setTab} />

      <OverviewTab e={e} d={d} />

      {tab === "settings" && <CourseSettings course={course} setCourse={setCourse} />}

      <ContentTab e={e} d={d} />
    </div>
  );
}
