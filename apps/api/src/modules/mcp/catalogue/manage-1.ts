/** The manage tools, part 1 of 5, in the catalogue's order. */
import { z } from "zod";
import {
  CreateRequirementRequest,
  CreateTeamRequest,
  IntegrationProvider,
  LinkEscoRequest,
  ListModelsRequest,
  ReportSpec,
  RunHrSyncRequest,
  SaveHrEvidenceRequest,
  SaveReportDefinitionRequest,
  TeamMembersRequest,
  UpdatePersonRequest,
  UpdateRequirementRequest,
  UpdateTeamRequest,
} from "@academy/contracts";
import { knowledgeDocumentTools } from "../tools-knowledge.js";
import { id, confirm, empty, admin, hr, teach, learn, NO_SECRETS, withId, team } from "./manage-fields.js";
import type { ToolSpec } from "../tools.js";

export const manageTools1: ToolSpec[] = [
  ...knowledgeDocumentTools,
  // ── People & employment ────────────────────────────────────────────────
  {
    name: "list_users",
    title: "Everyone in the organisation",
    permission: admin,
    method: "GET",
    path: "/v1/users",
    input: empty,
    description:
      "Every person of the organisation with roles, status (invited, active, suspended) and where they come from (portal, HR, SCIM, company sign-in).",
  },
  {
    name: "update_person_profile",
    title: "Change a person's name or email",
    permission: admin,
    method: "PATCH",
    path: "/v1/users/{id}/profile",
    input: UpdatePersonRequest.extend({ id: id("Person") }),
    description:
      "Change a portal-managed person's first and last name and, optionally, email. A new email signs them out everywhere and both addresses are told. People from HR, SCIM or company sign-in are changed there.",
  },
  {
    name: "send_password_reset",
    title: "Send a password reset link",
    permission: admin,
    method: "POST",
    path: "/v1/users/{id}/password-reset",
    input: withId("Person"),
    description:
      "Email a portal-managed person a link to choose a new password. Setting a password for them happens in the portal.",
  },

  // ── Teams & trainings they require ─────────────────────────────────────
  {
    name: "list_teams",
    title: "Teams",
    permission: [admin, hr],
    method: "GET",
    path: "/v1/teams",
    input: empty,
    description:
      "The organisation's teams: members, the role a team gives, its directory group, and how many trainings it requires.",
  },
  {
    name: "get_team",
    title: "A team",
    permission: [admin, hr],
    method: "GET",
    path: "/v1/teams/{id}",
    input: team,
    description:
      "One team with its members and the trainings it requires (mandatory or optional, due days, recurrence).",
  },
  {
    name: "create_team",
    title: "Create a team",
    permission: admin,
    method: "POST",
    path: "/v1/teams",
    input: CreateTeamRequest,
    description:
      "Create a team, optionally giving its members a role while they are in it, or filled from a directory group (Microsoft Entra object id or Google group email; find it with find_directory_groups).",
  },
  {
    name: "update_team",
    title: "Change a team",
    permission: admin,
    method: "PATCH",
    path: "/v1/teams/{id}",
    input: UpdateTeamRequest.extend({ id: id("Team"), confirm }),
    dangerous: true,
    description:
      "Rename a team, change its description, or the role it gives: a changed role is given to or taken from every member, who then sign in again.",
  },
  {
    name: "delete_team",
    title: "Delete a team",
    permission: admin,
    method: "DELETE",
    path: "/v1/teams/{id}",
    input: team.extend({ confirm }),
    dangerous: true,
    description:
      "Delete a team without training records; members lose the role it gave. A team with records can only be emptied.",
  },
  {
    name: "find_directory_groups",
    title: "Find directory groups",
    permission: admin,
    method: "GET",
    path: "/v1/teams/entra-groups",
    input: z.object({
      connectionId: id("Company sign-in connection"),
      q: z.string().max(100).optional().describe("Part of the group's name"),
    }),
    query: ["connectionId", "q"],
    description:
      "Search the groups of the directory behind a company sign-in (Microsoft Entra, or Google Workspace with directory access) to build a team from.",
  },
  {
    name: "sync_team",
    title: "Sync a team with its directory group",
    permission: admin,
    method: "POST",
    path: "/v1/teams/{id}/sync",
    input: team,
    description: "Read a directory team's members from its group now, instead of waiting for the next sync.",
  },
  {
    name: "add_team_members",
    title: "Add people to a team",
    permission: admin,
    method: "POST",
    path: "/v1/teams/{id}/members",
    input: TeamMembersRequest.extend({ id: id("Team") }),
    description: "Add people (user ids from list_users) to a team; they get its role and required trainings.",
  },
  {
    name: "remove_team_member",
    title: "Remove a person from a team",
    permission: admin,
    method: "DELETE",
    path: "/v1/teams/{id}/members/{userId}",
    input: team.extend({ userId: id("Person"), confirm }),
    dangerous: true,
    description:
      "Take a person out of a team: they lose its role and its open trainings; finished rounds stay in their record.",
  },
  {
    name: "add_team_training",
    title: "Require a training of a team",
    permission: hr,
    method: "POST",
    path: "/v1/teams/{id}/requirements",
    input: CreateRequirementRequest.extend({ id: id("Team") }),
    description:
      "HR requires a published course of a team: mandatory or optional, due within days, once or recurring every few months with a renewal window. Members are enrolled and told.",
  },
  {
    name: "update_team_training",
    title: "Change a required training",
    permission: hr,
    method: "PATCH",
    path: "/v1/teams/{id}/requirements/{requirementId}",
    input: UpdateRequirementRequest.extend({ id: id("Team"), requirementId: id("Required training") }),
    description:
      "Change a required training's kind, due days, recurrence or renewal window; people's open rounds follow.",
  },
  {
    name: "remove_team_training",
    title: "Stop requiring a training",
    permission: hr,
    method: "DELETE",
    path: "/v1/teams/{id}/requirements/{requirementId}",
    input: team.extend({ requirementId: id("Required training"), confirm }),
    dangerous: true,
    description: "Stop requiring a course of a team; open rounds close, finished ones stay in the records.",
  },

  // ── Skills ─────────────────────────────────────────────────────────────
  {
    name: "find_esco_skills",
    title: "Find ESCO skills",
    permission: admin,
    method: "GET",
    path: "/v1/admin/skills/{id}/esco",
    input: z.object({
      id: id("Skill"),
      q: z.string().trim().min(2).max(120).describe("Word to search ESCO for"),
      language: z.enum(["de", "en", "fr", "es", "it"]).optional(),
    }),
    query: ["q", "language"],
    description:
      "ESCO skills (the European skills classification) matching a word, to link one of the organisation's skills to.",
  },
  {
    name: "link_esco_skill",
    title: "Link a skill to ESCO",
    permission: admin,
    method: "PUT",
    path: "/v1/admin/skills/{id}/esco",
    input: LinkEscoRequest.extend({ id: id("Skill") }),
    description: "Link a skill to an ESCO skill (uri and label from find_esco_skills), or unlink it with null.",
  },

  // ── Reports & compliance ───────────────────────────────────────────────
  {
    name: "report_options",
    title: "Report builder options",
    permission: learn,
    method: "GET",
    path: "/v1/reports/options",
    input: empty,
    description:
      "What I may report on: the sources (rounds, progress, attendance, evidence), their columns, groupings, states and filters. Only people who report (administrators, HR, team leads) see data.",
  },
  {
    name: "run_report",
    title: "Run a report",
    permission: learn,
    method: "POST",
    path: "/v1/reports/run",
    input: z.object(ReportSpec.shape),
    description:
      "Run a report: a source, its columns (from report_options), filters and an optional grouping. I see only the people I may report on.",
  },
  {
    name: "list_report_definitions",
    title: "Saved reports",
    permission: learn,
    method: "GET",
    path: "/v1/reports/definitions",
    input: empty,
    description:
      "My saved reports and those shared with me, their schedules and recipients, and the ready-made templates.",
  },
  {
    name: "create_report_definition",
    title: "Save a report",
    permission: learn,
    method: "POST",
    path: "/v1/reports/definitions",
    input: z.object(SaveReportDefinitionRequest.shape),
    description:
      "Save a report with a name, optionally shared with others who report, and optionally sent on a schedule to recipients who report in the organisation.",
  },
  {
    name: "update_report_definition",
    title: "Change a saved report",
    permission: learn,
    method: "PUT",
    path: "/v1/reports/definitions/{id}",
    input: z.object({ ...SaveReportDefinitionRequest.shape, id: id("Saved report") }),
    description: "Replace a saved report I own (send all fields).",
  },
  {
    name: "delete_report_definition",
    title: "Delete a saved report",
    permission: learn,
    method: "DELETE",
    path: "/v1/reports/definitions/{id}",
    input: withId("Saved report").extend({ confirm }),
    dangerous: true,
    description: "Delete a saved report I own; its schedule stops.",
  },
  {
    name: "compliance_overview",
    title: "Compliance with required trainings",
    permission: [teach, hr],
    method: "GET",
    path: "/v1/compliance",
    input: empty,
    description:
      "Every required training with how many people are done, still have time, or are overdue. Trainers see those of their own courses.",
  },
  {
    name: "compliance_requirement",
    title: "Compliance of one required training",
    permission: [teach, hr],
    method: "GET",
    path: "/v1/compliance/requirements/{id}",
    input: withId("Required training"),
    description: "One required training with each person's state, due date and last result.",
  },
  {
    name: "compliance_person",
    title: "A person's required trainings",
    permission: [teach, hr],
    method: "GET",
    path: "/v1/compliance/people/{userId}",
    input: z.object({ userId: id("Person") }),
    description: "Every round of a person's required trainings that I may see, with dates and results.",
  },

  // ── HR connection ──────────────────────────────────────────────────────
  {
    name: "hr_connection",
    title: "HR system connection",
    permission: admin,
    method: "GET",
    path: "/v1/admin/hr",
    input: empty,
    description: `The connected HR system (Personio, HiBob, Factorial, OrangeHRM, a file, a connector …), its schedule, field mapping and recent runs. Credentials are never returned; ${NO_SECRETS}`,
  },
  {
    name: "hr_fields",
    title: "Fields of the HR system",
    permission: admin,
    method: "GET",
    path: "/v1/admin/hr/fields",
    input: empty,
    description: "The fields the connected HR system offers, to map to people's data.",
  },
  {
    name: "preview_hr_sync",
    title: "Preview an HR sync",
    permission: admin,
    method: "POST",
    path: "/v1/admin/hr/preview",
    input: empty,
    description:
      "What a sync would do now (create, update, deactivate, reactivate people), without changing anything. The first real run needs a current preview.",
  },
  {
    name: "run_hr_sync",
    title: "Run the HR sync now",
    permission: admin,
    method: "POST",
    path: "/v1/admin/hr/run",
    input: RunHrSyncRequest.extend({ confirm }),
    dangerous: true,
    description:
      "Apply the HR system's changes now: people are created, changed, deactivated or reactivated. The first run needs previewRunId from preview_hr_sync and starts the daily runs. Show the preview and ask first.",
  },
  {
    name: "hr_run_items",
    title: "What an HR run did",
    permission: admin,
    method: "GET",
    path: "/v1/admin/hr/runs/{id}/items",
    input: withId("HR run"),
    description: "Each person an HR run (or preview) touched: the action, changed fields and errors first.",
  },
  {
    name: "start_hr_oauth",
    title: "Allow OrangeHRM access",
    permission: admin,
    method: "POST",
    path: "/v1/admin/hr/oauth/start",
    input: empty,
    description:
      "Start OrangeHRM's one-time permission: returns a link for the administrator to open in the browser within ten minutes.",
  },
  {
    name: "disconnect_hr",
    title: "Disconnect the HR system",
    permission: admin,
    method: "DELETE",
    path: "/v1/admin/hr",
    input: z.object({ confirm }),
    dangerous: true,
    description: "Disconnect the HR system: its credentials and runs go; people stay as they are.",
  },
  {
    name: "remove_hr_webhook",
    title: "Remove the HR webhook",
    permission: admin,
    method: "DELETE",
    path: "/v1/admin/hr/hook",
    input: z.object({ confirm }),
    dangerous: true,
    description:
      "Stop taking the HR system's webhooks; the daily run keeps people up to date. Setting the webhook up again needs its signing secret, in the portal.",
  },
  {
    name: "hr_evidence",
    title: "Training evidence sent to HR",
    permission: admin,
    method: "GET",
    path: "/v1/admin/hr/evidence",
    input: empty,
    description: "Whether finished trainings go back to the HR system, how, and which rounds failed.",
  },
  {
    name: "hr_evidence_targets",
    title: "Where HR keeps evidence",
    permission: admin,
    method: "GET",
    path: "/v1/admin/hr/evidence/targets",
    input: empty,
    description:
      "The HR system's document categories (Personio) or custom tables and columns (HiBob) to send evidence to.",
  },
  {
    name: "save_hr_evidence",
    title: "Send training evidence to HR",
    permission: admin,
    method: "PUT",
    path: "/v1/admin/hr/evidence",
    input: SaveHrEvidenceRequest,
    description:
      "Switch sending finished trainings to the HR system on or off: with the certificate PDF, only mandatory ones, and where (category, table and columns, author). Starts from today.",
  },
  {
    name: "retry_hr_evidence",
    title: "Send evidence to HR again",
    permission: admin,
    method: "POST",
    path: "/v1/admin/hr/evidence/{recordId}/retry",
    input: z.object({ recordId: id("Training record") }),
    description: "Try a failed round's evidence again with the next sweep.",
  },

  // ── Integrations & apps ────────────────────────────────────────────────
  {
    name: "list_integrations",
    title: "Integrations",
    permission: admin,
    method: "GET",
    path: "/v1/admin/integrations",
    input: empty,
    description: `The organisation's integrations (language model, speech, embeddings, video avatars, translation, pictures): connected or not, account, model, key hint. ${NO_SECRETS}`,
  },
  {
    name: "list_integration_models",
    title: "Models of an integration",
    permission: admin,
    method: "POST",
    path: "/v1/admin/integrations/{provider}/models",
    input: ListModelsRequest.omit({ apiKey: true }).extend({ provider: IntegrationProvider }),
    description:
      "The models the stored key may use for the language model (llm), speech or embeddings, newest first, to pick one in the portal.",
  },
];
