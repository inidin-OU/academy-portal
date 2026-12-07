import { z } from "zod";

/**
 * Domain events follow the CloudEvents 1.0 envelope (HLD §13.1).
 * `tenantid` is a mandatory extension attribute; every consumer filters by it.
 */
export interface CloudEvent<TType extends string = string, TData = unknown> {
  specversion: "1.0";
  id: string;
  type: TType;
  source: string;
  subject?: string;
  time: string;
  datacontenttype: "application/json";
  tenantid: string;
  data: TData;
}

export const eventSchemas = {
  "tenant.created": z.object({ tenantId: z.uuid(), slug: z.string(), name: z.string() }),
  "user.created": z.object({
    userId: z.uuid(),
    email: z.string(),
    role: z.string().optional(),
    roles: z.array(z.string()).optional(),
  }),
  "course.created": z.object({ courseId: z.uuid(), title: z.string(), createdBy: z.uuid() }),
  "course.updated": z.object({ courseId: z.uuid() }),
  "course.published": z.object({ courseId: z.uuid(), title: z.string(), learningObjectIds: z.array(z.uuid()) }),
  "video.uploaded": z.object({ videoAssetId: z.uuid(), learningObjectId: z.uuid().nullable(), sizeBytes: z.number() }),
  "video.ready": z.object({
    videoAssetId: z.uuid(),
    learningObjectId: z.uuid().nullable(),
    courseId: z.uuid().nullable(),
    durationMs: z.number(),
    chapterCount: z.number(),
    transcriptSegments: z.number(),
  }),
  "video.failed": z.object({ videoAssetId: z.uuid(), courseId: z.uuid().nullable(), error: z.string() }),
  "assessment.scored": z.object({
    learningObjectId: z.uuid(),
    userId: z.uuid(),
    kind: z.enum(["quiz", "checkpoint", "practice", "diagnostic", "lab"]),
    score: z.number(),
    passed: z.boolean(),
    skillTags: z.array(z.string()),
  }),
  "lo.completed": z.object({ learningObjectId: z.uuid(), courseId: z.uuid(), userId: z.uuid() }),
  "session.scheduled": z.object({
    sessionId: z.uuid(),
    title: z.string(),
    scheduledStart: z.string(),
    courseId: z.uuid().nullable(),
  }),
  "session.started": z.object({
    sessionId: z.uuid(),
    title: z.string(),
    courseId: z.uuid().nullable(),
    /** Invite-only sessions (e.g. mentoring) stay out of the tenant activity feed. */
    private: z.boolean().optional(),
  }),
  "session.ended": z.object({
    sessionId: z.uuid(),
    title: z.string(),
    courseId: z.uuid().nullable(),
    durationMs: z.number(),
    attendeeCount: z.number(),
    /** Unanswered questions, most upvoted first: input for the AI mentor (HLD §3). */
    unansweredQuestions: z.array(z.object({ id: z.uuid(), text: z.string(), votes: z.number() })),
    polls: z.array(
      z.object({ id: z.uuid(), question: z.string(), totalVotes: z.number(), correctRate: z.number().nullable() }),
    ),
  }),
  "session.recorded": z.object({ sessionId: z.uuid(), videoAssetId: z.uuid(), learningObjectId: z.uuid().nullable() }),
  "poll.closed": z.object({
    sessionId: z.uuid(),
    pollId: z.uuid(),
    question: z.string(),
    results: z.array(z.object({ optionId: z.string(), text: z.string(), votes: z.number() })),
    correctOptionId: z.string().nullable(),
  }),
  // No event for the companion's answers: who asked what stays with the person (ADR 0138).
  "practice.generated": z.object({
    practiceSetId: z.uuid(),
    userId: z.uuid(),
    courseId: z.uuid(),
    focus: z.array(z.string()),
  }),
  "user.erased": z.object({ userId: z.uuid() }),
  "badge.issued": z.object({ badgeId: z.uuid(), userId: z.uuid(), courseId: z.uuid() }),
  "training.completed": z.object({ recordId: z.uuid(), userId: z.uuid(), courseId: z.uuid() }),
  "user.role_changed": z.object({ userId: z.uuid(), from: z.string(), to: z.string() }), // roles joined by ","
  "hub.created": z.object({ hubId: z.uuid(), name: z.string(), createdBy: z.uuid() }),
  "doc.changed": z.object({ docId: z.uuid(), hubId: z.uuid(), kind: z.string(), title: z.string() }),
  "lab.submitted": z.object({
    runId: z.uuid(),
    learningObjectId: z.uuid(),
    userId: z.uuid(),
    score: z.number(),
    passed: z.boolean(),
  }),
  "mentoring.booked": z.object({
    bookingId: z.uuid(),
    mentorId: z.uuid(),
    learnerId: z.uuid(),
    startsAt: z.string(),
    liveSessionId: z.uuid(),
    workspaceId: z.uuid().optional(),
  }),
  "mentoring.cancelled": z.object({ bookingId: z.uuid(), mentorId: z.uuid(), learnerId: z.uuid() }),
  "mastery.updated": z.object({
    userId: z.uuid(),
    skills: z.array(z.object({ key: z.string(), pMastery: z.number(), mastered: z.boolean() })),
  }),
  "lo.published": z.object({
    learningObjectId: z.uuid(),
    courseId: z.uuid(),
    type: z.string(),
    title: z.string(),
    skillTags: z.array(z.string()),
  }),
} as const;

export type EventType = keyof typeof eventSchemas;
export type EventData<T extends EventType> = z.infer<(typeof eventSchemas)[T]>;
export type DomainEvent<T extends EventType = EventType> = CloudEvent<T, EventData<T>>;

/** Event type → bus topic (HLD §13.1 topic table). */
export const eventTopics: Record<EventType, string> = {
  "tenant.created": "identity.v1",
  "user.created": "identity.v1",
  "course.created": "content.v1",
  "course.updated": "content.v1",
  "course.published": "content.v1",
  "lo.published": "content.v1",
  "video.uploaded": "media.v1",
  "video.ready": "media.v1",
  "video.failed": "media.v1",
  "assessment.scored": "assessment.v1",
  "lo.completed": "learning.v1",
  "session.scheduled": "live.session.v1",
  "session.started": "live.session.v1",
  "session.ended": "live.session.v1",
  "session.recorded": "live.session.v1",
  "poll.closed": "engagement.v1",
  "mastery.updated": "learner.state.v1",
  "user.erased": "identity.v1",
  "badge.issued": "learning.v1",
  "training.completed": "learning.v1",
  "user.role_changed": "identity.v1",
  "hub.created": "collab.v1",
  "doc.changed": "collab.v1",
  "lab.submitted": "assessment.v1",
  "mentoring.booked": "mentoring.v1",
  "mentoring.cancelled": "mentoring.v1",
  "practice.generated": "mentor.v1",
};

export function topicFor(type: EventType): string {
  return eventTopics[type];
}

export function isEventType(type: string): type is EventType {
  return Object.hasOwn(eventSchemas, type);
}
