"use client";

// The lesson room's side panel: which tabs it has, and what each tab shows (outline, transcript target, notes,
// questions, AI assistant, live tutor, info).
import type { ReactNode, RefObject } from "react";
import type { CourseDetail, CourseProgress, LiveTutorState } from "@academy/contracts";
import { AskQuestion } from "@/components/ask-question";
import { LessonNotes } from "@/components/learner-notes";
import { LessonInfo, LessonOutline } from "@/components/lesson-layout";
import { LiveBlockedNote } from "@/components/live-provider-approvals";
import { LiveTutorPanel } from "@/components/live-tutor";
import type { SideTab } from "@/components/live-room/shell";
import { LmsLinkCode } from "@/components/lms-link-code";
import { MascotStill } from "@/components/mascot";
import { MentorPanel } from "@/components/mentor-panel";
import type { coursePath } from "@/lib/course-path";
import type { useFeatures } from "@/lib/features";
import type { I18n } from "@/lib/i18n";

/** A lesson of the room's path. */
type Lesson = NonNullable<ReturnType<typeof coursePath>["lo"]>;

/** Which optional side tabs the room has: transcript (a video), notes and questions (not a guest), AI, tutor. */
export interface TabsOn {
  video: boolean;
  guest: boolean;
  features: ReturnType<typeof useFeatures>;
  tutor: LiveTutorState | null;
}

/** The side panel's tabs: course, then the optional ones, then info. */
export function sideTabsOf(t: I18n["t"], on: TabsOn): SideTab[] {
  return [
    { id: "course", label: t("learn.outline"), short: t("learn.room.short.course"), icon: "list" },
    ...(on.video
      ? [
          {
            id: "transcript",
            label: t("learn.panel.transcript"),
            short: t("learn.room.short.transcript"),
            icon: "transcript",
          } satisfies SideTab,
        ]
      : []),
    // A person from a foreign LMS has the course only: no notes, no questions to the trainer.
    ...(on.guest
      ? []
      : [
          {
            id: "notes",
            label: t("learn.notes.title"),
            short: t("learn.panel.notes"),
            icon: "notes",
          } satisfies SideTab,
          {
            id: "ask",
            label: t("learn.ask.title"),
            short: t("learn.room.short.ask"),
            icon: "question",
          } satisfies SideTab,
        ]),
    ...(on.features?.aiCompanion
      ? [
          {
            id: "mentor",
            label: t("learn.panel.mentor"),
            short: t("learn.room.short.mentor"),
            icon: "sparkle",
            face: <MascotStill slot="role.courses.portrait" size={20} className="rounded-full" />,
          } satisfies SideTab,
        ]
      : []),
    ...(on.tutor?.available
      ? [
          {
            id: "tutor",
            label: t("learn.panel.tutor"),
            short: t("learn.room.short.tutor"),
            icon: "mic",
          } satisfies SideTab,
        ]
      : []),
    { id: "info", label: t("learn.room.info"), short: t("learn.room.short.info"), icon: "info" },
  ];
}

/** What the side tabs show: the lesson and its course, where the learner is, the tutor, the transcript target. */
export interface TabContentOf {
  course: CourseDetail;
  progress: CourseProgress;
  lo: Lesson;
  courseModule: CourseDetail["modules"][number] | undefined;
  courseId: string;
  loId: string;
  base: "/learn" | "/lms";
  guest: boolean;
  done: Set<string>;
  index: number;
  count: number;
  doneCount: number;
  here: () => { slide?: number; positionMs?: number };
  slide: number | null;
  positionRef: RefObject<number | undefined>;
  tutor: LiveTutorState | null;
  reloadTutor: () => void;
  setTranscriptEl: (el: HTMLDivElement | null) => void;
}

/** Each side tab's content by its id; a guest's info tab also links the learning platform to an account. */
export function tabContentOf(of: TabContentOf) {
  const { course, progress, lo, courseModule, courseId, loId, base, guest, done, index, count, doneCount } = of;
  const { here, slide, positionRef, tutor, reloadTutor, setTranscriptEl } = of;
  const tabContent: Record<string, ReactNode> = {
    course: <LessonOutline course={course} currentId={loId} done={done} progress={progress} base={base} />,
    transcript: <div ref={setTranscriptEl} className="h-full" />,
    notes: (
      <div className="p-3">
        <LessonNotes key={`notes-${lo.id}`} courseId={courseId} learningObjectId={lo.id} where={here} />
      </div>
    ),
    ask: (
      <div className="p-3">
        <AskQuestion key={`ask-${lo.id}`} learningObjectId={lo.id} where={here} slide={slide} />
      </div>
    ),
    mentor: (
      <MentorPanel
        courseId={courseId}
        className="h-full"
        context={() => ({
          learningObjectId: lo.id,
          ...(lo.type === "video" && positionRef.current !== undefined
            ? { positionMs: Math.round(positionRef.current) }
            : {}),
        })}
      />
    ),
    tutor: tutor?.available ? (
      <div className="p-3">
        <LiveTutorPanel courseId={courseId} state={tutor} onEnded={reloadTutor} />
      </div>
    ) : tutor?.blocked ? (
      <div className="p-3">
        <LiveBlockedNote block={tutor.blocked} mode="live_tutor" />
      </div>
    ) : null,
    info: (
      <LessonInfo
        course={course}
        module={courseModule}
        lesson={lo}
        index={index}
        count={count}
        doneCount={doneCount}
        percent={progress.percentComplete}
      />
    ),
  };
  // A guest who has an Academy account links this learning platform to it themselves (ADR 0429, point 8).
  if (guest)
    tabContent.info = (
      <div className="space-y-6">
        {tabContent.info}
        <div className="px-4 pb-4">
          <LmsLinkCode />
        </div>
      </div>
    );
  return tabContent;
}
