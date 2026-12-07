"use client";

/** The course editor's state: the course, its topics, tabs, freshness and sources, and adding a module. */

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { topics, type CourseDetail, type Skill } from "@academy/contracts";
import { useTopic } from "@/lib/realtime";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useSubTab, useTab } from "@/components/tabs";
import { useCourseSources } from "@/components/knowledge/course-sources";
import { useCourseFreshness } from "@/components/knowledge/lesson-freshness";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askText } from "@/components/dialogs";
import { CONTENT_PARTS, TABS } from "./common";

/** The course editor's hooks, in their original order. */
export function useCourseEditor() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [videoVersion, setVideoVersion] = useState(0);
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [contentPart, setContentPart] = useSubTab(CONTENT_PARTS);
  const [tab, setTab] = useTab(TABS);
  const { freshness, reload: reloadFreshness } = useCourseFreshness(
    session?.token ?? null,
    id,
    Boolean(course?.aiGenerated),
  );
  const [sourcesVersion, setSourcesVersion] = useState(0);
  const sources = useCourseSources(session?.token ?? null, id, Boolean(course?.aiGenerated), sourcesVersion);

  const load = useCallback(() => {
    if (!session) return;
    api
      .getCourse(session.token, id)
      .then((r) => setCourse(r.course))
      .catch((e) => setError(errorText(e)));
  }, [session, id, errorText]);
  useEffect(load, [load]);

  // Existing topics, suggested while typing; reloaded when the course's topics change.
  const tagsKey = course?.modules.flatMap((m) => m.learningObjects.flatMap((lo) => lo.skillTags)).join(",") ?? "";
  useEffect(() => {
    if (!session) return;
    api.skills(session.token).then(
      (r) => setSkills(r.skills),
      () => {},
    );
  }, [session, tagsKey]);

  // The media pipeline reports finished (or failed) videos on the course channel.
  useTopic(session ? topics.course(session.user.tenantId, id) : null, (data) => {
    const kind = (data as { kind?: string }).kind;
    if (kind === "video.ready" || kind === "video.failed") {
      setVideoVersion((v) => v + 1);
      load();
    }
    // Sources of lessons drafted from knowledge changed (ADR 0019).
    if (kind === "course.sources") reloadFreshness();
  });

  // A module's name is asked in the site's own small window (no forms in the outline).
  async function addModulePrompt() {
    if (!session) return;
    const title = (
      await askText(t("author.editor.newModule"), "", {
        title: t("author.editor.addModule"),
        confirm: t("author.editor.addModule"),
      })
    )?.trim();
    if (!title) return;
    setError(null);
    try {
      await api.addModule(session.token, id, title);
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return {
    course,
    setCourse,
    skills,
    setSkills,
    error,
    setError,
    videoVersion,
    setVideoVersion,
    adding,
    setAdding,
    editing,
    setEditing,
    contentPart,
    setContentPart,
    tab,
    setTab,
    sourcesVersion,
    setSourcesVersion,
    errorText,
    sources,
    load,
    tagsKey,
    addModulePrompt,
    id,
    session,
    t,
    freshness,
    reloadFreshness,
  };
}

export type CourseEditorState = ReturnType<typeof useCourseEditor>;
