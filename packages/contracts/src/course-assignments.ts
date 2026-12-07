import { z } from "zod";
import type { CourseAccess } from "./classes";

/** A deadline given as a date alone: until 24:00 of that day in each learner's own zone (ADR 0535, W2). */
export interface DueOn {
  dueOn?: string | null;
}

export const AssignCourseRequest = z
  .object({
    classId: z.uuid().optional(),
    userIds: z.array(z.uuid()).max(1000).optional(),
    dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
    /** A deadline as a date: until 24:00 of that day in each learner's own zone (ADR 0535). Not with dueAt. */
    dueOn: z.iso.date().nullable().optional(),
  })
  .refine((v) => v.classId || v.userIds?.length, "choose a class or people")
  .refine((v) => !(v.dueAt && v.dueOn), "give the deadline as a date or as an instant, not both");
export type AssignCourseRequest = z.infer<typeof AssignCourseRequest>;

export interface CourseAssignmentsView {
  access: CourseAccess;
  /** A class's deadline: an instant (dueAt) or a date (dueOn, until 24:00 in each learner's zone). */
  classes: { classId: string; name: string; dueAt: string | null; dueOn?: string | null; learners: number }[];
  people: {
    userId: string;
    name: string;
    email: string;
    source: "assigned" | "registration" | "purchase";
    /** When it is due for this person: an instant, or 24:00 of dueOn in their zone. */
    dueAt: string | null;
    dueOn?: string | null;
  }[];
}
