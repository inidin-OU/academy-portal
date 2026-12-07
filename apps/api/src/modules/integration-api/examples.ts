/**
 * An example request and answer for every route of the integration API, shown in the OpenAPI
 * document and the reference page. Each one is checked against the route's schemas when the route
 * is registered, so an example can't drift from what the API accepts and answers.
 */
const ORG = "6f1c2a10-0000-4000-8000-000000000001";
const PERSON = "6f1c2a10-0000-4000-8000-0000000000a1";
const MANAGER = "6f1c2a10-0000-4000-8000-0000000000a2";
const TRAINER = "6f1c2a10-0000-4000-8000-0000000000a3";
const MENTOR = "6f1c2a10-0000-4000-8000-0000000000a4";
const COURSE = "6f1c2a10-0000-4000-8000-0000000000c1";
const PROGRAM = "6f1c2a10-0000-4000-8000-0000000000c2";
const TEAM = "6f1c2a10-0000-4000-8000-0000000000d1";
const CLASS = "6f1c2a10-0000-4000-8000-0000000000e1";
const REQUIREMENT = "6f1c2a10-0000-4000-8000-0000000000f1";
const RECORD = "6f1c2a10-0000-4000-8000-0000000000f2";
const CERTIFICATE = "6f1c2a10-0000-4000-8000-0000000000f3";
const SESSION = "6f1c2a10-0000-4000-8000-0000000000b1";
const WORKSPACE = "6f1c2a10-0000-4000-8000-0000000000b2";
const RUN = "6f1c2a10-0000-4000-8000-000000000101";
const CLIENT = "6f1c2a10-0000-4000-8000-000000000201";
const HOOK = "6f1c2a10-0000-4000-8000-000000000301";
const T = "2026-11-03T08:00:00.000Z";

const person = {
  id: PERSON,
  name: "Ada Lovelace",
  email: "ada@example.com",
  status: "active",
  department: "Research",
  managerId: MANAGER,
  employeeNumber: "E-1042",
  joinedAt: null,
};
const klass = {
  id: CLASS,
  name: "Start November",
  description: "",
  access: "internal",
  courseId: null,
  learners: 12,
  teachers: 1,
  createdAt: T,
};
const requirement = {
  id: REQUIREMENT,
  teamId: TEAM,
  courseId: COURSE,
  kind: "mandatory",
  dueDays: 14,
  recurMonths: 12,
  renewDays: 30,
  createdAt: T,
};
const run = {
  id: RUN,
  title: "Arbeitsschutz im Lager",
  language: "de",
  trainerId: TRAINER,
  status: "running",
  stage: "writing",
  waitReason: null,
  costEur: 0.84,
  costCapEur: 3,
  hardCapEur: null,
  courseId: null,
  courseStatus: null,
  error: null,
  createdAt: T,
  startedAt: T,
  finishedAt: null,
};
const webhook = {
  id: HOOK,
  url: "https://hooks.zapier.com/hooks/standard/123/abc",
  description: "Automation",
  events: ["person.created", "invitation.accepted"],
  format: "json",
  locale: "en",
  team: null,
  secretHint: "whsec_AbCd",
  active: true,
  pausedReason: null,
  createdAt: T,
  lastSuccessAt: null,
  lastFailureAt: null,
  pending: 0,
};
const page = <T>(item: T) => ({ items: [item], next: null });

