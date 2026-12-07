// Retrieve material for course questions and recheck the course passages cited in earlier answers.
import type { Claims } from "../../auth/plugin.js";
import { can } from "../../auth/plugin.js";
import { retrieve } from "../../ai/knowledge.js";
import type { Tx } from "../../db/client.js";
import type { StoredTurn } from "./history-access.js";

/**
 * A question about courses: the passages the person may read now, and the passages of the history
 * they may no longer read (ADR 0513), which the history then replaces as it does for the knowledge
 * (ADR 0509).
 */
export async function courseTurn(
  tx: Tx,
  at: Claims,
  q: {
    question: string;
    courseId: string | null | undefined;
    moment?: { learningObjectId: string; positionMs?: number };
  },
  history: StoredTurn[],
) {
  const includeDrafts = can(at, "teach");
  const chunks = await retrieve(tx, {
    query: q.question,
    courseId: q.courseId ?? undefined,
    includeDrafts,
    userId: at.sub,
    moment: q.moment,
  });
  const withdrawn = await withdrawnCoursePassages(tx, at, history);
  return { chunks, withdrawn };
}

/** A course passage as the mentor sends it: `academy:<kind>:<lesson or course>[@ms]`. */
const isCoursePassage = (uri: unknown): uri is string => typeof uri === "string" && uri.startsWith("academy:");

/**
 * The course passages in the history the person may no longer read, by their address: the same
 * condition as the search (`retrieve`): for those who teach, any course that isn't archived; for
 * everyone else, a course they may open (enrolment, class, and the rights to the documents it was
 * drafted from, `course_access`). A passage of a lesson that was deleted goes too.
 */
export async function withdrawnCoursePassages(tx: Tx, at: Claims, history: StoredTurn[]): Promise<Set<string>> {
  const sent: { uri: string; courseId: string | null; learningObjectId: string | null }[] = [];
  for (const m of history) {
    if (m.role !== "user" || !Array.isArray(m.apiContent)) continue;
    let j = 0;
    for (const b of m.apiContent as unknown as Record<string, unknown>[]) {
      if (b.type !== "search_result") continue;
      const meta = m.sources[j++];
      if (isCoursePassage(b.source))
        sent.push({
          uri: b.source,
          courseId: meta?.courseId ?? null,
          learningObjectId: meta?.learningObjectId ?? null,
        });
    }
  }
  if (!sent.length) return new Set();
  const courseIds = [...new Set(sent.flatMap((s) => (s.courseId ? [s.courseId] : [])))];
  const lessonIds = [...new Set(sent.flatMap((s) => (s.learningObjectId ? [s.learningObjectId] : [])))];
  const visible = can(at, "teach") ? tx`c.status <> 'archived'` : tx`course_access(c.id, ${at.sub})`;
  const courses = new Set(
    (await tx<{ id: string }[]>`select c.id from courses c where c.id = any(${courseIds}::uuid[]) and ${visible}`).map(
      (r) => r.id,
    ),
  );
  const lessons = new Set(
    (await tx<{ id: string }[]>`select id from learning_objects where id = any(${lessonIds}::uuid[])`).map((r) => r.id),
  );
  const out = new Set<string>();
  for (const s of sent) {
    // A passage whose course isn't known (stored before its source said) can't be checked: it goes.
    if (!s.courseId || !courses.has(s.courseId) || (s.learningObjectId && !lessons.has(s.learningObjectId)))
      out.add(s.uri);
  }
  return out;
}
