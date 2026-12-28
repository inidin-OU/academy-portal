"use client";
/**
 * What the lesson room shows on its stage, by the lesson's type: the video player, a presentation (paged by the
 * room's arrows), a diagram, a whiteboard, a session, a policy, an assignment, a package, an external course, a lab,
 * a quiz, or the lesson's text. Its own part so the room keeps the state; this only picks and places the player.
 */
import type {
  CourseDetail,
  LearningObject,
  PublicCheckpoint,
  PublicLabContent,
  PublicQuizContent,
} from "@academy/contracts";
import { AssignmentContent, type PolicyContent } from "@academy/contracts";
import { useMemo, type ReactNode } from "react";
import { pageOf } from "@academy/contracts";
import { DiagramPalette, PALETTE, coursePalette } from "@/components/diagram/palette";
import { SessionLessonPanel } from "@/components/live-attendance";
import { QuizRunner } from "@/components/quiz-runner";
import { LabRunner } from "@/components/lab-runner";
import { VideoPlayer } from "@/components/video-player";
import { ReadingPage } from "@/components/reading-page";
import { PresentationView } from "@/components/presentations/presentation-view";
import { WhiteboardView } from "@/components/whiteboard/whiteboard-view";
import { DiagramView } from "@/components/diagram/diagram-view";
import { ScormPlayer } from "@/components/scorm-player";
import { ExternalLearningPlayer } from "@/components/external-learning";
import { AssignmentPanel } from "@/components/assignments";
import { PolicyPanel } from "@/components/policies";
import type { PlayerLink } from "@/components/learning/lesson-arrows";
import { useI18n } from "@/lib/i18n";

/** The light card the room shows content on (as the live room's stage does). */
/** The translate function of the room's language. */
type Translate = ReturnType<typeof useI18n>["t"];

const CARD = "rounded-course border border-course-card-line bg-course-surface shadow-course";

/** A lesson that fills the stage (a video, slides, a diagram, a board, a package) in the course's frame (ADR 0598). */
const Framed = ({ children }: { children: ReactNode }) => (
  <div className={`size-full overflow-hidden ${CARD}`}>{children}</div>
);

