import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import type { Tx } from "../../db/client.js";

/** ADL verbs used by the platform (https://registry.tincanapi.com). */
export const verbs = {
  completed: "http://adlnet.gov/expapi/verbs/completed",
  answered: "http://adlnet.gov/expapi/verbs/answered",
  passed: "http://adlnet.gov/expapi/verbs/passed",
  failed: "http://adlnet.gov/expapi/verbs/failed",
} as const;

export type Verb = keyof typeof verbs;

const activityTypes: Record<string, string> = {
  video: "https://w3id.org/xapi/video/activity-type/video",
  quiz: "http://adlnet.gov/expapi/activities/assessment",
  checkpoint: "http://adlnet.gov/expapi/activities/cmi.interaction",
  reading: "http://id.tincanapi.com/activitytype/document",
  lab: "http://adlnet.gov/expapi/activities/performance",
  presentation: "http://id.tincanapi.com/activitytype/slide-deck",
  whiteboard: "http://activitystrea.ms/schema/1.0/image",
  diagram: "http://activitystrea.ms/schema/1.0/image",
};

export const activityId = {
  learningObject: (id: string) => `urn:academy:lo:${id}`,
  checkpoint: (loId: string, checkpointId: string) => `urn:academy:lo:${loId}:checkpoint:${checkpointId}`,
  course: (id: string) => `urn:academy:course:${id}`,
};

export interface StatementInput {
  tenantId: string;
  user: { id: string; name: string };
  verb: Verb;
  object: { id: string; name: string; type: string };
  courseId?: string;
  result?: { score?: { scaled: number }; success?: boolean; completion?: boolean; response?: string };
}

/**
 * Records an xAPI 1.0.3 statement in the platform's learning record store
 * (HLD principle 4: every interaction is an xAPI statement). The actor is
 * identified by account, never by email, to keep PII out of the LRS.
 */
export async function recordStatement(tx: Tx, input: StatementInput): Promise<void> {
  const id = randomUUID();
  const statement = {
    id,
    actor: { objectType: "Agent", name: input.user.name, account: { homePage: "urn:academy", name: input.user.id } },
    verb: { id: verbs[input.verb], display: { "en-US": input.verb } },
    object: {
      objectType: "Activity",
      id: input.object.id,
      definition: {
        name: { "en-US": input.object.name },
        type: activityTypes[input.object.type] ?? activityTypes.reading,
      },
    },
    ...(input.result ? { result: input.result } : {}),
    ...(input.courseId
      ? { context: { contextActivities: { parent: [{ id: activityId.course(input.courseId) }] } } }
      : {}),
    timestamp: new Date().toISOString(),
  };
  await tx`
    insert into xapi_statements (id, tenant_id, user_id, verb, object_id, statement)
    values (${id}, ${input.tenantId}, ${input.user.id}, ${statement.verb.id}, ${input.object.id},
            ${tx.json(statement as unknown as postgres.JSONValue)})
  `;
}
