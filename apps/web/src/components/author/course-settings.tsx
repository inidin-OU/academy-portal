"use client";
// A course's settings in the editor: the side list of parts and the card of the part that is open.

import { useState, type Dispatch, type SetStateAction } from "react";
import type { CourseDetail } from "@academy/contracts";
import { COURSE_SETTINGS, courseSettingsItems } from "@/components/author/settings-nav";
import { useCourseSettingsState } from "@/components/author/settings-state";
import { CertificateTemplateEditor } from "@/components/certificate-template";
import { Cmi5ExportCard } from "@/components/cmi5-export";
import { CourseAccess } from "@/components/course-access";
import { CourseLifecycleCard } from "@/components/author/course-lifecycle";
import { CourseDownloadsCard } from "@/components/course-downloads-card";
import { CourseKitCard } from "@/components/course-kit";
import { CourseLanguageCard } from "@/components/course-language";
import { CourseDesignCard } from "@/components/author/course-design-card";
import { useDesignName } from "@/components/presentations/design-preview";
import { CourseMaterialCard } from "@/components/course-material";
import { CourseTranslateCard } from "@/components/course-translation";
import { LiveTutorSettingsCard } from "@/components/live-tutor";
import { LmsFunctionsCard } from "@/components/lms-functions";
import { SideNav, useSubTab } from "@/components/tabs";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/**
 * The course editor's Settings tab: the parts as a list on the side (a row of tabs on a phone), kept
 * in the address (#settings/access), each with its state in one line; one part shown at a time.
 */
export function CourseSettings({
  course,
  setCourse,
}: {
  course: CourseDetail;
  setCourse: Dispatch<SetStateAction<CourseDetail | null>>;
}) {
  const { t, number } = useI18n();
  const { session } = useAuth();
  const token = session?.token ?? null;
  const [settings, setSettings] = useSubTab(COURSE_SETTINGS);
  const designName = useDesignName();
  const [materialKey, setMaterialKey] = useState(0);
  // Read again when another part opens or the material changes, so a change made in a card shows.
  const state = useCourseSettingsState(token, course.id, `${settings}-${materialKey}`);
  return (
    <SideNav
      items={courseSettingsItems(course, { t, number }, state, designName)}
      value={settings}
      onChange={setSettings}
      label={t("author.editor.tabs.settings")}
    >
      <div className="space-y-6">
        {settings === "access" && (
          <CourseAccess course={course} onChanged={(c) => setCourse((prev) => (prev ? { ...prev, ...c } : prev))} />
        )}
        {settings === "design" && (
          <CourseDesignCard
            courseId={course.id}
            view={course.design}
            onChanged={(design) => setCourse((prev) => (prev ? { ...prev, design } : prev))}
          />
        )}
        {settings === "material" && token && (
          <>
            <CourseMaterialCard
              key={`material-${materialKey}`}
              token={token}
              courseId={course.id}
              priceCents={course.priceCents}
              currency={course.currency}
              onChanged={() => setMaterialKey((n) => n + 1)}
            />
            <CourseKitCard key={`kit-${materialKey}`} token={token} courseId={course.id} shipping />
          </>
        )}
        {settings === "certificate" && token && <CertificateTemplateEditor token={token} courseId={course.id} />}
        {settings === "translate" && <CourseTranslateCard courseId={course.id} />}
        {settings === "tutor" && <LiveTutorSettingsCard courseId={course.id} />}
        {settings === "language" && (
          <CourseLanguageCard
            courseId={course.id}
            value={course.language}
            onChanged={(language) => setCourse((prev) => (prev ? { ...prev, language } : prev))}
          />
        )}
        {settings === "export" && token && (
          <>
            <Cmi5ExportCard token={token} course={course} />
            <LmsFunctionsCard token={token} courseId={course.id} />
            <CourseDownloadsCard token={token} courseId={course.id} />
          </>
        )}
        {settings === "status" && (
          <CourseLifecycleCard
            course={course}
            onChanged={(c) => setCourse((prev) => (prev ? { ...prev, ...c } : prev))}
          />
        )}
      </div>
    </SideNav>
  );
}
