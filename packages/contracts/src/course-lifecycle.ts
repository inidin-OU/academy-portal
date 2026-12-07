/**
 * A course's way out (ADR 0566): deactivate (a pause), archive (out of the main list, restorable) and delete (into the
 * trash, then for good). Whoever may edit the course may do all three; the studio asks first, showing what this answer
 * holds.
 */
import type { CourseSummary } from "./api";

/** Why the course can't be archived or deleted now, with the names of what holds it. */
export interface CourseRemovalBlocker {
  /**
   * training: a required training of a team asks for it; program: a programme holds it; linked: another course shows
   * it as a way (ADR 0559); offer: it is in an offer of the marketplace; live: live sessions belong to it, which would
   * be open to every member without it (deleting only); pending_order: a purchase of it is not paid yet (deleting
   * only).
   */
  kind: "training" | "program" | "linked" | "offer" | "live" | "pending_order";
  /** What holds it (teams, programmes, courses, offers); empty for pending purchases. */
  names: string[];
  /** Blocks only deleting, not archiving. */
  deleteOnly: boolean;
}

/** What goes and what stays when the course is deleted, for the confirmation. */
export interface CourseRemoval {
  course: CourseSummary;
  /** Its authors may take it out of the archive (not when a moderation decision archived it). */
  restorable: boolean;
  goes: {
    lessons: number;
    files: number;
    pictures: number;
    /** People enrolled or with progress: their progress, notes and answers in it go. */
    learners: number;
    classes: number;
    versions: number;
  };
  /** Records that stay, with the course's title. */
  stays: {
    /** Rounds of required training, with their certificates. */
    trainingRecords: number;
    badges: number;
    /** Purchases and their invoices. */
    orders: number;
  };
  blockers: CourseRemovalBlocker[];
}

/** The answer of a lifecycle change: the course as it is now. */
export interface CourseLifecycleResponse {
  course: CourseSummary;
}
