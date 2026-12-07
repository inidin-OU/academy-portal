/** The offline course package for the learning app (ADR 0345): one page of `GET /v1/courses/{id}/package`. */
export interface CoursePackagePage {
  courseId: string;
  /** The version of the course's text and lessons; send it back as `since` to learn whether anything changed. */
  etag: string;
  /** With `since` equal to `etag`: nothing changed, nothing else is sent. */
  unchanged?: true;
  /** First page only: the course with its modules and lessons, without their content; `offline` says whether a lesson can be shown without the portal. */
  course?: unknown;
  /** First page only: the person's progress and learning path in the course. */
  progress?: unknown;
  path?: unknown;
  /** The lessons of this page, in the course's order, with their content. */
  lessons: CoursePackageLesson[];
  /** Files to download for the lessons of this page (and the course's files on the first page): signed links, valid for a few hours, with the session (ADR 0337). */
  downloads: CoursePackageDownload[];
  /** The `cursor` of the next page, or null after the last lesson. */
  nextCursor: number | null;
}

export interface CoursePackageLesson {
  moduleId: string;
  /** As the course shows it to learners: quiz answers and explanations removed. */
  learningObject: { id: string; title: string; type: string; content: Record<string, unknown>; [key: string]: unknown };
  /** What the lesson shows, read as the person may read it: the video (transcript, captions), presentation, diagram or whiteboard. */
  linked?: Record<string, unknown>;
  /** Linked content too large for a page: where to read it (as the person, with the same token). */
  linkedTooLarge?: Record<string, string>;
  /** Why the lesson isn't in the package (it plays only in the portal). */
  onlineOnly?: string;
  /** With `?branches=1`: a lesson of a deep dive or of a way of a choice (ADR 0559); `moduleId` is the way then. */
  wayId?: string;
  branchPointId?: string;
}

export interface CoursePackageDownload {
  kind: "course_file" | "video_stream" | "thumbnail";
  id: string;
  name?: string;
  bytes?: number;
  /**
   * Absolute; signed and short-lived. A video stream is an HLS playlist whose segments use the same signed address.
   * Every request needs the session (ADR 0337): the learning app sends its access token (`learn:read`).
   */
  url: string;
}
