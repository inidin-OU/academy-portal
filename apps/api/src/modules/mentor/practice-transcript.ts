/** Which private exchanges a language-feedback or placement provider may receive. */
import type { SendMentorMessageRequest } from "@academy/contracts";
import { can, type Claims } from "../../auth/plugin.js";
import type { PersonKeyring } from "../../crypto/person-keys.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { F_REFS, F_TEXT, ownConversation } from "./context.js";
import type { MessageRow } from "./messages.js";

type Partner = NonNullable<SendMentorMessageRequest["partner"]>;
/** Server-kept purpose, language and material organisation of the exchange. */
export const practiceOrigin = (partner: Partner, at: Claims, lessonId?: string) => ({
  language: partner.language,
  placement: partner.placement === true,
  tenantId: at.tid,
  lessonId,
});
type PracticeOrigin = ReturnType<typeof practiceOrigin>;
type Assessment = Pick<PracticeOrigin, "language" | "placement">;
type PracticeRow = Pick<MessageRow, "role" | "text" | "grounded" | "sources" | "sealedRefs">;

const unavailable = () =>
  new HttpError(409, "practice_history_unavailable", "this history is not available for language assessment");

/** Recheck course material in its organisation, including passages from earlier turns that influenced later answers. */
async function checkMaterial(tx: Tx, at: Claims, courseIds: Set<string>, lessonIds: Set<string>) {
  const teaching = can(at, "teach");
  const visible = teaching ? tx`c.status <> 'archived'` : tx`course_access(c.id, ${at.sub})`;
  if (courseIds.size) {
    const rows = await tx<
      { id: string }[]
    >`select c.id from courses c where c.id = any(${[...courseIds]}::uuid[]) and ${visible}`;
    if (rows.length !== courseIds.size) throw unavailable();
  }
  if (lessonIds.size) {
    const branch = teaching ? tx`true` : tx`(m.branch_point_id is null or branch_visible(m.id, ${at.sub}))`;
    const rows = await tx<
      { id: string }[]
    >`select lo.id from learning_objects lo join course_modules m on m.id = lo.module_id
      join courses c on c.id = m.course_id where lo.id = any(${[...lessonIds]}::uuid[]) and ${visible} and ${branch}`;
    if (rows.length !== lessonIds.size) throw unavailable();
  }
}

/** A linked pre-upgrade session proves the exercise language, but not the origin of its partner's words. */
function verifiedOrigin(
  refs: { practice?: PracticeOrigin } | null,
  expected: Assessment & { tenantId: string },
  legacyLanguage: string | undefined,
  question: PracticeRow,
  answer: PracticeRow,
) {
  if (question.sealedRefs) {
    const origin = refs?.practice;
    if (
      !origin ||
      origin.language !== expected.language ||
      origin.tenantId !== expected.tenantId ||
      origin.placement !== expected.placement
    )
      throw unavailable();
    return origin;
  }
  if (expected.placement || legacyLanguage !== expected.language || answer.grounded !== null || question.sources.length)
    throw unavailable();
  return null;
}

/** Read the learner's transcript only after checking its purpose and all current material rights. */
export async function practiceTranscript(
  deps: { sql: Sql; personKeys: PersonKeyring },
  user: Claims,
  at: Claims,
  id: string,
  assessment: Assessment,
) {
  const person = { tenantId: user.tid, userId: user.sub };
  const { rows, courseIds, lessonIds } = await withTenant(deps.sql, person, async (tx) => {
    const conversation = await ownConversation(tx, user, id);
    if (conversation.scope !== "courses" || (conversation.contextTenantId && conversation.contextTenantId !== at.tid))
      throw unavailable();
    const courseIds = new Set<string>(conversation.courseId ? [conversation.courseId] : []);
    const lessonIds = new Set<string>();
    const rows = await tx<PracticeRow[]>`select role, text, grounded, sources, sealed_refs from mentor_messages
      where conversation_id = ${id} and user_id = ${user.sub} order by seq`;
    if (rows.length % 2 !== 0) throw unavailable();
    // Older dedicated sessions have a server-created link to the user's practice language. Ad-hoc
    // chats did not retain the requested partner or language and cannot be identified retrospectively.
    const [session] = await tx<
      { language: string }[]
    >`select language from language_sessions where conversation_id = ${id} and user_id = ${user.sub} and tenant_id = ${at.tid}`;
    let learnerOnly = false;
    for (let i = 0; i < rows.length; i += 2) {
      const question = rows[i],
        answer = rows[i + 1];
      if (question?.role !== "user" || answer?.role !== "assistant") throw unavailable();
      const refs = question.sealedRefs
        ? await deps.personKeys.openJson<{ practice?: PracticeOrigin }>(
            tx,
            { ...person, field: F_REFS },
            question.sealedRefs,
          )
        : null;
      const origin = verifiedOrigin(refs, { ...assessment, tenantId: at.tid }, session?.language, question, answer);
      if (!origin) learnerOnly = true;
      if (origin?.lessonId) lessonIds.add(origin.lessonId);
      for (const source of question.sources) {
        if (!source.courseId) throw unavailable();
        courseIds.add(source.courseId);
        if (source.learningObjectId) lessonIds.add(source.learningObjectId);
      }
    }
    return { rows: learnerOnly ? rows.filter((m) => m.role === "user") : rows, courseIds, lessonIds };
  });
  if (courseIds.size || lessonIds.size) {
    await withTenant(deps.sql, { tenantId: at.tid, userId: at.sub }, (tx) =>
      checkMaterial(tx, at, courseIds, lessonIds),
    );
  }
  return withTenant(deps.sql, person, (tx) =>
    Promise.all(
      rows.map(async (row) => ({
        role: row.role,
        text: await deps.personKeys.decrypt(tx, { ...person, field: F_TEXT }, row.text),
      })),
    ),
  );
}
