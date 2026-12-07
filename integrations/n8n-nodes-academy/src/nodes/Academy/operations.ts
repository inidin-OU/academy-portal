/** The Academy node's operations: per resource, the request each one makes. */
import { type IDataObject, type IHttpRequestMethods, type INodeProperties } from "n8n-workflow";
import { day } from "../../lib/academy.js";

export const show = (resource: string[], operation: string[]) => ({ show: { resource, operation } });
export const id = (value: unknown) => encodeURIComponent(String(value ?? "").trim());
export const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
export const iso = (value: unknown) => new Date(String(value)).toISOString();

export type Param = (name: string, fallback?: unknown) => unknown;

/** One call of the node: resource and operation as shown in n8n, and how they map to the automation API (v1). */
export interface Operation {
  resource: string;
  value: string;
  name: string;
  action: string;
  description?: string;
  method: IHttpRequestMethods;
  path: (p: Param) => string;
  body?: (p: Param) => IDataObject;
  /** A list read page by page; the filters go into the query. */
  list?: (p: Param) => IDataObject;
}

export const extra = (p: Param) => p("additionalFields", {}) as IDataObject;
export const filters = (p: Param) => {
  const f = p("filters", {}) as IDataObject;
  return Object.fromEntries(
    Object.entries(f)
      .filter(([, v]) => v !== "" && v !== undefined)
      .map(([k, v]) => [k, k === "from" ? iso(v) : text(v) || v]),
  );
};
/** The optional fields that are set, trimmed; empty ones are left out. */
export const optional = (fields: IDataObject, keys: string[]) =>
  Object.fromEntries(
    keys
      .filter((k) => fields[k] !== undefined && fields[k] !== "")
      .map((k) => [k, typeof fields[k] === "string" ? text(fields[k]) : fields[k]]),
  );
export const trainer = (who: unknown) =>
  String(who ?? "").includes("@") ? { trainerEmail: text(who) } : { trainerId: text(who) };

