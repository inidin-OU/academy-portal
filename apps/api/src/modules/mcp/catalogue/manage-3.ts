/** The manage tools, part 3 of 5, in the catalogue's order. */
import { z } from "zod";
import {
  CourseAudiencePreview,
  CourseDownloadsRequest,
  CourseVideosRequest,
  AiUsageQuery,
  ListAiProviderModelsRequest,
  ListAiVoicesRequest,
  OrgCourseSettings,
  SaveAiRoutingRequest,
  TeamCourseRequest,
  UpdateAiConnectionRequest,
  OrgEnvironmentSettings,
  DataProcessingDetails,
} from "@academy/contracts";
import { id, confirm, paid, aiBudget, empty, admin, finance, hr, teach, NO_SECRETS, withId } from "./manage-fields.js";
import type { ToolSpec } from "../tools.js";

export const manageTools3: ToolSpec[] = [
  {
    name: "set_knowledge_for_learners",
    title: "Knowledge for learners on or off",
    permission: admin,
    method: "PUT",
    path: "/v1/admin/knowledge-for-learners",
    input: z.object({ enabled: z.boolean() }),
    description:
      "Let learners ask the companion about the organisation's knowledge, or not. Needs knowledge sources on.",
  },
  {
    name: "course_knowledge_audience",
    title: "Who could take a course from knowledge",
    permission: teach,
    method: "POST",
    path: "/v1/knowledge/course-audience",
    input: CourseAudiencePreview,
    description:
      "Before drafting: who could take a course made from these topics and documents, by the documents' read permissions.",
  },

  // ── AI for the organisation ────────────────────────────────────────────
  {
    name: "ai_setup",
    title: "The organisation's AI",
    permission: admin,
    method: "GET",
    path: "/v1/admin/ai",
    input: empty,
    description: `The AI providers with their models per role, budgets, prices and checks, and which providers serve each task in which order. ${NO_SECRETS}`,
  },
  {
    name: "ai_speech_languages",
    title: "Languages the assistants speak",
    permission: admin,
    method: "GET",
    path: "/v1/admin/ai/speech-languages",
    input: empty,
    description:
      "Per portal language whether one of the organisation's providers reading the companion's answers reads it aloud, and which. In a language none reads, the assistants speak English with its people; without any speech output they write in every language.",
  },
  {
    name: "ai_usage",
    title: "The organisation's AI use per provider and model",
    permission: admin,
    method: "GET",
    path: "/v1/admin/ai/usage",
    input: AiUsageQuery,
    description:
      "What each AI provider (one key) served over the last days, per model and task: calls, tokens, seconds of audio, characters read aloud, cost, when last used and how many calls came after a fallback. Shows which model a task really ran on, a live conversation's for one. With it, over the same days and for the organisation's own providers only: the models given up before another answered (`fallbacks`, per task, model and reason code) and the total outages, when every model of a task failed (`outages`, per chain and reasons, with count, first and last time). Codes only, no content.",
  },
  {
    name: "update_ai_connection",
    title: "Change an AI provider",
    permission: admin,
    method: "PATCH",
    path: "/v1/admin/ai/connections/{id}",
    input: UpdateAiConnectionRequest.omit({ apiKey: true, endpoint: true }).extend({ id: id("AI provider") }),
    description: `Change an AI provider's name, monthly budget, prices, voice or model per role (null removes one); new models are checked with the vendor first. A new key or address is entered in the portal (the stored key would go to a new address).`,
  },
  {
    name: "delete_ai_connection",
    title: "Remove an AI provider",
    permission: admin,
    method: "DELETE",
    path: "/v1/admin/ai/connections/{id}",
    input: withId("AI provider").extend({ confirm }),
    dangerous: true,
    description: "Remove an AI provider with its key; tasks it served fall to the next provider in their order.",
  },
  {
    name: "check_ai_connection",
    title: "Check an AI provider",
    permission: admin,
    method: "POST",
    path: "/v1/admin/ai/connections/{id}/check",
    input: withId("AI provider"),
    description:
      "Ask every model of the provider again with a tiny request (after an outage, or to see whether the key still works).",
  },
  {
    name: "list_ai_models",
    title: "Models an AI provider offers",
    permission: admin,
    method: "POST",
    path: "/v1/admin/ai/models/list",
    input: ListAiProviderModelsRequest.omit({ apiKey: true }),
    description:
      "The models of a kind (chat, embeddings, speech …) a connected provider's stored key may use (connectionId), or an own server's (vendor compatible with endpoint), newest first.",
  },
  {
    name: "list_ai_voices",
    title: "Voices an AI provider offers",
    permission: admin,
    method: "POST",
    path: "/v1/admin/ai/voices/list",
    input: ListAiVoicesRequest.omit({ apiKey: true }),
    description: "The voices a connected provider's speech output may read with (connectionId), to pick one.",
  },
  {
    name: "save_ai_routing",
    title: "Order AI providers per task",
    permission: admin,
    method: "PUT",
    path: "/v1/admin/ai/routing",
    input: SaveAiRoutingRequest,
    description:
      "Set which providers serve each task, in order (send all tasks: one left out has none of its own); the default needs one as soon as any text task has some.",
  },
  {
    name: "ai_for_learners",
    title: "AI for learners",
    permission: admin,
    method: "GET",
    path: "/v1/admin/ai-for-learners",
    input: empty,
    description: "Whether the organisation's learners may use its AI (the companion and practice).",
  },
  {
    name: "set_ai_for_learners",
    title: "AI for learners on or off",
    permission: admin,
    method: "PUT",
    path: "/v1/admin/ai-for-learners",
    input: z.object({ enabled: z.boolean(), confirm: aiBudget }),
    dangerous: true,
    description: "Let the organisation's learners use its AI (on its budget), or not.",
  },
  {
    name: "ai_functions",
    title: "AI functions that assess people",
    permission: admin,
    method: "GET",
    path: "/v1/admin/ai-functions",
    input: empty,
    description:
      "Which AI functions that assess people are on for the organisation: placement, learning evidence, language feedback (ADR 0291). They are switched in the portal only.",
  },
  {
    name: "staff_estimate",
    title: "Learning estimate for staff",
    permission: hr,
    method: "GET",
    path: "/v1/admin/staff-estimate",
    input: empty,
    description:
      "Whether the organisation shows staff (skill matrix, skill development, course analytics, exports) the learning estimate of its people, and who confirmed it isn't used to evaluate performance (ADR 0328). It is switched and confirmed in the portal only.",
  },
  {
    name: "ai_function_recipients",
    title: "Who receives each AI function's data",
    permission: admin,
    method: "GET",
    path: "/v1/admin/ai-functions/recipients",
    input: empty,
    description:
      "Per AI function (system card): the vendors of the organisation's AI providers for its tasks and the connected services that receive its data, for the text that informs employees (ADR 0318).",
  },
  {
    name: "voice_minutes",
    title: "Speaking minutes per person",
    permission: admin,
    method: "GET",
    path: "/v1/admin/voice-minutes",
    input: empty,
    description: "Minutes a day each person may speak with the AI in the conversation mode (null: no limit).",
  },
  {
    name: "set_voice_minutes",
    title: "Set speaking minutes per person",
    permission: admin,
    method: "PUT",
    path: "/v1/admin/voice-minutes",
    input: z.object({
      perPerson: z.number().int().min(0).max(600).nullable().describe("Minutes a day per person; null for no limit"),
      confirm: aiBudget,
    }),
    dangerous: true,
    description:
      "Set how many minutes a day each person may speak with the AI in the conversation mode, on the organisation's AI budget.",
  },

  // ── Course factory for the organisation ────────────────────────────────
  {
    name: "course_request_settings",
    title: "Course order settings",
    permission: teach,
    method: "GET",
    path: "/v1/admin/course-requests",
    input: empty,
    description:
      "Whether people may order courses from the factory, the cost cap and hard cap per course, courses per person a month, and downloads.",
  },
  {
    name: "save_course_request_settings",
    title: "Change course order settings",
    permission: admin,
    method: "PUT",
    path: "/v1/admin/course-requests",
    input: OrgCourseSettings.extend({ confirm: aiBudget }),
    dangerous: true,
    description:
      "Set whether people may order courses, the cost cap and hard cap (euros of the organisation's AI per course), courses per person a month, and downloads.",
  },
  {
    name: "list_team_course_orders",
    title: "Courses ordered for teams",
    permission: teach,
    method: "GET",
    path: "/v1/admin/kit-orders",
    input: empty,
    description:
      "The courses the course factory is making or made for the organisation's teams: step (designing, writing the blocks, making the course), state, the draft course once made.",
  },
  {
    name: "order_team_course",
    title: "Have a course made for teams",
    permission: teach,
    method: "POST",
    path: "/v1/admin/kit-orders",
    input: TeamCourseRequest.extend({ confirm: paid }),
    dangerous: true,
    description:
      "Have the course factory make a course for the organisation's teams on its AI, within its caps per course: it takes the organisation's topic for it or creates one, writes and checks what is missing, and leaves a draft course to check and publish. Name the cap and ask first.",
  },
  {
    name: "cancel_team_course_order",
    title: "Cancel a course ordered for teams",
    permission: teach,
    method: "POST",
    path: "/v1/admin/kit-orders/{id}/cancel",
    input: withId("Order").extend({ confirm }),
    dangerous: true,
    description: "Stop making a course for teams; what it spent stays spent.",
  },
  {
    name: "course_audio_versions",
    title: "Audio versions of a course",
    permission: teach,
    method: "GET",
    path: "/v1/admin/courses/{id}/audio",
    input: z.object({ id: id("Course") }),
    description:
      "Which audio versions of one of the organisation's courses are switched on, and whether each is ready or failed (with why).",
  },
  {
    name: "make_course_audio",
    title: "Make an audio version of a course",
    permission: teach,
    method: "POST",
    path: "/v1/admin/courses/{id}/audio",
    input: z.object({ id: id("Course"), style: z.enum(["read", "narrated", "dialog"]), confirm }),
    dangerous: true,
    description:
      "Switch on an audio version of one of the organisation's courses, made in the background with the organisation's own AI (its speech provider and, for a script, its language model): read = the lessons read as they stand, narrated = a script for listening by one voice, dialog = a conversation of two voices. Costs land on the organisation's providers.",
  },
  {
    name: "narrate_course",
    title: "Read a course aloud",
    permission: teach,
    method: "POST",
    path: "/v1/admin/courses/{id}/narrate",
    input: withId("Course").extend({ confirm: aiBudget }),
    dangerous: true,
    description:
      "Have the organisation's AI voice read the course's lessons aloud (in batches: call again while some remain).",
  },
  {
    name: "illustrate_course",
    title: "Illustrate a course",
    permission: teach,
    method: "POST",
    path: "/v1/admin/courses/{id}/illustrate",
    input: withId("Course"),
    description:
      "Add free pictures from Wikimedia Commons to the course's lessons (in batches: call again while some remain).",
  },
  {
    name: "make_course_videos",
    title: "Make avatar videos for a course",
    permission: teach,
    method: "POST",
    path: "/v1/admin/courses/{id}/videos",
    input: CourseVideosRequest.extend({ id: id("Course"), confirm: paid }),
    dangerous: true,
    description:
      "Have HeyGen or Synthesia make avatar videos of the course's lessons on the organisation's account (test: true for a watermarked trial). This uses paid video credits: ask first.",
  },
  {
    name: "course_downloads",
    title: "Downloads of a course",
    permission: teach,
    method: "GET",
    path: "/v1/admin/courses/{id}/downloads",
    input: withId("Course"),
    description:
      "Whether learners may download the course's material: the course's own setting (null: as the organisation) and the organisation's.",
  },
  {
    name: "set_course_downloads",
    title: "Allow downloads of a course",
    permission: teach,
    method: "PUT",
    path: "/v1/admin/courses/{id}/downloads",
    input: CourseDownloadsRequest.extend({ id: id("Course") }),
    description: "Allow or forbid downloading the course's material, or follow the organisation (null).",
  },

  // ── Organisation ───────────────────────────────────────────────────────
  {
    name: "organisation_profile",
    title: "The organisation's profile",
    permission: admin,
    method: "GET",
    path: "/v1/admin/organisation",
    input: empty,
    description: "The organisation's name, address, public profile, logo and listed trainers.",
  },
  {
    name: "organisation_todos",
    title: "The organisation's to-dos",
    permission: admin,
    method: "GET",
    path: "/v1/admin/todos",
    input: empty,
    description:
      "What the organisation's administrators still have to do, such as adding the organisation's privacy notice under Legal texts (ADR 0312); a to-do is gone once it is done.",
  },
  {
    name: "remove_organisation_logo",
    title: "Remove the organisation's logo",
    permission: admin,
    method: "DELETE",
    path: "/v1/admin/organisation/logo",
    input: z.object({ confirm }),
    dangerous: true,
    description: "Remove the organisation's logo; a new one is uploaded in the portal.",
  },
  {
    name: "remove_portal_logo",
    title: "Remove the portal's own logo",
    permission: admin,
    method: "DELETE",
    path: "/v1/admin/branding/logo",
    input: z.object({ confirm }),
    dangerous: true,
    description:
      "Remove the portal's own logo; the portal then shows the logo of the organisation's public page, or the platform's when there is none.",
  },
  {
    name: "organisation_contracts",
    title: "The organisation's contracts",
    permission: admin,
    method: "GET",
    path: "/v1/admin/organisation/contracts",
    input: empty,
    description:
      "The organisation's contracts with the operator of the Academy: the Terms for Organisations (ADR 0260) and the data processing agreement (Art. 28 GDPR, ADR 0257), each with its text, its current version, open points and the version accepted last, and the organisation's details (saved or suggested). Accepting is done by a global administrator in the portal.",
  },
  {
    name: "save_contract_details",
    title: "Save the details for the organisation's contracts",
    permission: admin,
    method: "PUT",
    path: "/v1/admin/organisation/contracts/details",
    input: DataProcessingDetails,
    description:
      "Save the organisation's details that go into its contracts: legal name, address, registration and VAT numbers, representative, data protection contact and officer, further people who may give instructions, and whether special categories of data are processed. Show them to the user before saving.",
  },

  // ── Plan & usage ───────────────────────────────────────────────────────
  {
    name: "lab_environment_settings",
    title: "What lab environments may use",
    permission: admin,
    method: "GET",
    path: "/v1/admin/lab-environment-settings",
    input: empty,
    description:
      "The building blocks and resource classes your organisation's trainers may compose lab environments of (null: all).",
  },
  {
    name: "save_lab_environment_settings",
    title: "Set what lab environments may use",
    permission: admin,
    method: "PUT",
    path: "/v1/admin/lab-environment-settings",
    input: OrgEnvironmentSettings,
    description:
      "Allow only these building blocks and resource classes for your organisation's lab environments; null allows all of them.",
  },
  {
    name: "organisation_lab_usage",
    title: "The organisation's lab use",
    permission: admin,
    method: "GET",
    path: "/v1/admin/lab-usage",
    input: empty,
    description:
      "This month's lab sessions of the organisation: learning hours, peak sessions, refused starts and the median wait; with an own pool also its nodes.",
  },
  {
    name: "organisation_plan",
    title: "Plan and usage",
    permission: finance,
    method: "GET",
    path: "/v1/admin/plan",
    input: empty,
    description:
      "The organisation's plan, learners included and extra packs, quotas and this month's usage, the subscription and the plans on offer.",
  },
];
