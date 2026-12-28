"use client";
/**
 * The lesson room's footer: where the learner is, the arrows, the main button (mark done, next lesson or back to
 * the course), the side panel shortcuts and the playback settings. Its own part so the room keeps the state.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import type { CourseDetail, CourseProgress, LearningObject } from "@academy/contracts";
import { MascotStill } from "@/components/mascot";
import { ButtonGroup, Icon, RoundButton } from "@/components/live-room/shell";
import { useI18n } from "@/lib/i18n";

/** The footer bar of the lesson room; `arrows` come from the room's lesson arrows. */
export function RoomFooter({
  base,
  courseId,
  progress,
  courseModule,
  position,
  arrows,
  markable,
  isDone,
  next,
  markComplete,
  sidebar,
  sideTab,
  openTab,
  aiCompanion,
  video,
  showPlayback,
  setShowPlayback,
}: {
  base: string;
  courseId: string;
  progress: CourseProgress;
  courseModule: CourseDetail["modules"][number] | undefined;
  position: string;
  arrows: ReactNode;
  markable: boolean;
  isDone: boolean;
  next: LearningObject | undefined;
  markComplete: () => Promise<void>;
  sidebar: boolean;
  sideTab: string;
  openTab: (id: string) => void;
  aiCompanion: boolean | undefined;
  video: string | null;
  showPlayback: boolean;
  setShowPlayback: (show: boolean) => void;
}) {
  const { t } = useI18n();
  const pill =
    "inline-flex h-12 min-w-0 items-center justify-center gap-2 rounded-full px-5 text-sm font-bold transition max-sm:flex-1 max-sm:px-3";
  const primary =
    markable && !isDone ? (
      <button
        type="button"
        onClick={() => void markComplete()}
        className={`${pill} bg-teal-500 text-course-on-accent hover:bg-teal-600 hover:text-white`}
      >
        <Icon name="check" />
        <span className="truncate">{t("learn.markDone")}</span>
      </button>
    ) : next ? (
      <Link
        href={`${base}/${courseId}/${next.id}`}
        title={next.title}
        className={`${pill} bg-teal-500 text-course-on-accent hover:bg-teal-600 hover:text-white`}
      >
        <span className="truncate">{t("learn.room.nextLesson")}</span>
        <Icon name="forward" />
      </Link>
    ) : (
      <Link href={`/courses/${courseId}`} className={`${pill} bg-brand-600 text-white hover:bg-brand-700`}>
        <Icon name="list" />
        <span className="truncate">{t("learn.room.toCourse")}</span>
      </Link>
    );

  return (
    <footer className="flex shrink-0 items-center gap-3 border-t border-course-line bg-course-surface px-3 py-3 sm:flex-wrap sm:px-5">
      <div className="hidden w-64 min-w-0 flex-col leading-tight md:flex">
        <span className="truncate text-sm font-semibold">
          {position} · {t("learn.percentDone", { percent: progress.percentComplete })}
        </span>
        {courseModule && <span className="truncate text-xs text-course-muted">{courseModule.title}</span>}
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-center gap-2.5 sm:flex-wrap">
        {arrows}
        {primary}
        {/* On phones the side panel button in the header opens these. */}
        <div className="max-sm:hidden">
          <ButtonGroup label={t("learn.layout.panel")}>
            <RoundButton
              icon="notes"
              label={t("learn.notes.title")}
              tone={sidebar && sideTab === "notes" ? "active" : "default"}
              onClick={() => openTab("notes")}
              controls="learn-side"
            />
            <RoundButton
              icon="question"
              label={t("learn.ask.title")}
              tone={sidebar && sideTab === "ask" ? "active" : "default"}
              onClick={() => openTab("ask")}
              controls="learn-side"
            />
            {aiCompanion && (
              <RoundButton
                icon="sparkle"
                face={<MascotStill slot="role.courses.portrait" size={28} className="rounded-full" />}
                label={t("learn.panel.mentor")}
                tone={sidebar && sideTab === "mentor" ? "active" : "default"}
                onClick={() => openTab("mentor")}
                controls="learn-side"
              />
            )}
          </ButtonGroup>
        </div>
      </div>
      <div className="flex w-64 justify-end gap-1 max-md:w-auto">
        {video && (
          <button
            type="button"
            onClick={() => setShowPlayback(true)}
            aria-expanded={showPlayback}
            aria-controls="learn-playback"
            aria-label={t("learn.room.playback")}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-course-text-soft hover:bg-course-soft"
          >
            <Icon name="sliders" className="size-4.5" />
            <span className="hidden sm:inline">{t("learn.room.playback")}</span>
          </button>
        )}
      </div>
    </footer>
  );
}
