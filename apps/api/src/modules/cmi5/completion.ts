import { isEventType, type CloudEvent, type DomainEvent } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import type { PlatformKms } from "../../crypto/kms.js";
import { Cmi5Lms, cmi5Statement, moveOnFor } from "../../interop/cmi5.js";
import * as catalog from "../catalog/repo.js";

export const duration = (from: Date) => `PT${Math.max(0, Math.round((Date.now() - from.getTime()) / 1000))}S`;

export interface SessionRow {
  id: string;
  userId: string;
  learningObjectId: string;
  activityId: string;
  registration: string;
  actor: unknown;
  endpoint: string;
  authToken: Buffer | null;
  launchMode: string;
  returnUrl: string | null;
  status: string;
  createdAt: Date;
}

/**
 * Stream handler for the `cmi5` consumer group: when a learner in an open
 * cmi5 session completes the AU's learning object, the LMS hears about it
 * ("passed" with the score for graded items, then "completed"). Browse and
 * Review launches never report completion (cmi5 §10.2.2).
 */
export function cmi5Handler(sql: Sql, kms: PlatformKms) {
  return async (event: CloudEvent) => {
    if (!isEventType(event.type) || event.type !== "lo.completed") return;
    const { userId, learningObjectId } = (event as DomainEvent<"lo.completed">).data;
    const tenantId = event.tenantid;
    const { sessions, type, score } = await withTenant(sql, { tenantId }, async (tx) => {
      const sessions = await tx<SessionRow[]>`
        select * from cmi5_sessions
        where user_id = ${userId} and learning_object_id = ${learningObjectId} and status = 'initialized' and launch_mode = 'Normal'
      `;
      const lo = await catalog.getLearningObject(tx, learningObjectId);
      const [best] = sessions.length
        ? await tx<{ score: number }[]>`
            select max(score)::float8 as score from (
              select score from quiz_attempts where user_id = ${userId} and learning_object_id = ${learningObjectId} and passed
              union all select score from lab_runs where user_id = ${userId} and learning_object_id = ${learningObjectId} and passed
            ) x
          `
        : [];
      return { sessions, type: lo?.type, score: best?.score ?? null };
    });
    for (const s of sessions) {
      if (!s.authToken) continue;
      const lms = new Cmi5Lms(s.endpoint, kms.openSecret(s.authToken));
      const base = {
        actor: s.actor,
        activityId: s.activityId,
        registration: s.registration,
        sessionId: s.id,
        moveOn: true,
      };
      if (type && moveOnFor(type) === "Passed") {
        await lms.send(
          cmi5Statement("passed", {
            ...base,
            result: {
              success: true,
              duration: duration(s.createdAt),
              ...(score !== null ? { score: { scaled: score } } : {}),
            },
          }),
        );
      }
      await lms.send(
        cmi5Statement("completed", { ...base, result: { completion: true, duration: duration(s.createdAt) } }),
      );
      await withTenant(
        sql,
        { tenantId },
        (tx) => tx`update cmi5_sessions set status = 'completed', completed_at = now() where id = ${s.id}`,
      );
    }
  };
}