export const integrationExamples: Record<string, { body?: unknown; response: unknown }> = {
  "POST /v1/integration-oauth/token": {
    body: { grant_type: "client_credentials", scope: "people:write enrollments:write" },
    response: {
      access_token: "acm_3q2…",
      token_type: "Bearer",
      expires_in: 900,
      scope: "people:write enrollments:write",
    },
  },
  "GET /v1/integrations/events": {
    response: { version: 1, events: ["person.created", "invitation.accepted", "course_run.completed"] },
  },
  "GET /v1/integrations/machine-clients": {
    response: {
      clients: [
        { id: CLIENT, name: "n8n onboarding", scopes: ["people:write"], createdAt: T, revokedAt: null, lastUsedAt: T },
      ],
    },
  },
  "POST /v1/integrations/machine-clients": {
    body: {
      name: "n8n onboarding",
      scopes: ["people:write", "teams:write", "requirements:write", "course-runs:write", "enrollments:write"],
    },
    response: {
      client: {
        id: CLIENT,
        name: "n8n onboarding",
        scopes: ["people:write", "teams:write", "requirements:write", "course-runs:write", "enrollments:write"],
        createdAt: T,
        revokedAt: null,
        lastUsedAt: null,
      },
      secret: "kQ9…",
      tokenUrl: "https://api.example.com/v1/integration-oauth/token",
    },
  },
  "DELETE /v1/integrations/machine-clients/{id}": { response: { ok: true } },

  "GET /v1/integration-api/people": { response: page(person) },
  "GET /v1/integration-api/courses": {
    response: page({ id: COURSE, title: "Arbeitsschutz im Lager", status: "published" }),
  },
  "GET /v1/integration-api/training-records": {
    response: page({
      id: RECORD,
      personId: PERSON,
      courseId: COURSE,
      teamId: TEAM,
      status: "open",
      dueAt: T,
      completedAt: null,
      validUntil: null,
    }),
  },
  "GET /v1/integration-api/certificates": {
    response: page({
      id: CERTIFICATE,
      personId: PERSON,
      courseId: COURSE,
      recordId: RECORD,
      issuedAt: T,
      revokedAt: null,
    }),
  },
  "GET /v1/integration-api/teams": {
    response: page({ id: TEAM, name: "Lager Nord", source: "manual", grantsRole: null }),
  },

  "PUT /v1/integration-api/people": {
    body: {
      email: "ada@example.com",
      name: "Ada Lovelace",
      jobTitle: "Analyst",
      department: "Research",
      employeeNumber: "E-1042",
      entryDate: "2026-11-03",
      managerEmail: "grace@example.com",
      invite: true,
    },
    response: { person, created: true, invitation: "sent" },
  },
  "POST /v1/integration-api/enrollments": {
    body: { personId: PERSON, courseId: COURSE, dueAt: "2026-11-30T23:59:00.000Z" },
    response: {
      personId: PERSON,
      courseId: COURSE,
      status: "active",
      dueAt: "2026-11-30T23:59:00.000Z",
      created: true,
    },
  },
  "PUT /v1/integration-api/teams/{id}/members/{personId}": {
    response: { teamId: TEAM, personId: PERSON, changed: true },
  },
  "DELETE /v1/integration-api/teams/{id}/members/{personId}": {
    response: { teamId: TEAM, personId: PERSON, changed: true },
  },

  "GET /v1/integration-api/people/{id}": { response: person },
  "POST /v1/integration-api/people/{id}/invitation": { response: { personId: PERSON, invitation: "sent" } },
  "POST /v1/integration-api/people/{id}/deactivate": {
    response: { person: { ...person, status: "inactive" }, changed: true },
  },
  "POST /v1/integration-api/people/{id}/reactivate": { response: { person, changed: true } },
  "GET /v1/integration-api/classes": { response: page(klass) },
  "POST /v1/integration-api/classes": {
    body: { name: "Start November", access: "internal" },
    response: { ...klass, learners: 0, teachers: 0 },
  },
  "PUT /v1/integration-api/classes/{id}/members/{personId}": {
    body: { role: "learner" },
    response: { classId: CLASS, personId: PERSON, role: "learner", changed: true },
  },
  "DELETE /v1/integration-api/classes/{id}/members/{personId}": {
    response: { classId: CLASS, personId: PERSON, role: null, changed: true },
  },
  "POST /v1/integration-api/classes/{id}/courses": {
    body: { courseId: PROGRAM, dueAt: "2026-12-15T00:00:00.000Z" },
    response: { classId: CLASS, courseId: PROGRAM, dueAt: "2026-12-15T00:00:00.000Z", created: true },
  },
  "GET /v1/integration-api/programs": {
    response: page({ id: PROGRAM, title: "Onboarding Lager", status: "published", courseIds: [COURSE] }),
  },
  "GET /v1/integration-api/requirements": { response: page(requirement) },
  "POST /v1/integration-api/requirements": {
    body: { teamId: TEAM, courseId: COURSE, kind: "mandatory", dueDays: 14, recurMonths: 12 },
    response: requirement,
  },
  "DELETE /v1/integration-api/requirements/{id}": { response: { ok: true } },
  "GET /v1/integration-api/live-sessions": {
    response: page({
      id: SESSION,
      title: "Willkommen im Team",
      courseId: null,
      status: "scheduled",
      scheduledStart: T,
      durationMinutes: 60,
      visibility: "organisation",
      capacity: 30,
      registrations: 8,
    }),
  },
  "PUT /v1/integration-api/live-sessions/{id}/attendees/{personId}": {
    response: { sessionId: SESSION, personId: PERSON, changed: true },
  },
  "DELETE /v1/integration-api/live-sessions/{id}/attendees/{personId}": {
    response: { sessionId: SESSION, personId: PERSON, changed: true },
  },
  "PUT /v1/integration-api/mentoring/pairs": {
    body: { mentorId: MENTOR, menteeId: PERSON },
    response: { workspaceId: WORKSPACE, mentorId: MENTOR, menteeId: PERSON, created: true },
  },

  "POST /v1/integration-api/course-runs": {
    body: {
      trainerEmail: "trainer@example.com",
      title: "Arbeitsschutz im Lager",
      language: "de",
      audience: "new warehouse staff",
      size: "short",
      notes: "Forklifts, shelving, first aid",
    },
    response: { ...run, status: "queued", stage: null, costEur: 0, startedAt: null },
  },
  "GET /v1/integration-api/course-runs": { response: page(run) },
  "GET /v1/integration-api/course-runs/{id}": {
    response: { ...run, status: "waiting", waitReason: "cost", costEur: 3 },
  },
  "POST /v1/integration-api/course-runs/{id}/cancel": { response: { ...run, status: "cancelled", finishedAt: T } },
  "POST /v1/integration-api/course-runs/{id}/publish": {
    response: {
      ...run,
      status: "done",
      stage: null,
      costEur: 2.41,
      courseId: COURSE,
      courseStatus: "published",
      finishedAt: T,
    },
  },
  "PUT /v1/integration-api/courses": {
    body: { title: "Arbeitsschutz im Lager", trainerEmail: "trainer@example.com" },
    response: { course: { id: COURSE, title: "Arbeitsschutz im Lager", status: "draft" }, created: true },
  },

  "GET /v1/integration-api/subscriptions": { response: { items: [webhook] } },
  "POST /v1/integration-api/subscriptions": {
    body: { url: "https://hooks.zapier.com/hooks/standard/123/abc", events: ["person.created", "invitation.accepted"] },
    response: { id: HOOK, webhook, secret: "whsec_AbCdEfGh…" },
  },
  "DELETE /v1/integration-api/subscriptions/{id}": { response: { ok: true } },
};

/** The organisation every example belongs to, for webhook examples. */
export const exampleOrganisation = ORG;
