"use client";
/**
 * The lesson room's header: back to the course, the lesson's title, reporting what is shown, the lesson's facts,
 * the offline state, editing, full screen, the side panel button and the way out. Its own part so the room keeps
 * the state.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import type { useRouter } from "next/navigation";
import type { CourseDetail, LearningObject } from "@academy/contracts";
import { can, type useAuth } from "@/lib/auth";
import { ReportButton } from "@/components/report-content";
import { BarButton, Icon, Pill, type useMonitorFullscreen } from "@/components/live-room/shell";
import { useI18n } from "@/lib/i18n";

/** The header bar of the lesson room. */
export function RoomHeader({
  lo,
  course,
  courseId,
  guest,
  video,
  minutes,
  position,
  isDone,
  online,
  pending,
  session,
  router,
  monitorFull,
  toggleMonitor,
  sidebar,
  setSidebar,
  simple,
  setSimple,
  leave,
}: {
  lo: LearningObject;
  course: CourseDetail;
  courseId: string;
  guest: boolean;
  video: string | null;
  minutes: string | null;
  position: string;
  isDone: boolean;
  online: boolean;
  pending: number;
  session: ReturnType<typeof useAuth>["session"];
  router: ReturnType<typeof useRouter>;
  monitorFull: ReturnType<typeof useMonitorFullscreen>[0];
  toggleMonitor: ReturnType<typeof useMonitorFullscreen>[1];
  sidebar: boolean;
  setSidebar: (open: boolean) => void;
  /** The learner's simple view, without the course's look (ADR 0600). */
  simple: boolean;
  setSimple: (on: boolean) => void;
  leave: ReactNode;
}) {
  const { t, maybe } = useI18n();
  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-course-head-line bg-course-head px-3 text-course-head-fg sm:px-5">
      <Link
        href={`/courses/${courseId}`}
        aria-label={t("learn.room.toCourse")}
        title={t("learn.room.toCourse")}
        className="grid size-9 shrink-0 place-items-center rounded-lg bg-teal-500 text-sm font-bold text-course-on-accent"
      >
        A
      </Link>
      <div className="flex min-w-0 flex-col leading-tight">
        <h1 className="truncate text-sm font-semibold">{lo.title}</h1>
        <span className="truncate text-xs text-course-head-muted">
          {t("learn.room.course", { course: course.title })}
        </span>
      </div>
      {/* Report what is shown (ADR 0332): the video or the presentation of the lesson, else the lesson. */}
      {guest ? null : video ? (
        <ReportButton
          kind="video"
          id={video}
          label={lo.title}
          className="shrink-0 text-xs text-course-head-muted hover:underline"
        />
      ) : lo.type === "presentation" && typeof lo.content.presentationId === "string" ? (
        <ReportButton
          kind="presentation"
          id={lo.content.presentationId}
          label={lo.title}
          className="shrink-0 text-xs text-course-head-muted hover:underline"
        />
      ) : (
        <ReportButton
          kind="lesson"
          id={lo.id}
          label={lo.title}
          className="shrink-0 text-xs text-course-head-muted hover:underline"
        />
      )}
      <div className="hidden items-center gap-2 lg:flex">
        <Pill tone="teal">{maybe(`common.types.${lo.type}`) ?? lo.type.replace("_", " ")}</Pill>
        {minutes && <Pill>{minutes}</Pill>}
        <Pill>{position}</Pill>
        {isDone && (
          <Pill tone="teal">
            <Icon name="check" className="size-3.5" />
            {t("learn.completed")}
          </Pill>
        )}
      </div>
      {(!online || pending > 0) && (
        <span
          role="status"
          title={
            !online
              ? pending
                ? t("learn.sync.offlinePending", { count: pending })
                : t("learn.sync.offline")
              : undefined
          }
        >
          <Pill tone={online ? "teal" : "warn"}>
            {online ? t("learn.sync.syncing", { count: pending }) : t("learn.room.offline")}
          </Pill>
        </span>
      )}
      <div className="flex-1" />
      {session && can(session.user, "teach") && (
        <BarButton icon="pen" label={t("course.edit")} onClick={() => router.push(`/author/${courseId}#content`)} />
      )}
      {toggleMonitor && (
        <BarButton
          icon={monitorFull ? "fullscreenExit" : "fullscreen"}
          label={monitorFull ? t("live.stage.exitFullscreen") : t("live.shell.fullscreen")}
          onClick={toggleMonitor}
          active={monitorFull}
        />
      )}
      <BarButton
        icon="sliders"
        label={t(simple ? "courseDesign.simple.off" : "courseDesign.simple.on")}
        onClick={() => setSimple(!simple)}
        active={simple}
      />
      <BarButton
        icon="sidebar"
        label={t("learn.room.sidebar")}
        onClick={() => setSidebar(!sidebar)}
        active={sidebar}
        controls="learn-side"
        expanded={sidebar}
      />
      {leave}
    </header>
  );
}
