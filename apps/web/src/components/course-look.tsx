"use client";
/**
 * A course's look in the web app (ADR 0590): the CSS variables a room in the course's design gets, and a small
 * picture of a lesson page in a design, for choosing and building designs. Both draw only with the course look's
 * tokens (`course-*`), so they show exactly what the lesson room will.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import {
  academyDesign,
  pageLook,
  pageOf,
  type CourseDesignView,
  type PageStyle,
  type SlideDesign,
} from "@academy/contracts";
import { readChoice, writeChoice } from "@/lib/device-storage";
import { API_URL } from "@/lib/api-base";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

/** The style that puts an element and everything in it into a design's page look. */
export const pageLookStyle = (page: PageStyle): CSSProperties => pageLook(page, API_URL) as CSSProperties;

/**
 * The simple view (ADR 0600): the Academy's light design without a picture or pattern behind the room and without
 * a band, plain sans-serif text, for learners who read better without the course's look.
 */
const SIMPLE: PageStyle = {
  ...pageOf(academyDesign("academy-light")),
  backdrop: { kind: "plain" },
  band: false,
  font: "sans",
  headingFont: "sans",
};

/** The lesson room's style in the simple view. */
export const simpleLookStyle = (): CSSProperties => pageLookStyle(SIMPLE);

/** Whether the learner chose the simple view on this device, and the switch. */
export function useSimpleView(): [boolean, (on: boolean) => void] {
  // Read at once: the room shows the switch only once its course has loaded, after the first render.
  const [on, setOn] = useState(() => readChoice("academy.lesson.simple") === "on");
  return [
    on,
    (next: boolean) => {
      setOn(next);
      writeChoice("academy.lesson.simple", next ? "on" : "off");
    },
  ];
}

/** The lesson room's style: the simple view's, or the course's own look. */
export const roomLookStyle = (view: CourseDesignView | undefined, simple: boolean): CSSProperties | undefined =>
  simple ? simpleLookStyle() : courseLookStyle(view);

/** The course as the stage draws it: in the simple view without its design, so diagrams keep the Academy's colours. */
export const courseShown = <C extends { design?: CourseDesignView }>(course: C, simple: boolean): C =>
  simple ? { ...course, design: undefined } : course;

/** The style of a course's lesson room: its design's page look, or none (the platform's own look) without one. */
export const courseLookStyle = (view: CourseDesignView | undefined): CSSProperties | undefined =>
  view ? pageLookStyle(pageOf(view.design)) : undefined;

/**
 * A card of the lesson room in the course's design (ADR 0598): its surface, lines, corners and shadow, and its text
 * colour, so what stands on it stays readable in a dark design too. Quizzes, labs, assignments and policies sit on it.
 */
export function CourseCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-course border border-course-card-line bg-course-surface p-5 text-course-text shadow-course ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * A lesson page in miniature: the room's ground (with its pattern or picture), the lesson's header, a card with a
 * heading, a line of text, a chosen quiz answer, a button and an accent mark. Decoration only: screen readers skip it.
 */
export function CoursePagePreview({
  page,
  title,
  className = "",
}: {
  page: PageStyle;
  title: string;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div
      aria-hidden
      className={`course-look overflow-hidden rounded-lg border border-course-line bg-course-ground text-course-text ${className}`}
      style={pageLookStyle(page)}
    >
      <div className="flex items-center gap-2 border-b border-course-head-line bg-course-head px-3 py-2 text-course-head-fg">
        <span className="size-3.5 shrink-0 rounded bg-teal-500" />
        <span className="truncate text-xs font-semibold">{title}</span>
        <span className="ml-auto truncate text-[10px] text-course-head-muted">
          {t("courseDesign.preview.exampleLesson")}
        </span>
      </div>
      <div className="p-3">
        <div className="space-y-2 rounded-course border border-course-card-line bg-course-surface p-3 shadow-course">
          <p className="text-sm font-semibold text-course-heading">{t("courseDesign.preview.exampleHeading")}</p>
          <p className="text-xs text-course-muted">{t("courseDesign.preview.exampleText")}</p>
          <div className="rounded-lg border border-brand-500 bg-brand-50 px-2 py-1 text-xs">
            {t("courseDesign.preview.exampleAnswer")}
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-brand-600 px-2 py-1 text-[11px] font-medium text-white">
              {t("courseDesign.preview.exampleButton")}
            </span>
            <span className="rounded-full bg-teal-500 px-2 py-0.5 text-[10px] text-course-on-accent">
              {t("courseDesign.preview.exampleChip")}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A design's lesson page in miniature, its page part derived from its slides where it has none. */
export const DesignPagePreview = ({ design, title }: { design: SlideDesign; title: string }) => (
  <CoursePagePreview page={pageOf(design)} title={title} />
);

/** The design course `courseId` shows (none until it is read, or when it can't be: the platform's look). */
export function useCourseDesign(courseId: string): CourseDesignView | undefined {
  const { session } = useAuth();
  const token = session?.token ?? null;
  const [view, setView] = useState<{ id: string; design: CourseDesignView } | null>(null);
  useEffect(() => {
    if (!token) return;
    api.courseDesign(token, courseId).then(
      (r) => setView({ id: courseId, design: r.design }),
      () => setView(null),
    );
  }, [token, courseId]);
  return view?.id === courseId ? view.design : undefined;
}

/** Content shown as on a card of course `courseId`'s lesson room (an editor's preview), in the course's design. */
export function CoursePreview({ courseId, children }: { courseId: string; children: ReactNode }) {
  const look = courseLookStyle(useCourseDesign(courseId));
  // A card, not the room: nothing of the room's pattern or picture behind it.
  return (
    <div
      style={{ ...look, ["--course-backdrop" as string]: "none" }}
      className="course-look rounded-lg bg-course-surface p-3 text-course-text"
    >
      {children}
    </div>
  );
}
