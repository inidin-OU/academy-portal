// The adaptivity consumer: course events move a learner's skill mastery, and their open pages hear of it live.
import { isEventType, topics, type CloudEvent, type DomainEvent, type SkillMastery } from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import type { RealtimeHub } from "../realtime/hub.js";
import { recordEvidence } from "./mastery.js";
import { ignorePublishFailure } from "../logging/ignored.js";

/** Tells a learner's open pages that their mastery moved, so paths re-plan live. */
export async function notifyMastery(
  hub: RealtimeHub,
  tenantId: string,
  userId: string,
  skills: SkillMastery[],
): Promise<void> {
  if (!skills.length) return;
  await hub.publish(topics.user(tenantId, userId), { kind: "mastery", skills }).catch(ignorePublishFailure);
}

/**
 * Stream handler for the `adaptivity` consumer group (HLD §9): turns scored
 * assessments into mastery evidence. Redelivered events are ignored, keyed
 * on the event id.
 */
export function adaptivityHandler(sql: Sql, hub: RealtimeHub) {
  return async (event: CloudEvent) => {
    if (!isEventType(event.type) || event.type !== "assessment.scored") return;
    const d = (event as DomainEvent<"assessment.scored">).data;
    // Practice and diagnostics record their evidence synchronously.
    if (d.kind !== "quiz" && d.kind !== "checkpoint" && d.kind !== "lab") return;
    const changed = await withTenant(sql, { tenantId: event.tenantid }, (tx) =>
      recordEvidence(tx, {
        tenantId: event.tenantid,
        userId: d.userId,
        skillKeys: d.skillTags,
        correct: d.passed,
        source: d.kind,
        eventId: event.id,
      }),
    );
    await notifyMastery(hub, event.tenantid, d.userId, changed);
  };
}
