"use client";

/** A lesson opened in the course editor's dialog. */

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { type CourseModule, type Skill } from "@academy/contracts";
import { VideoPanel } from "@/components/authoring";
import { PillTabs } from "@/components/tabs";
import { LessonSources } from "@/components/knowledge/course-sources";
import { useI18n } from "@/lib/i18n";

import { LearningObjectForm } from "../_learning-object/form";

/** A lesson's window: what it holds, its video (captions, transcripts, checkpoints) and its sources. */
export function LessonDialogBody({
  lo,
  module,
  skills,
  videoVersion,
  sources,
  freshness,
  onSaved,
  onChanged,
}: {
  lo: CourseModule["learningObjects"][number];
  module: CourseModule;
  skills: Skill[];
  videoVersion: number;
  sources: Parameters<typeof LessonSources>[0]["documents"] | undefined;
  freshness: ReactNode;
  onSaved: () => void;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [part, setPart] = useState<"content" | "video" | "sources">("content");
  const parts = [
    { id: "content" as const, label: t("author.editor.parts.content") },
    ...(lo.type === "video" ? [{ id: "video" as const, label: t("author.editor.parts.video") }] : []),
    { id: "sources" as const, label: t("author.editor.parts.sources") },
  ];
  return (
    <div className="space-y-4">
      <PillTabs tabs={parts} value={part} onChange={setPart} />
      {part === "content" && (
        <>
          <LearningObjectForm key={lo.id} module={module} item={lo} skills={skills} onDone={onSaved} />
          {lo.type === "presentation" && typeof lo.content.presentationId === "string" && (
            <Link
              href={`/presentations/${lo.content.presentationId}`}
              className="inline-block text-sm text-teal-700 underline dark:text-teal-300"
            >
              {t("studio.presentations.picker.edit")}
            </Link>
          )}
          {lo.type === "diagram" && typeof lo.content.diagramId === "string" && (
            <Link
              href={`/diagrams/${lo.content.diagramId}`}
              className="inline-block text-sm text-teal-700 underline dark:text-teal-300"
            >
              {t("diagrams.picker.edit")}
            </Link>
          )}
          {lo.type === "whiteboard" && typeof lo.content.whiteboardId === "string" && (
            <Link
              href={`/whiteboard/${lo.content.whiteboardId}`}
              className="inline-block text-sm text-teal-700 underline dark:text-teal-300"
            >
              {t("whiteboard.picker.edit")}
            </Link>
          )}
        </>
      )}
      {part === "video" && <VideoPanel lo={lo} refreshKey={videoVersion} onChanged={onChanged} />}
      {part === "sources" && (
        <div className="space-y-3">
          {sources ? (
            <LessonSources documents={sources} />
          ) : (
            <p className="text-sm text-slate-500">{t("author.editor.noSources")}</p>
          )}
          {freshness}
        </div>
      )}
    </div>
  );
}