export const OPERATIONS: Operation[] = [
  // People
  {
    resource: "person",
    value: "upsert",
    name: "Create or Update",
    action: "Create or update a person",
    description: "Find a person by email; create them as a learner if they are new",
    method: "PUT",
    path: () => "/v1/integration-api/people",
    body: (p) => {
      const f = extra(p);
      const body: IDataObject = {
        email: text(p("email")),
        ...optional(f, ["jobTitle", "department", "location", "employeeNumber", "managerEmail"]),
      };
      const name = text(p("name", ""));
      if (name) body.name = name;
      if (f.entryDate) body.entryDate = day(String(f.entryDate));
      if (f.invite === true) body.invite = true;
      return body;
    },
  },
  {
    resource: "person",
    value: "getAll",
    name: "Get Many",
    action: "Get many people",
    description: "All people, or those with an email address or employee number",
    method: "GET",
    path: () => "/v1/integration-api/people",
    list: filters,
  },
  {
    resource: "person",
    value: "invite",
    name: "Send Invitation",
    action: "Send a person their invitation",
    description: "Again, for someone who hasn't signed in yet",
    method: "POST",
    path: (p) => `/v1/integration-api/people/${id(p("personId"))}/invitation`,
  },
  {
    resource: "person",
    value: "deactivate",
    name: "Deactivate",
    action: "Deactivate a person",
    description: "Their sessions end and open trainings drop (offboarding)",
    method: "POST",
    path: (p) => `/v1/integration-api/people/${id(p("personId"))}/deactivate`,
  },
  {
    resource: "person",
    value: "reactivate",
    name: "Reactivate",
    action: "Reactivate a person",
    method: "POST",
    path: (p) => `/v1/integration-api/people/${id(p("personId"))}/reactivate`,
  },
  // Courses and programmes
  {
    resource: "course",
    value: "getAll",
    name: "Get Many",
    action: "Get many courses",
    method: "GET",
    path: () => "/v1/integration-api/courses",
    list: filters,
  },
  {
    resource: "course",
    value: "findOrCreate",
    name: "Find or Create",
    action: "Find or create a course",
    description: "Find a course by its title; create it as a draft if there is none",
    method: "PUT",
    path: () => "/v1/integration-api/courses",
    body: (p) => {
      const f = extra(p);
      return { title: text(p("title")), ...optional(f, ["summary"]), ...(text(f.trainer) ? trainer(f.trainer) : {}) };
    },
  },
  {
    resource: "program",
    value: "getAll",
    name: "Get Many",
    action: "Get many programmes",
    method: "GET",
    path: () => "/v1/integration-api/programs",
    list: () => ({}),
  },
  {
    resource: "enrollment",
    value: "create",
    name: "Create",
    action: "Enrol a person in a course",
    description: "A course or a programme, with an optional due date",
    method: "POST",
    path: () => "/v1/integration-api/enrollments",
    body: (p) => ({
      personId: text(p("personId")),
      courseId: text(p("courseId")),
      ...(extra(p).dueAt ? { dueAt: iso(extra(p).dueAt) } : {}),
    }),
  },
  // Classes
  {
    resource: "class",
    value: "create",
    name: "Create",
    action: "Create a class",
    method: "POST",
    path: () => "/v1/integration-api/classes",
    body: (p) => ({ name: text(p("name")), ...optional(extra(p), ["description", "access"]) }),
  },
  {
    resource: "class",
    value: "getAll",
    name: "Get Many",
    action: "Get many classes",
    method: "GET",
    path: () => "/v1/integration-api/classes",
    list: () => ({}),
  },
  {
    resource: "class",
    value: "addMember",
    name: "Add Member",
    action: "Put a person in a class",
    method: "PUT",
    path: (p) => `/v1/integration-api/classes/${id(p("classId"))}/members/${id(p("personId"))}`,
    body: (p) => ({ role: p("role", "learner") as string }),
  },
  {
    resource: "class",
    value: "removeMember",
    name: "Remove Member",
    action: "Take a person out of a class",
    method: "DELETE",
    path: (p) => `/v1/integration-api/classes/${id(p("classId"))}/members/${id(p("personId"))}`,
  },
  {
    resource: "class",
    value: "assignCourse",
    name: "Assign Course",
    action: "Assign a course to a class",
    description: "A course or a programme, with an optional due date",
    method: "POST",
    path: (p) => `/v1/integration-api/classes/${id(p("classId"))}/courses`,
    body: (p) => ({ courseId: text(p("courseId")), ...(extra(p).dueAt ? { dueAt: iso(extra(p).dueAt) } : {}) }),
  },
  // Teams and required trainings
  {
    resource: "team",
    value: "addMember",
    name: "Add Member",
    action: "Add a person to a team",
    method: "PUT",
    path: (p) => `/v1/integration-api/teams/${id(p("teamId"))}/members/${id(p("personId"))}`,
  },
  {
    resource: "team",
    value: "getAll",
    name: "Get Many",
    action: "Get many teams",
    method: "GET",
    path: () => "/v1/integration-api/teams",
    list: () => ({}),
  },
  {
    resource: "team",
    value: "removeMember",
    name: "Remove Member",
    action: "Remove a person from a team",
    method: "DELETE",
    path: (p) => `/v1/integration-api/teams/${id(p("teamId"))}/members/${id(p("personId"))}`,
  },
  {
    resource: "requirement",
    value: "create",
    name: "Create",
    action: "Give a team a required training",
    description: "Everyone in the team gets rounds of the course",
    method: "POST",
    path: () => "/v1/integration-api/requirements",
    body: (p) => ({
      teamId: text(p("teamId")),
      courseId: text(p("courseId")),
      kind: p("kind", "mandatory") as string,
      ...optional(extra(p), ["dueDays", "recurMonths", "renewDays"]),
    }),
  },
  {
    resource: "requirement",
    value: "getAll",
    name: "Get Many",
    action: "Get many required trainings",
    method: "GET",
    path: () => "/v1/integration-api/requirements",
    list: filters,
  },
  {
    resource: "requirement",
    value: "delete",
    name: "Delete",
    action: "End a required training",
    description: "Open rounds drop; records stay",
    method: "DELETE",
    path: (p) => `/v1/integration-api/requirements/${id(p("requirementId"))}`,
  },
  {
    resource: "certificate",
    value: "getAll",
    name: "Get Many",
    action: "Get many certificates",
    method: "GET",
    path: () => "/v1/integration-api/certificates",
    list: () => ({}),
  },
  {
    resource: "trainingRecord",
    value: "getAll",
    name: "Get Many",
    action: "Get many training records",
    method: "GET",
    path: () => "/v1/integration-api/training-records",
    list: () => ({}),
  },
  // Live sessions and mentoring
  {
    resource: "liveSession",
    value: "getAll",
    name: "Get Many",
    action: "Get many live sessions",
    method: "GET",
    path: () => "/v1/integration-api/live-sessions",
    list: filters,
  },
  {
    resource: "liveSession",
    value: "register",
    name: "Register Person",
    action: "Register a person for a live session",
    method: "PUT",
    path: (p) => `/v1/integration-api/live-sessions/${id(p("sessionId"))}/attendees/${id(p("personId"))}`,
  },
  {
    resource: "liveSession",
    value: "unregister",
    name: "Unregister Person",
    action: "Cancel a person's registration",
    method: "DELETE",
    path: (p) => `/v1/integration-api/live-sessions/${id(p("sessionId"))}/attendees/${id(p("personId"))}`,
  },
  {
    resource: "mentoring",
    value: "pair",
    name: "Pair",
    action: "Pair a mentor with a mentee",
    method: "PUT",
    path: () => "/v1/integration-api/mentoring/pairs",
    body: (p) => ({ mentorId: text(p("mentorId")), menteeId: text(p("menteeId")) }),
  },
  // Courses on request
  {
    resource: "courseRun",
    value: "create",
    name: "Create",
    action: "Have a course written",
    description: "The course factory writes it for a trainer, within the organisation's budget",
    method: "POST",
    path: () => "/v1/integration-api/course-runs",
    body: (p) => ({
      ...trainer(p("trainer")),
      title: text(p("title")),
      ...optional(extra(p), [
        "language",
        "audience",
        "level",
        "size",
        "notes",
        "approveObjectives",
        "costCap",
        "hardCap",
      ]),
    }),
  },
  {
    resource: "courseRun",
    value: "get",
    name: "Get",
    action: "Get a course run",
    method: "GET",
    path: (p) => `/v1/integration-api/course-runs/${id(p("runId"))}`,
  },
  {
    resource: "courseRun",
    value: "getAll",
    name: "Get Many",
    action: "Get many course runs",
    method: "GET",
    path: () => "/v1/integration-api/course-runs",
    list: () => ({}),
  },
  {
    resource: "courseRun",
    value: "cancel",
    name: "Cancel",
    action: "Cancel a course run",
    method: "POST",
    path: (p) => `/v1/integration-api/course-runs/${id(p("runId"))}/cancel`,
  },
  {
    resource: "courseRun",
    value: "publish",
    name: "Publish Course",
    action: "Publish the course a run wrote",
    description: "So it can be assigned",
    method: "POST",
    path: (p) => `/v1/integration-api/course-runs/${id(p("runId"))}/publish`,
  },
];

export const RESOURCES: { name: string; value: string }[] = [
  { name: "Certificate", value: "certificate" },
  { name: "Class", value: "class" },
  { name: "Course", value: "course" },
  { name: "Course Run", value: "courseRun" },
  { name: "Enrollment", value: "enrollment" },
  { name: "Live Session", value: "liveSession" },
  { name: "Mentoring", value: "mentoring" },
  { name: "Person", value: "person" },
  { name: "Program", value: "program" },
  { name: "Required Training", value: "requirement" },
  { name: "Team", value: "team" },
  { name: "Training Record", value: "trainingRecord" },
];

export const operations: INodeProperties[] = RESOURCES.map(({ value: resource }) => {
  const own = OPERATIONS.filter((o) => o.resource === resource);
  return {
    displayName: "Operation",
    name: "operation",
    type: "options",
    noDataExpression: true,
    displayOptions: { show: { resource: [resource] } },
    options: own
      .map((o) => ({
        name: o.name,
        value: o.value,
        action: o.action,
        ...(o.description ? { description: o.description } : {}),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    default: own[0]!.value,
  };
});
