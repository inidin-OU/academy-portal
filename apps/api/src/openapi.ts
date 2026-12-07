import { z } from "zod";
import {
  AssignCourseRequest,
  CreateRequirementRequest,
  CreateTeamRequest,
  CreateWebhookRequest,
  InviteUserRequest,
  TeamMembersRequest,
  TrainingReportRequest,
  UpdateEmploymentRequest,
  UpdateRequirementRequest,
  UpdateWebhookRequest,
} from "@academy/contracts";

/**
 * The integration surface as OpenAPI 3.1 (`GET /v1/openapi.json`): what automations, HR tools and
 * own systems need (people, employment, teams and required trainings, reports, courses and
 * assignments, webhooks). Request bodies come from the same zod schemas the routes validate
 * with, so the description cannot drift from what the API accepts. SCIM 2.0 is described by its
 * own discovery endpoints (`/scim/v2/ServiceProviderConfig`, `/Schemas`, `/ResourceTypes`).
 */
interface Operation {
  method: "get" | "post" | "put" | "patch" | "delete";
  path: string;
  tag: string;
  summary: string;
  body?: z.ZodType;
  /** Who may call it, in the platform's permission words. */
  permission?: string;
  created?: boolean;
}

export const integrationOperations: Operation[] = [
  { method: "get", path: "/v1/users", tag: "People", summary: "People of the organisation", permission: "manageOrg" },
  {
    method: "post",
    path: "/v1/users",
    tag: "People",
    summary: "Add a person (invitation email or start password)",
    body: InviteUserRequest,
    permission: "manageOrg",
    created: true,
  },
  {
    method: "get",
    path: "/v1/admin/employment",
    tag: "People",
    summary: "Employment fields of everyone (job title, department, location, employee number, entry date, manager)",
    permission: "manageOrg or manageHr",
  },
  {
    method: "patch",
    path: "/v1/admin/employment/{id}",
    tag: "People",
    summary: "Change a person's employment fields",
    body: UpdateEmploymentRequest,
    permission: "manageOrg or manageHr",
  },
  {
    method: "get",
    path: "/v1/teams",
    tag: "Teams and required trainings",
    summary: "Teams",
    permission: "manageOrg or manageHr",
  },
  {
    method: "post",
    path: "/v1/teams",
    tag: "Teams and required trainings",
    summary: "Create a team",
    body: CreateTeamRequest,
    permission: "manageOrg",
    created: true,
  },
  {
    method: "get",
    path: "/v1/teams/{id}",
    tag: "Teams and required trainings",
    summary: "A team with its members and requirements",
    permission: "manageOrg or manageHr",
  },
  {
    method: "post",
    path: "/v1/teams/{id}/members",
    tag: "Teams and required trainings",
    summary: "Add members",
    body: TeamMembersRequest,
    permission: "manageOrg",
  },
  {
    method: "delete",
    path: "/v1/teams/{id}/members/{userId}",
    tag: "Teams and required trainings",
    summary: "Remove a member",
    permission: "manageOrg",
  },
  {
    method: "post",
    path: "/v1/teams/{id}/requirements",
    tag: "Teams and required trainings",
    summary: "Require a course for the team",
    body: CreateRequirementRequest,
    permission: "manageHr",
    created: true,
  },
  {
    method: "patch",
    path: "/v1/teams/{id}/requirements/{requirementId}",
    tag: "Teams and required trainings",
    summary: "Change a requirement",
    body: UpdateRequirementRequest,
    permission: "manageHr",
  },
  {
    method: "get",
    path: "/v1/me/trainings",
    tag: "Teams and required trainings",
    summary: "The caller's required trainings",
  },
  {
    method: "get",
    path: "/v1/my-team",
    tag: "Teams and required trainings",
    summary: "Required trainings of the people the caller leads",
  },
  {
    method: "post",
    path: "/v1/reports/training/query",
    tag: "Reports",
    summary: "Overdue, expiring or compliance report",
    body: TrainingReportRequest,
  },
  {
    method: "post",
    path: "/v1/reports/training/export",
    tag: "Reports",
    summary: "The same report as CSV",
    body: TrainingReportRequest,
  },
  { method: "get", path: "/v1/courses", tag: "Courses", summary: "Courses the caller can see" },
  { method: "get", path: "/v1/courses/{id}", tag: "Courses", summary: "A course with its modules" },
  {
    method: "post",
    path: "/v1/courses/{id}/assign",
    tag: "Courses",
    summary: "Assign a course to people or classes",
    body: AssignCourseRequest,
    permission: "teach",
  },
  {
    method: "get",
    path: "/v1/courses/{id}/assignments",
    tag: "Courses",
    summary: "Who a course is assigned to",
    permission: "teach",
  },
  {
    method: "get",
    path: "/v1/admin/webhooks",
    tag: "Webhooks",
    summary: "Webhooks and channels",
    permission: "manageOrg",
  },
  {
    method: "post",
    path: "/v1/admin/webhooks",
    tag: "Webhooks",
    summary: "Create a webhook or a Teams/Slack channel (the signing secret is answered once)",
    body: CreateWebhookRequest,
    permission: "manageOrg",
    created: true,
  },
  {
    method: "patch",
    path: "/v1/admin/webhooks/{id}",
    tag: "Webhooks",
    summary: "Change, pause or switch on",
    body: UpdateWebhookRequest,
    permission: "manageOrg",
  },
  { method: "delete", path: "/v1/admin/webhooks/{id}", tag: "Webhooks", summary: "Delete", permission: "manageOrg" },
  {
    method: "post",
    path: "/v1/admin/webhooks/{id}/secret",
    tag: "Webhooks",
    summary: "New signing secret",
    permission: "manageOrg",
  },
  {
    method: "post",
    path: "/v1/admin/webhooks/{id}/test",
    tag: "Webhooks",
    summary: "Send a test event now",
    permission: "manageOrg",
  },
  {
    method: "get",
    path: "/v1/admin/webhooks/{id}/deliveries",
    tag: "Webhooks",
    summary: "The last 100 deliveries",
    permission: "manageOrg",
  },
  {
    method: "post",
    path: "/v1/admin/webhooks/{id}/deliveries/{deliveryId}/retry",
    tag: "Webhooks",
    summary: "Send a delivery again now",
    permission: "manageOrg",
  },
];
