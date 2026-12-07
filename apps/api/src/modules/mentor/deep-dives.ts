import { can, type Claims } from "../../auth/plugin.js";
import type { Tx } from "../../db/client.js";
import { notFound } from "../../errors.js";
import * as catalog from "../catalog/repo.js";

/** At most this many deep dives are named to the tutor. */
const MAX_DIVES = 10;

/**
 * The course's deep dives as the tutor may name them (ADR 0559): titles and teasers only, never their content, of
 * the course's own published deep dives the person sees (their class's switch, no proposals, no way that shows
 * another course). Empty when there are none.
 */
export async function deepDivesNote(tx: Tx, courseId: string, userId: string): Promise<string> {
  const found = await catalog.getCourse(tx, courseId);
  const course = found && (await catalog.forPerson(tx, found, userId));
  const dives = (course?.branchPoints ?? [])
    .filter((p) => p.kind === "deepening" && !p.proposed)
    .map((p) => p.ways[0])
    .filter((w) => w && !w.linked)
    .slice(0, MAX_DIVES);
  if (!dives.length) return "";
  const named = dives.map((w) => `"${w!.title.slice(0, 120)}"${w!.teaser ? ` (${w!.teaser.slice(0, 200)})` : ""}`);
  return `optional deep dives of this course (never needed to finish it; point to one when it fits the question): ${named.join("; ")}`;
}

/** The turn's context for the tutor: its mode, what the learner looks at, and the course's deep dives. */
export const contextBlock = (mode: string, viewing: string, deepDives: string | undefined) =>
  `<context>\nmode: ${mode}${viewing ? `\nlearner is viewing: ${viewing}` : ""}${deepDives ? `\n${deepDives}` : ""}\n</context>`;

/**
 * What the learner looks at when they ask (a lesson, a moment of a video): its course, and how to answer – a quiz
 * is graded material, so the tutor guides instead of answering. A lesson they may not open is not found.
 */
export async function lessonMoment(
  tx: Tx,
  at: Claims,
  lms: { course?: string } | undefined,
  context: { learningObjectId?: string; positionMs?: number } | undefined,
  courseOfConversation: string | null,
) {
  let mode: "explain" | "socratic" = "explain";
  let viewing = "";
  let moment: { learningObjectId: string; positionMs?: number } | undefined;
  let courseId = courseOfConversation;
  if (context?.learningObjectId) {
    const ctx = await catalog.learningObjectContext(tx, context.learningObjectId, at.sub);
    if (!ctx || (!ctx.accessible && !can(at, "teach"))) throw notFound("learning object");
    if (lms && ctx.courseId !== lms.course) throw notFound("learning object");
    courseId ??= ctx.courseId;
    // Graded material: guide, don't answer.
    if (ctx.learningObject.type === "quiz") mode = "socratic";
    moment = { learningObjectId: ctx.learningObject.id, positionMs: context.positionMs };
    const ms = context.positionMs;
    const time =
      ms !== undefined
        ? ` at ${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`
        : "";
    viewing = `${ctx.learningObject.type} "${ctx.learningObject.title}"${time}`;
  }
  return { mode, viewing, moment, courseId };
}
