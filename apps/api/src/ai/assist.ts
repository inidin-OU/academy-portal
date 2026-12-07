import { z } from "zod";
import { isEventType, type CloudEvent, type DomainEvent } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import type { AiGateway } from "./gateway.js";
import { reindexCourse, retrieve, toSource } from "./knowledge.js";
import { QA_DRAFT_SYSTEM } from "./prompts.js";
import { RefusalError } from "./provider.js";

const DraftOutput = z.object({ answer: z.string(), grounded: z.boolean() });

/** At most this many unanswered questions per session get a draft. */
const MAX_DRAFTS = 10;

interface Logger {
  error(obj: unknown, msg?: string): void;
}

async function courseOfLearningObject(sql: Sql, tenantId: string, loId: string): Promise<string | null> {
  const [row] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx<{ courseId: string }[]>`
    select m.course_id from learning_objects lo join course_modules m on m.id = lo.module_id where lo.id = ${loId}
  `,
  );
  return row?.courseId ?? null;
}

/**
 * Drafts answers to a finished session's unanswered questions from course
 * material (HLD §3, step 5). Drafts are held for the host: nothing reaches
 * learners until a moderator approves it.
 */
export async function draftUnansweredQuestions(
  sql: Sql,
  gateway: AiGateway,
  tenantId: string,
  sessionId: string,
  log: Logger,
): Promise<number> {
  const { session, questions } = await withTenant(sql, { tenantId }, async (tx) => {
    const [session] = await tx<
      { courseId: string | null; hostId: string }[]
    >`select course_id, host_id from live_sessions where id = ${sessionId}`;
    const questions = await tx<{ id: string; text: string }[]>`
      select q.id, q.text from live_questions q
      where q.session_id = ${sessionId} and q.status = 'open' and q.ai_draft_status is null
      order by (select count(*) from live_question_votes v where v.question_id = q.id) desc, q.created_at
      limit ${MAX_DRAFTS}
    `;
    return { session, questions };
  });
  if (!session || questions.length === 0) return 0;
  // Without a language model of its own, an organisation gets no drafts (nothing to retry later).
  const provider = await gateway.llm.forTenant(tenantId, "chat.assist");
  if (!provider) return 0;

  let drafted = 0;
  for (const q of questions) {
    try {
      const chunks = await withTenant(sql, { tenantId }, (tx) =>
        retrieve(tx, { query: q.text, courseId: session.courseId, includeDrafts: true, limit: 5 }),
      );
      const started = Date.now();
      const result = await provider.generateJson({
        feature: "qa_draft",
        system: QA_DRAFT_SYSTEM,
        prompt: `Learner's question: ${q.text}`,
        sources: chunks.map(toSource),
        schema: DraftOutput,
      });
      await gateway.record({
        tenantId,
        userId: session.hostId,
        feature: "qa_draft",
        provider: provider.name,
        model: result.model,
        usage: result.usage,
        latencyMs: Date.now() - started,
        stopReason: result.stopReason,
        servedBy: result.servedBy,
      });
      const text = result.value.grounded
        ? result.value.answer
        : `Not covered by the course material: ${result.value.answer}`;
      await withTenant(
        sql,
        { tenantId },
        (tx) => tx`
        update live_questions set ai_draft = ${text}, ai_draft_status = 'pending' where id = ${q.id} and ai_draft_status is null
      `,
      );
      drafted++;
    } catch (err) {
      if (!(err instanceof RefusalError)) log.error({ err, question: q.id }, "drafting a live answer failed");
    }
  }
  return drafted;
}

/**
 * Stream handler for the `ai-assist` consumer group: keeps the mentor's
 * course knowledge current, and drafts answers when a live session ends.
 */
export function assistHandler(sql: Sql, gateway: AiGateway, log: Logger) {
  return async (event: CloudEvent) => {
    if (!isEventType(event.type)) return;
    const e = event as DomainEvent;
    const tenantId = event.tenantid;
    switch (e.type) {
      case "course.published":
      case "course.updated":
        await reindexCourse(sql, tenantId, (e as DomainEvent<"course.updated">).data.courseId);
        break;
      case "video.ready": {
        const d = (e as DomainEvent<"video.ready">).data;
        const courseId =
          d.courseId ?? (d.learningObjectId ? await courseOfLearningObject(sql, tenantId, d.learningObjectId) : null);
        if (courseId) await reindexCourse(sql, tenantId, courseId);
        break;
      }
      case "session.ended": {
        const d = (e as DomainEvent<"session.ended">).data;
        if (d.courseId) await reindexCourse(sql, tenantId, d.courseId);
        if (d.unansweredQuestions.length) await draftUnansweredQuestions(sql, gateway, tenantId, d.sessionId, log);
        break;
      }
      default:
        break;
    }
  };
}
