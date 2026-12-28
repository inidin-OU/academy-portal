"use client";

// The learner's lesson room: one lesson of a course on the stage, the course's lessons and side panels around it,
// and the bar below to mark it done and move through the course (in a presentation slide by slide first). The
// stage, header, footer and leave button are parts in `lesson-room/`; the state and the actions stay here.

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { CourseDetail, CourseProgress } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { pendingCompletions } from "@/lib/offline";
import { useFeatures } from "@/lib/features";
import { useLiveTutor } from "@/components/live-tutor";
import { useI18n, type I18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { PreviewBanner } from "@/components/preview-banner";
import { useStoredState } from "@/components/lesson-layout";
import { readChoice, writeChoice } from "@/lib/device-storage";
import { coursePath, markableByHand } from "@/lib/course-path";
import { BranchBand, RoomOffers } from "@/components/learning/branches";
import { useLessonArrows } from "@/components/learning/lesson-arrows";
import { useCmi5Exit } from "@/components/cmi5-exit";
import { useOnline, usePendingWrites } from "@/components/offline-sync";
import { Overlay, RoomShell, SideTabs, useMonitorFullscreen } from "@/components/live-room/shell";
import { RoomFooter } from "./lesson-room/footer";
import { RoomHeader } from "./lesson-room/header";
import { LeaveButton } from "./lesson-room/leave";
import { LessonStage } from "./lesson-room/stage";
import { courseShown, roomLookStyle, useSimpleView } from "./course-look";
import { sideTabsOf, tabContentOf } from "./lesson-room/tabs";

/** Where a lesson starts: ?t= (from search results) wins over the saved resume position; ?slide= counts from 1. */
function startOf(search: URLSearchParams, progress: CourseProgress | null, loId: string) {
  const tParam = search.get("t");
  const startMs = tParam !== null ? Number(tParam) : progress?.positions[loId];
  const slideParam = Number(search.get("slide"));
  const startSlide = slideParam >= 1 ? slideParam - 1 : undefined;
  return { startMs, startSlide };
}

/** What the waiting room needs: its shell, the way out, an error, and whether course and progress were found. */
interface Waiting {
  shellRef: RefObject<HTMLDivElement | null>;
  leave: ReactNode;
  error: string | null;
  found: boolean;
}

/** The room before its lesson is there: loading, an error, or a lesson not in the course. */
function waitingElement(t: I18n["t"], { shellRef, leave, error, found }: Waiting) {
  return (
    <RoomShell shellRef={shellRef}>
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-course-line bg-course-surface px-3 sm:px-5">
        <div className="flex-1" />
        {leave}
      </header>
      <div className="grid flex-1 place-items-center p-4">
        <p
          role={error || found ? "alert" : "status"}
          className={`rounded-xl bg-course-surface px-5 py-3 text-sm shadow ${error || found ? "text-red-700" : "text-course-muted"}`}
        >
          {error ?? (found ? t("learn.notInCourse") : t("common.loading"))}
        </p>
      </div>
    </RoomShell>
  );
}

/** A lesson of the room's path. */
type Lesson = NonNullable<ReturnType<typeof coursePath>["lo"]>;

/** The lesson's video, whether it is done and marked by hand, its length, and its place in the path. */
function factsOf(
  t: I18n["t"],
  lo: Lesson,
  { done, index, count }: { done: Set<string>; index: number; count: number },
) {
  const video = lo.type === "video" && typeof lo.content.videoAssetId === "string" ? lo.content.videoAssetId : null;
  const isDone = done.has(lo.id);
  const markable = markableByHand(lo.type);
  const minutes =
    lo.durationSeconds > 0 ? t("common.minutes", { count: Math.max(1, Math.round(lo.durationSeconds / 60)) }) : null;
  const position = t("learn.room.position", { index: index + 1, count });
  return { video, isDone, markable, minutes, position };
}

/** A cmi5 exit that failed: its error over the room, or nothing. */
function cmi5Banner(error: string | null) {
  return (
    error && (
      <div className="pointer-events-none absolute inset-x-0 top-20 z-20 flex justify-center px-3">
        <p
          role="alert"
          className="pointer-events-auto max-w-xl rounded-xl border border-course-line bg-course-surface px-4 py-2.5 text-sm text-red-700 shadow-course-float"
        >
          {error}
        </p>
      </div>
    )
  );
}

/** The playback overlay of a video lesson, when opened: where the player renders its playback controls. */
interface Playback {
  showPlayback: boolean;
  video: string | null;
  setShowPlayback: (on: boolean) => void;
  setPlaybackEl: (el: HTMLDivElement | null) => void;
}

/** The playback overlay, while it is open on a video lesson. */
function playbackElement(t: I18n["t"], { showPlayback, video, setShowPlayback, setPlaybackEl }: Playback) {
  return (
    showPlayback &&
    video && (
      <Overlay id="learn-playback" title={t("learn.room.playback")} onClose={() => setShowPlayback(false)}>
        <div ref={setPlaybackEl} />
      </Overlay>
    )
  );
}

/**
 * A lesson in the live room's look: the course's own app filling the window, with the lesson on
 * the stage, the side panel's tabs (course, transcript, notes, questions, AI assistant, live tutor,
 * info) and a control bar to move through the course.
 */
export function LessonRoom({ base = "/learn", guest = false }: { base?: "/learn" | "/lms"; guest?: boolean }) {
  const { courseId, loId } = useParams<{ courseId: string; loId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const features = useFeatures();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [progress, setProgress] = useState<CourseProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tutor, reloadTutor] = useLiveTutor(guest ? "" : courseId);
  const positionRef = useRef<number | undefined>(undefined);
  /** The slide shown now (from 0), for notes and questions to the trainer. */
  const slideRef = useRef<number | null>(null);
  const [slide, setSlide] = useState<number | null>(null);
  const trackSlide = useCallback((s: number | null) => {
    slideRef.current = s;
    setSlide(s);
  }, []);
  const shellRef = useRef<HTMLDivElement>(null);
  const [monitorFull, toggleMonitor] = useMonitorFullscreen(shellRef);
  const [tab, setTab] = useStoredState<string>("academy.lesson.tab", "course");
  const [sidebar, setSidebarState] = useState(true);
  const [simple, setSimple] = useSimpleView();
  // Kept on wide screens (this session, on this device only when asked: ADR 0314); on phones and
  // small tablets the panel starts closed, over the stage.
  useEffect(() => {
    const stored = readChoice("academy.lesson.panel");
    setSidebarState(!window.matchMedia("(max-width: 1023px)").matches && stored !== "closed");
  }, []);
  const setSidebar = (open: boolean) => {
    setSidebarState(open);
    if (window.matchMedia("(max-width: 1023px)").matches) return;
    writeChoice("academy.lesson.panel", open ? "open" : "closed");
  };
  /** Tabs opened once stay mounted, so a draft or a chat isn't lost when switching. */
  const [opened, setOpened] = useState<string[]>([]);
  useEffect(() => setOpened((o) => (o.includes(tab) ? o : [...o, tab])), [tab]);
  /** The transcript tab, which the video player renders its transcript into. */
  const [transcriptEl, setTranscriptEl] = useState<HTMLDivElement | null>(null);
  const [showPlayback, setShowPlayback] = useState(false);
  const [playbackEl, setPlaybackEl] = useState<HTMLDivElement | null>(null);
  const cmi5 = useCmi5Exit(session?.token ?? "");
  const online = useOnline();
  const pending = usePendingWrites();

  const refreshProgress = useCallback(() => {
    if (!session) return;
    Promise.all([api.courseProgress(session.token, courseId), pendingCompletions()])
      .then(([r, offline]) => {
        const done = new Set([...r.progress.completedLearningObjectIds, ...offline]);
        setProgress({ ...r.progress, completedLearningObjectIds: [...done] });
      })
      .catch(() => {});
  }, [session, courseId]);

  useEffect(() => {
    if (!session) return;
    api
      .getCourse(session.token, courseId)
      .then((r) => setCourse(r.course))
      .catch((e) => setError(errorText(e)));
    refreshProgress();
  }, [session, courseId, refreshProgress, errorText]);

  // The person's way: main path with chosen ways, or inside a deep dive or way, back to the main path (ADR 0559).
  const path = useMemo(
    () => (course && progress ? coursePath(course, progress, loId) : null),
    [course, progress, loId],
  );
  const { ordered = [], index = -1, lo, next, prev } = path ?? {};
  // In a presentation the arrows page its slides first (one slide state, in the player).
  const { arrows, player } = useLessonArrows({
    loId,
    prev,
    next,
    open: (id) => router.push(`${base}/${courseId}/${id}`),
  });
  const done = new Set(progress?.completedLearningObjectIds ?? []);

  const { startMs, startSlide } = startOf(search, progress, loId);

  /** Where the learner is in the lesson: the slide shown or the moment in the video. */
  function here(): { slide?: number; positionMs?: number } {
    if (lo?.type === "presentation" && slideRef.current !== null) return { slide: slideRef.current };
    if (lo?.type === "video" && positionRef.current !== undefined)
      return { positionMs: Math.round(positionRef.current) };
    return {};
  }

  /** A presentation counts as done once the last slide was shown; the learner stays on it. */
  function reachedEnd() {
    if (!session || !lo || done.has(lo.id)) return;
    void api.updateProgress(session.token, lo.id, { completed: true }).then((r) => {
      if (r.queued)
        setProgress((p) => p && { ...p, completedLearningObjectIds: [...p.completedLearningObjectIds, lo.id] });
      else refreshProgress();
    });
  }

  async function markComplete() {
    if (!session || !lo) return;
    const r = await api.updateProgress(session.token, lo.id, { completed: true });
    // Offline: show it done now; the queued write lands on reconnect.
    if (r.queued)
      setProgress((p) => p && { ...p, completedLearningObjectIds: [...p.completedLearningObjectIds, lo.id] });
    else refreshProgress();
    if (next) router.push(`${base}/${courseId}/${next.id}`);
  }

  const leave = <LeaveButton cmi5={cmi5} courseId={courseId} />;

  if (error || !course || !progress || !lo)
    return waitingElement(t, { shellRef, leave, error, found: !!(course && progress) });

  const courseModule = course.modules.find((m) => m.id === lo.moduleId);
  const { video, isDone, markable, minutes, position } = factsOf(t, lo, { done, index, count: ordered.length });

  const sideTabs = sideTabsOf(t, {
    video: !!video,
    guest,
    features,
    tutor,
  });
  const sideTab = sideTabs.some((x) => x.id === tab) ? tab : "course";
  const openTab = (id: string) => {
    setTab(id);
    setSidebar(true);
  };
  const tabContent = tabContentOf({
    course,
    progress,
    lo,
    courseModule,
    courseId,
    loId,
    base,
    guest,
    done,
    index,
    count: ordered.length,
    doneCount: ordered.filter((x) => done.has(x.id)).length,
    here,
    slide,
    positionRef,
    tutor,
    reloadTutor,
    setTranscriptEl,
  });
  // These fill the panel's height themselves; the others scroll in it.
  const fills = ["transcript", "mentor"];
  // The transcript tab is a target the video player renders into, so it is there from the start.
  const mounted = sideTabs.filter((x) => x.id === sideTab || opened.includes(x.id) || (x.id === "transcript" && video));

  const onTime = (ms: number) => (positionRef.current = ms);
  const stage = (
    <LessonStage
      lo={lo}
      // In the simple view diagrams keep the Academy's colours too (ADR 0600).
      course={courseShown(course, simple)}
      guest={guest}
      video={video}
      startMs={startMs}
      startSlide={startSlide}
      onTime={onTime}
      transcriptEl={transcriptEl}
      showPlayback={showPlayback}
      playbackEl={playbackEl}
      refreshProgress={refreshProgress}
      reachedEnd={reachedEnd}
      trackSlide={trackSlide}
      player={player}
    />
  );

  return (
    <RoomShell shellRef={shellRef} look={roomLookStyle(course.design, simple)}>
      <RoomHeader
        lo={lo}
        course={course}
        courseId={courseId}
        guest={guest}
        video={video}
        minutes={minutes}
        position={position}
        isDone={isDone}
        online={online}
        pending={pending}
        session={session}
        router={router}
        monitorFull={monitorFull}
        toggleMonitor={toggleMonitor}
        sidebar={sidebar}
        setSidebar={setSidebar}
        simple={simple}
        setSimple={setSimple}
        leave={leave}
      />

      {cmi5Banner(cmi5.error)}

      <div className="relative flex min-h-0 flex-1 gap-4 p-3 sm:p-4">
        <main className="flex min-w-0 flex-1 flex-col gap-3">
          <PreviewBanner course={course} onReset={() => router.push(`/courses/${courseId}`)} />
          {path && <BranchBand path={path} href={(id) => `${base}/${courseId}/${id}`} />}
          <div className="min-h-0 flex-1">{stage}</div>
          <RoomOffers course={course} progress={progress} lessonId={lo.id} onChosen={refreshProgress} />
        </main>

        <aside
          id="learn-side"
          aria-label={t("learn.layout.panel")}
          hidden={!sidebar}
          className="absolute inset-y-3 right-3 z-20 flex w-[min(380px,calc(100%-1.5rem))] flex-col overflow-hidden rounded-course border border-course-card-line bg-course-surface shadow-course-panel lg:static lg:z-auto lg:w-[380px] lg:shrink-0"
        >
          <SideTabs tabs={sideTabs} value={sideTab} onChange={setTab} label={t("learn.layout.panel")} />
          <div id="live-side-panel" role="tabpanel" aria-labelledby={`live-tab-${sideTab}`} className="min-h-0 flex-1">
            {mounted.map((x) => (
              <div
                key={x.id}
                hidden={x.id !== sideTab}
                className={x.id !== sideTab ? "hidden" : `h-full ${fills.includes(x.id) ? "" : "overflow-y-auto"}`}
              >
                {tabContent[x.id]}
              </div>
            ))}
          </div>
        </aside>

        {playbackElement(t, { showPlayback, video, setShowPlayback, setPlaybackEl })}
      </div>

      <RoomFooter
        base={base}
        courseId={courseId}
        progress={progress}
        courseModule={courseModule}
        position={position}
        arrows={arrows}
        markable={markable}
        isDone={isDone}
        next={next}
        markComplete={markComplete}
        sidebar={sidebar}
        sideTab={sideTab}
        openTab={openTab}
        aiCompanion={features?.aiCompanion}
        video={video}
        showPlayback={showPlayback}
        setShowPlayback={setShowPlayback}
      />
    </RoomShell>
  );
}
