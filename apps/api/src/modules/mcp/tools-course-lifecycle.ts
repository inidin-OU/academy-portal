// The MCP tools for a course's way out: list the archive, show what removal means, deactivate, archive, delete.
import { z } from "zod";
import type { ToolSpec } from "./tools.js";

const id = (what: string) => z.uuid().describe(`${what} id`);
const confirm = z.literal(true).describe("Must be true: ask the user before doing it.");
const course = { courseId: id("course") };
/** Trainers for their own courses, the organisation's administrators for all of them (owner's decision, 04.12.). */
const who = ["teach", "manageOrg"] as const;

/**
 * A course's way out (ADR 0566): deactivate (a pause), archive, delete. Like the studio, an assistant first shows what
 * course_removal says (what goes, what stays, what stops it) and acts only on the person's explicit wish. A trainer
 * may change their own courses, an administrator every course of the organisation; another trainer's course is 403.
 */
export const courseLifecycleTools: ToolSpec[] = [
  {
    name: "list_archived_courses",
    title: "Archived courses",
    description: "The courses in the studio's archive, newest first. Take one out with unarchive_course.",
    method: "GET",
    path: "/v1/courses/archived",
    permission: who,
    input: z.object({}),
  },
  {
    name: "list_removable_courses",
    title: "Courses I may deactivate, archive or delete",
    description:
      "Every course of the organisation I may change the state of: a trainer's own courses, all of them for an administrator. Each with its status and deactivatedAt.",
    method: "GET",
    path: "/v1/courses/removable",
    permission: who,
    input: z.object({}),
  },
  {
    name: "course_removal",
    title: "What deleting a course means",
    description:
      "Before deactivating, archiving or deleting: what deleting the course takes along (lessons, files, pictures, learners' progress, classes, versions), which records stay with its title (rounds of required training with their certificates, badges, purchases), whether it can come back from the archive, and blockers (a required training, a programme, a course linking it as a way, a marketplace offer, an unpaid purchase) that must end first. Show this to the person.",
    method: "GET",
    path: "/v1/courses/{courseId}/removal",
    permission: who,
    input: z.object(course),
  },
  {
    name: "deactivate_course",
    title: "Deactivate (pause) a course",
    description:
      "A pause for a published course: it leaves the catalogue and offers, nobody new can be assigned or enrolled, people already in it keep learning. Undo with reactivate_course.",
    method: "POST",
    path: "/v1/courses/{courseId}/deactivate",
    permission: who,
    input: z.object({ ...course, confirm }),
  },
  {
    name: "reactivate_course",
    title: "Reactivate a course",
    description: "End a course's pause: it is open to new learners again (and in the catalogue if it is listed).",
    method: "POST",
    path: "/v1/courses/{courseId}/reactivate",
    permission: who,
    input: z.object(course),
  },
  {
    name: "archive_course",
    title: "Archive a course",
    description:
      "Move a course out of the studio's main list into its archive: learners can no longer open it; certificates, records and notes stay. Refused (course_in_use, with blockers) while something holds it: see course_removal. Undo with unarchive_course.",
    method: "POST",
    path: "/v1/courses/{courseId}/archive",
    permission: who,
    input: z.object({ ...course, confirm }),
  },
  {
    name: "unarchive_course",
    title: "Take a course out of the archive",
    description:
      "Bring an archived course back as it was (published or draft, still paused if it was). Not a course a moderation decision removed.",
    method: "POST",
    path: "/v1/courses/{courseId}/unarchive",
    permission: who,
    input: z.object(course),
  },
  {
    name: "delete_course",
    title: "Delete a course",
    description:
      "Move a course to the trash: it disappears for everyone at once; it can be restored in the portal's trash for 30 days (the organisation's administrators: 60), then it is deleted for good with everything it holds (lessons, files, pictures, audio, versions, progress, enrolments, class assignments). Rounds of required training with their certificates, badges and purchases stay with its title. Refused (course_in_use) while something holds it: see course_removal first and show it to the person.",
    method: "DELETE",
    path: "/v1/courses/{courseId}",
    permission: who,
    input: z.object({ ...course, confirm }),
    dangerous: true,
  },
];
