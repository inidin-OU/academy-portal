/**
 * A course as audio versions (ADR 0438), for listening without a screen in the portal and the
 * learning app: each episode with its file, transcript and yes-or-no review questions, and how far the
 * person heard it. The voices are AI voices; the files carry Content Credentials.
 */
export type CourseAudioStyle = "read" | "narrated" | "dialog";

export interface CourseAudioEpisode {
  /** 0 is the spoken notice that the voices are AI voices; the lessons follow in the course's order. */
  position: number;
  lessonId: string | null;
  title: string;
  durationMs: number;
  bytes: number;
  /** What is spoken: one voice ("a"), or a conversation of "a" and "b". */
  transcript: { speaker: "a" | "b"; text: string }[];
  /** Review questions for listening, answered with yes or no; practice only, never graded. */
  questions: { question: string; answer: boolean }[];
  /** The script for listening didn't pass its check, so the lesson is read as it stands. */
  readInstead: boolean;
  positionMs: number;
  heard: boolean;
}

export interface CourseAudioView {
  courseId: string;
  /** The files may be kept (the person's own course, or the organisation allows downloads). */
  downloadable: boolean;
  aiVoices: true;
  versions: { style: CourseAudioStyle; episodes: CourseAudioEpisode[] }[];
}