/** The lesson on the stage; `player` links a presentation to the room's arrows. */
export function LessonStage({
  lo,
  course,
  guest,
  video,
  startMs,
  startSlide,
  onTime,
  transcriptEl,
  showPlayback,
  playbackEl,
  refreshProgress,
  reachedEnd,
  trackSlide,
  player,
}: {
  lo: LearningObject;
  course: CourseDetail;
  guest: boolean;
  video: string | null;
  startMs: number | undefined;
  startSlide: number | undefined;
  onTime: (ms: number) => void;
  transcriptEl: HTMLDivElement | null;
  showPlayback: boolean;
  playbackEl: HTMLDivElement | null;
  refreshProgress: () => void;
  reachedEnd: () => void;
  trackSlide: (slide: number | null) => void;
  player: PlayerLink;
}) {
  const { t } = useI18n();
  // Diagrams on the stage and in quiz questions in the course's colours (ADR 0598).
  const palette = useMemo(
    () => (course.design ? coursePalette(pageOf(course.design.design)) : PALETTE),
    [course.design],
  );
  const stage = video ? (
    <Framed>
      <VideoPlayer
        key={lo.id}
        videoAssetId={video}
        learningObjectId={lo.id}
        checkpoints={(lo.content.checkpoints as PublicCheckpoint[] | undefined) ?? []}
        startMs={startMs}
        onComplete={refreshProgress}
        onTime={onTime}
        stage
        mediaTitle={lo.title}
        mediaAlbum={course.title}
        transcriptTarget={transcriptEl}
        settingsTarget={showPlayback ? playbackEl : null}
      />
    </Framed>
  ) : lo.type === "video" ? (
    <div className="grid size-full place-items-center rounded-course bg-course-heading p-4 text-center text-sm text-course-on-heading">
      {t("learn.noVideo")}
    </div>
  ) : lo.type === "presentation" && typeof lo.content.presentationId === "string" ? (
    <Framed>
      <PresentationView
        key={lo.id}
        presentationId={lo.content.presentationId}
        onEnd={reachedEnd}
        start={startSlide}
        onSlide={trackSlide}
        {...player}
        className="h-full min-h-0"
      />
    </Framed>
  ) : lo.type === "diagram" && typeof lo.content.diagramId === "string" ? (
    <Framed>
      <DiagramView key={lo.id} diagramId={lo.content.diagramId} className="h-full min-h-80" />
    </Framed>
  ) : lo.type === "whiteboard" && typeof lo.content.whiteboardId === "string" ? (
    <Framed>
      <WhiteboardView key={lo.id} whiteboardId={lo.content.whiteboardId} className="h-full min-h-80" />
    </Framed>
  ) : lo.type === "session" ? (
    sessionStage(lo, guest, t)
  ) : lo.type === "policy" ? (
    <div className="size-full overflow-y-auto">
      <div className="mx-auto max-w-3xl">
        <PolicyPanel
          key={lo.id}
          learningObjectId={lo.id}
          content={lo.content as unknown as PolicyContent}
          onConfirmed={refreshProgress}
        />
      </div>
    </div>
  ) : lo.type === "assignment" ? (
    <div className="size-full overflow-y-auto">
      <div className="mx-auto max-w-3xl">
        {guest ? (
          <p className="p-6 text-sm text-course-muted">{t("launch.lmsNotHere")}</p>
        ) : (
          <AssignmentPanel
            key={lo.id}
            learningObjectId={lo.id}
            content={AssignmentContent.parse(lo.content)}
            onPassed={refreshProgress}
          />
        )}
      </div>
    </div>
  ) : lo.type === "scorm" ? (
    <Framed>
      <ScormPlayer
        key={lo.id}
        learningObjectId={lo.id}
        onCompleted={refreshProgress}
        ai={(lo.content as { aiGenerated?: unknown }).aiGenerated === true}
        aiUnchecked={(lo.content as { aiCheckIncomplete?: unknown }).aiCheckIncomplete === true}
      />
    </Framed>
  ) : lo.type === "external" ? (
    <Framed>
      <ExternalLearningPlayer key={lo.id} learningObjectId={lo.id} content={lo.content} onCompleted={refreshProgress} />
    </Framed>
  ) : lo.type === "lab" ? (
    <div className="size-full overflow-y-auto">
      <div className="mx-auto max-w-5xl">
        <LabRunner
          key={lo.id}
          learningObjectId={lo.id}
          lab={lo.content as unknown as PublicLabContent}
          onPassed={refreshProgress}
        />
      </div>
    </div>
  ) : lo.type === "quiz" ? (
    <div className="size-full overflow-y-auto">
      <div className="mx-auto max-w-3xl">
        <QuizRunner
          key={lo.id}
          learningObjectId={lo.id}
          quiz={lo.content as unknown as PublicQuizContent}
          onPassed={refreshProgress}
        />
      </div>
    </div>
  ) : (
    lessonText(lo, t)
  );
  return <DiagramPalette.Provider value={palette}>{stage}</DiagramPalette.Provider>;
}

/** A session lesson: the attendance panel, or for a guest from another platform the note that it is not here. */
function sessionStage(lo: LearningObject, guest: boolean, t: Translate) {
  return guest ? (
    <p className="p-6 text-sm text-course-muted">{t("launch.lmsNotHere")}</p>
  ) : (
    <SessionLessonPanel learningObjectId={lo.id} />
  );
}

/** Whether a lesson's picture stands beside its text: the page is wider then (ADR 0592). */
const isSide = (picture: unknown) =>
  typeof picture === "object" && picture !== null && (picture as { placement?: unknown }).placement === "side";

/** Any other lesson: its text (with its picture) on the room's card, or a note that it has none. */
function lessonText(lo: LearningObject, t: Translate) {
  return (
    <div className={`size-full overflow-y-auto ${CARD}`}>
      <article
        className={`mx-auto px-5 py-6 sm:px-10 sm:py-10 ${isSide(lo.content.picture) ? "max-w-5xl" : "max-w-3xl"}`}
      >
        {typeof lo.content.body === "string" && lo.content.body ? (
          <ReadingPage body={lo.content.body} picture={lo.content.picture} />
        ) : (
          <p className="text-sm text-course-muted">{t("learn.noContent")}</p>
        )}
      </article>
    </div>
  );
}
