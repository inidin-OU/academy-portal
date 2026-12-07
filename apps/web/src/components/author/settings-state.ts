"use client";

import { useEffect, useState } from "react";
import type { CourseMaterial, CourseTranslationView, LiveTutorSettings } from "@academy/contracts";
import { api, type Cmi5Export } from "@/lib/api";

/**
 * What the course settings' parts hold, read with the same requests their cards make. A part stays
 * `undefined` while it loads or when the person may not read it (the side list then names what the
 * part holds instead).
 */
export interface CourseSettingsState {
  material?: CourseMaterial | null;
  /** The course's own template, the organisation's, or the platform's standard one. */
  certificate?: "course" | "organisation" | "standard";
  translations?: CourseTranslationView[];
  tutor?: Pick<LiveTutorSettings, "connected" | "enabled" | "language">;
  exports?: Cmi5Export[];
  downloads?: { downloads: boolean | null; organisation: boolean };
}

const value = <T>(r: PromiseSettledResult<T>): T | undefined => (r.status === "fulfilled" ? r.value : undefined);

/** Which certificate the course gives: its own template, else the organisation's, else the standard. */
export function certificateOf(
  templates: { course: { id: string } | null }[],
  courseId: string,
): NonNullable<CourseSettingsState["certificate"]> {
  if (templates.some((x) => x.course?.id === courseId)) return "course";
  return templates.some((x) => x.course === null) ? "organisation" : "standard";
}

/**
 * Loads the state of the course settings' parts, again whenever `refresh` changes (another part was
 * opened, so a change made in a card shows).
 */
export function useCourseSettingsState(token: string | null, courseId: string, refresh: unknown): CourseSettingsState {
  const [state, setState] = useState<CourseSettingsState>({});
  useEffect(() => {
    if (!token) return;
    let live = true;
    void Promise.allSettled([
      api.kits(token).courseMaterial(courseId),
      api.certificateTemplates.list(token),
      api.courseTranslations(token, courseId),
      api.liveTutorSettings(token, courseId),
      api.cmi5Exports(token, courseId),
      api.courseDownloads(token, courseId),
    ]).then(([material, templates, translations, tutor, exports, downloads]) => {
      if (!live) return;
      const t = value(templates);
      setState({
        material: value(material)?.material,
        certificate: t ? certificateOf(t.templates, courseId) : undefined,
        translations: value(translations)?.translations,
        tutor: value(tutor)?.tutor,
        exports: value(exports)?.exports,
        downloads: value(downloads),
      });
    });
    return () => {
      live = false;
    };
  }, [token, courseId, refresh]);
  return state;
}
