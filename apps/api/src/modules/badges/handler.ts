// The badges consumer: a learner who completes a course gets its badge, and their pages hear of it.
import { isEventType, topics, type CloudEvent, type DomainEvent } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { appendEvent } from "../../events/outbox.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import type { BadgeIssuer } from "../../interop/badges.js";
import * as catalog from "../catalog/repo.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

/** Stream handler for the `badges` consumer group: a learner who completes a course (all that counts in it, ADR 0559) gets its credential. */
export function badgeHandler(sql: Sql, issuer: BadgeIssuer, hub: RealtimeHub) {
  return async (event: CloudEvent) => {
    if (!isEventType(event.type) || event.type !== "lo.completed") return;
    const { userId, courseId } = (event as DomainEvent<"lo.completed">).data;
    const tenantId = event.tenantid;
    const issued = await withTenant(sql, { tenantId }, async (tx) => {
      // Attendance correction and credential issuance must see one consistent result.
      await tx`select id from tenants where id=${tenantId} for update`;
      const course = await catalog.getCourse(tx, courseId);
      if (!course || course.status !== "published") return null;
      // Done once what counts is (ADR 0559): the main path and the ways that count at choices, no deep dives.
      // Only for a course the person may learn in: never one whose lessons they met only through a link (ADR 0559).
      const [row] = await tx<{ at: Date | null }[]>`
        select course_completed_at(${courseId}, ${userId}) as at where course_access(${courseId}, ${userId})`;
      if (!row?.at) return null;
      const [user] = await tx<
        { email: string; erasedAt: Date | null }[]
      >`select email, erased_at from users where id = ${userId}`;
      const [tenant] = await tx<{ name: string }[]>`select name from tenants where id = ${tenantId}`;
      if (!user || user.erasedAt) return null;
      const badge = await issuer.issueForCourse(tx, {
        tenantId,
        tenantName: tenant!.name,
        userId,
        email: user.email,
        course,
      });
      if (badge.created)
        await appendEvent(tx, tenantId, "badge.issued", { badgeId: badge.id, userId, courseId }, `badges/${badge.id}`);
      return badge.created ? badge : null;
    });
    if (issued)
      await hub
        .publish(topics.user(tenantId, userId), { kind: "badge", badgeId: issued.id, courseId })
        .catch(ignorePublishFailure);
  };
}
