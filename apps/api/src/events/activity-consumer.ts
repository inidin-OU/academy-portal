import { isEventType, topics, type CloudEvent, type DomainEvent } from "@academy/contracts";
import type { RealtimeHub } from "../realtime/hub.js";

export interface ActivityItem {
  id: string;
  type: string;
  time: string;
  /** English fallback; clients translate from `type` + `params`. */
  text: string;
  params?: Record<string, string>;
  link?: string;
}

/**
 * Turns domain events into tenant activity-feed items. Returns null for events
 * that are not shown in the feed. Payload details such as email addresses are
 * deliberately left out, because every member of the tenant sees the feed.
 */
export function toActivity(event: CloudEvent): ActivityItem | null {
  if (!isEventType(event.type)) return null;
  const e = event as DomainEvent;
  const base = { id: e.id, type: e.type, time: e.time };
  switch (e.type) {
    case "course.published": {
      const d = (e as DomainEvent<"course.published">).data;
      return {
        ...base,
        text: `New course published: ${d.title}`,
        params: { title: d.title },
        link: `/courses/${d.courseId}`,
      };
    }
    case "session.scheduled": {
      const d = (e as DomainEvent<"session.scheduled">).data;
      return {
        ...base,
        text: `Live session scheduled: ${d.title}`,
        params: { title: d.title },
        link: `/live/${d.sessionId}`,
      };
    }
    case "session.started": {
      const d = (e as DomainEvent<"session.started">).data;
      if (d.private) return null;
      return { ...base, text: `Live now: ${d.title}`, params: { title: d.title }, link: `/live/${d.sessionId}` };
    }
    case "user.created": {
      const d = (e as DomainEvent<"user.created">).data;
      // Events from before combinable roles carry one `role`.
      const role = d.roles?.[0] ?? d.role ?? "student";
      return { ...base, text: `A new ${role} joined the academy`, params: { role } };
    }
    default:
      return null;
  }
}

/**
 * Course-channel notifications, so open course pages and editors refresh
 * when a video finishes (or fails) processing.
 */
export function toCourseNotice(event: CloudEvent): { topic: string; data: unknown } | null {
  if (event.type !== "video.ready" && event.type !== "video.failed") return null;
  const d = (event as DomainEvent<"video.ready" | "video.failed">).data;
  if (!d.courseId) return null;
  return { topic: topics.course(event.tenantid, d.courseId), data: { kind: event.type, videoAssetId: d.videoAssetId } };
}

/** Stream handler for the `activity` consumer group: fans feed items out over the real-time hub. */
export function activityHandler(hub: RealtimeHub) {
  return async (event: CloudEvent) => {
    const item = toActivity(event);
    if (item) await hub.publish(topics.activity(event.tenantid), item);
    const notice = toCourseNotice(event);
    if (notice) await hub.publish(notice.topic, notice.data);
  };
}
