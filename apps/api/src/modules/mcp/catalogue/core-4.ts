/** The core tools, part 4 of 7, in the catalogue's order. */
import { z } from "zod";
import { SaveLiveResource } from "@academy/contracts";
import { AddPrerequisiteRequest, StartConversationRequest } from "@academy/contracts";
import type { ToolSpec } from "../tools.js";
import { id, empty } from "./core-fields.js";

export const coreTools4: ToolSpec[] = [
  {
    name: "list_messages",
    title: "My messages",
    description:
      "My conversations in the Academy's messages (with trainers, classmates, the organisation), newest first, with how many are unread.",
    method: "GET",
    path: "/v1/inbox",
    permission: "learn",
    input: empty,
  },
  {
    name: "read_conversation",
    title: "Read a conversation",
    description:
      "All messages of one conversation, who takes part, and when the others last read it (readBy). Reading it marks it read, and the others see that.",
    method: "GET",
    path: "/v1/inbox/{conversationId}",
    permission: "learn",
    input: z.object({ conversationId: id("conversation") }),
  },
  {
    name: "find_people_to_message",
    title: "Find people to write to",
    description: "People in my organisation I can write to, by name or email (up to 30).",
    method: "GET",
    path: "/v1/inbox/people",
    permission: "learn",
    input: z.object({ q: z.string().max(100).optional().describe("Part of a name or email") }),
    query: ["q"],
  },
  {
    name: "start_conversation",
    title: "Write a new message",
    description:
      "Starts a conversation with one or more people (ids from find_people_to_message): subject and text. They are notified.",
    method: "POST",
    path: "/v1/inbox",
    permission: "learn",
    input: StartConversationRequest,
  },
  {
    name: "reply_in_conversation",
    title: "Reply in a conversation",
    description: "Writes a message in one of my conversations. The others are notified.",
    method: "POST",
    path: "/v1/inbox/{conversationId}/messages",
    permission: "learn",
    headers: { "Idempotency-Key": "idempotencyKey" },
    input: z.object({
      conversationId: id("conversation"),
      body: z.string().trim().min(1).max(10_000).describe("The message"),
      idempotencyKey: z
        .string()
        .regex(/^[A-Za-z0-9_\-:.]{8,128}$/)
        .optional()
        .describe("The same key when sending the same reply again (after a lost connection): it arrives once"),
    }),
  },
  {
    name: "my_mentoring",
    title: "My mentoring",
    description:
      "My mentoring workspaces (as mentee or mentor): who with, the next appointment, appointments held and planned, unread chat messages, milestone progress and my open tasks.",
    method: "GET",
    path: "/v1/mentoring/workspaces",
    permission: "learn",
    input: empty,
  },
  {
    name: "mentoring_plan",
    title: "Plan of a mentoring workspace",
    description:
      "The milestones (with progress) and tasks (who does it, due date, done or not) of one of my mentoring workspaces.",
    method: "GET",
    path: "/v1/mentoring/workspaces/{workspaceId}/plan",
    permission: "learn",
    input: z.object({ workspaceId: id("mentoring workspace") }),
  },
  {
    name: "update_mentoring_task",
    title: "Update a mentoring task",
    description:
      "Marks a task in my mentoring workspace done or open again, or changes its title, notes or due date (YYYY-MM-DD, null for none).",
    method: "PATCH",
    path: "/v1/mentoring/workspaces/{workspaceId}/tasks/{taskId}",
    permission: "learn",
    input: z.object({
      workspaceId: id("mentoring workspace"),
      taskId: id("task"),
      done: z.boolean().optional(),
      title: z.string().trim().min(1).max(200).optional(),
      notes: z.string().trim().max(2000).optional(),
      dueOn: z.iso.date().nullable().optional(),
    }),
  },
  {
    name: "mentoring_messages",
    title: "Mentoring chat",
    description:
      "The latest messages of my mentoring workspace's chat, oldest first. For older ones pass before = the first message's time.",
    method: "GET",
    path: "/v1/mentoring/workspaces/{workspaceId}/messages",
    permission: "learn",
    input: z.object({
      workspaceId: id("mentoring workspace"),
      before: z.iso.datetime({ offset: true }).optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
    }),
    query: ["before", "limit"],
  },
  {
    name: "send_mentoring_message",
    title: "Write in the mentoring chat",
    description: "Writes a message to my mentor or mentee in our workspace's chat. They are notified.",
    method: "POST",
    path: "/v1/mentoring/workspaces/{workspaceId}/messages",
    permission: "learn",
    input: z.object({
      workspaceId: id("mentoring workspace"),
      body: z.string().trim().min(1).max(4000).describe("The message"),
    }),
  },

  // ── Topics and the learning model ───────────────────────────────────────
  {
    name: "list_topics",
    title: "List topics",
    description: "Topics (skills) with their prerequisites.",
    method: "GET",
    path: "/v1/skills",
    permission: "learn",
    input: empty,
  },
  {
    name: "add_topic_prerequisite",
    title: "Add a prerequisite",
    description: "Make one topic a prerequisite of another (both by id, see list_topics).",
    method: "POST",
    path: "/v1/skills/{topicId}/prerequisites",
    permission: "teach",
    input: z.object({ topicId: id("topic"), ...AddPrerequisiteRequest.shape }),
  },
  {
    name: "remove_topic_prerequisite",
    title: "Remove a prerequisite",
    description: "Remove a prerequisite link between two topics.",
    method: "DELETE",
    path: "/v1/skills/{topicId}/prerequisites/{prerequisiteId}",
    permission: "teach",
    input: z.object({ topicId: id("topic"), prerequisiteId: id("prerequisite topic") }),
  },
  {
    name: "learning_model_parameters",
    title: "Learning model parameters",
    description: "Fitted knowledge-tracing parameters per topic.",
    method: "GET",
    path: "/v1/admin/skills/params",
    permission: "manageOrg",
    input: empty,
  },
  {
    name: "fit_learning_model",
    title: "Re-fit the learning model",
    description: "Re-estimate knowledge-tracing parameters from learners' answers now.",
    method: "POST",
    path: "/v1/admin/skills/fit",
    permission: "manageOrg",
    input: empty,
  },

  // ── Knowledge sources (connectors, documents, topics) ───────────────────
  {
    name: "list_knowledge_connectors",
    title: "List knowledge connectors",
    description:
      "The organisation's connectors to its data sources (file servers, SharePoint, S3 …): kind, where each runs, whether it is online, settings missing. Tokens and secrets are never shown.",
    method: "GET",
    path: "/v1/admin/knowledge/connectors",
    permission: "manageOrg",
    input: empty,
  },
  {
    name: "list_knowledge_sources",
    title: "List knowledge sources",
    description:
      "Folders, libraries and buckets connected through the connectors, with their last sync and how many documents are ready, under review or left out.",
    method: "GET",
    path: "/v1/admin/knowledge/sources",
    permission: "manageOrg",
    input: empty,
  },
  {
    name: "knowledge_map",
    title: "Knowledge map",
    description:
      "Per topic: documents by type, how many have a high training value, are out of date or wait for review, and from which sources; plus totals and this month's AI use.",
    method: "GET",
    path: "/v1/admin/knowledge/map",
    permission: "manageOrg",
    input: empty,
  },
  {
    name: "list_knowledge_documents",
    title: "List knowledge documents",
    description:
      "Documents of the knowledge sources with what the analysis found (summary, type, topics, training value, sensitivity), 50 a page; filter by source, status, topic, type or title.",
    method: "GET",
    path: "/v1/admin/knowledge/documents",
    permission: "manageOrg",
    input: z.object({
      source: id("knowledge source").optional(),
      status: z
        .enum(["awaiting_content", "pending", "processing", "ready", "review", "excluded", "skipped", "failed"])
        .optional(),
      topic: id("knowledge topic").optional(),
      type: z
        .enum([
          "policy",
          "process",
          "guide",
          "product",
          "faq",
          "onboarding",
          "training",
          "minutes",
          "template",
          "other",
        ])
        .optional(),
      q: z.string().max(200).optional(),
      page: z.number().int().min(1).optional(),
    }),
    query: ["source", "status", "topic", "type", "q", "page"],
  },
  {
    name: "list_knowledge_topics",
    title: "List knowledge topics",
    description:
      "The topic structure of the organisation's knowledge: proposed and confirmed topics (confirmed ones are skills), with document counts.",
    method: "GET",
    path: "/v1/admin/knowledge/topics",
    permission: "manageOrg",
    input: empty,
  },
  {
    name: "list_company_knowledge_topics",
    title: "List topics of the organisation's knowledge",
    description:
      "Confirmed topics of the organisation's knowledge with how many released documents each has: what a course can be drafted from.",
    method: "GET",
    path: "/v1/knowledge/topics",
    permission: "teach",
    input: empty,
  },
  {
    name: "list_outdated_courses",
    title: "List courses whose sources changed",
    description:
      "Courses drafted from the organisation's knowledge with lessons whose source documents changed or were removed since they were written, with how many lessons and since when.",
    method: "GET",
    path: "/v1/knowledge/outdated-courses",
    permission: "teach",
    input: empty,
  },
  {
    name: "get_course_freshness",
    title: "Get a course's outdated lessons",
    description:
      "A course's lessons whose sources changed or disappeared (with the document), and revisions being drafted or waiting for review.",
    method: "GET",
    path: "/v1/courses/{courseId}/freshness",
    permission: "teach",
    input: z.object({ courseId: id("course") }),
  },
  {
    name: "revise_lesson_from_sources",
    title: "Draft a lesson again from its sources",
    description:
      "Draft an outdated lesson again from its source documents' current content. Uses the organisation's AI budget; the course is not changed until the revision is applied in the editor.",
    method: "POST",
    path: "/v1/courses/{courseId}/lessons/{lessonId}/revise",
    permission: "teach",
    input: z.object({ courseId: id("course"), lessonId: id("lesson") }),
  },
  {
    name: "get_course_knowledge_audience",
    title: "Who may take a course drafted from knowledge",
    description:
      "By the permissions of the documents a course was drafted from: whether everyone may read them, how many people may (only they can be assigned the course), and which groups, labels and classes limit it.",
    method: "GET",
    path: "/v1/courses/{courseId}/knowledge-audience",
    permission: "teach",
    input: z.object({ courseId: id("course") }),
  },
  {
    name: "live_search_knowledge_sources",
    title: "Search the knowledge sources live",
    description:
      "Searches what the sources hold right now through their connectors (with the connectors' own access, so for administrators only), and says whether the Academy has each item yet. Then sync_knowledge_source fetches what is missing.",
    method: "POST",
    path: "/v1/admin/knowledge/live-search",
    permission: "manageOrg",
    input: z.object({
      q: z.string().min(2).max(500),
      limit: z.number().int().min(1).max(50).optional(),
      sourceId: id("knowledge source").optional(),
    }),
  },
  {
    name: "list_knowledge_access_areas",
    title: "List groups and labels from knowledge sources",
    description:
      "The groups, labels and 'everyone' the sources name in their permissions, with how many documents each is on, which labels restrict reading and which teams stand for each.",
    method: "GET",
    path: "/v1/admin/knowledge/principals",
    permission: "manageOrg",
    input: z.object({ kind: z.enum(["group", "label", "everyone"]).optional() }),
    query: ["kind"],
  },
  {
    name: "get_person_knowledge_access",
    title: "What a person sees of the knowledge",
    description:
      "Who a person is in the sources (address, directory ids and groups, assigned teams) and how many documents they may read, as a person and as a trainer. resolve=1 reads their groups from the directories first.",
    method: "GET",
    path: "/v1/admin/knowledge/people/{userId}/access",
    permission: "manageOrg",
    input: z.object({ userId: id("person"), resolve: z.enum(["1"]).optional() }),
    query: ["resolve"],
  },
  {
    name: "set_trainer_knowledge_scope",
    title: "Set what a trainer may see of the knowledge",
    description:
      "A trainer sees what their own permissions allow, plus all knowledge (all: true) or the groups and labels given (principalIds from list_knowledge_access_areas).",
    method: "PUT",
    path: "/v1/admin/knowledge/trainers/{userId}/scope",
    permission: "manageOrg",
    input: z.object({
      userId: id("trainer"),
      all: z.boolean(),
      principalIds: z.array(id("group or label")).max(200).optional(),
    }),
  },
  {
    name: "list_knowledge_conflicts",
    title: "List contradictions between documents",
    description:
      "Pairs of documents on the same topic that contradict each other, with what differs; open ones by default.",
    method: "GET",
    path: "/v1/admin/knowledge/conflicts",
    permission: "manageOrg",
    input: z.object({ status: z.enum(["open", "resolved", "dismissed"]).optional() }),
    query: ["status"],
  },

  // ── Live sessions ───────────────────────────────────────────────────────
  {
    name: "list_live_resources",
    title: "List rooms and equipment",
    description: "Organisation resources available to instructors.",
    method: "GET",
    path: "/v1/live-resources",
    permission: ["teach", "manageOrg"],
    input: z.object({}),
  },
  {
    name: "create_live_resource",
    title: "Create a live resource",
    description: "Add one exclusive room or equipment item; administrator only.",
    method: "POST",
    path: "/v1/live-resources",
    permission: "manageOrg",
    input: SaveLiveResource,
  },
  {
    name: "update_live_resource",
    title: "Update a live resource",
    description: "Change a resource. Future bookings prevent deactivation or incompatible capacity changes.",
    method: "PUT",
    path: "/v1/live-resources/{id}",
    permission: "manageOrg",
    input: SaveLiveResource.extend({ id: id("resource") }),
  },
  {
    name: "get_live_resource_calendar",
    title: "Read resource reservations",
    description: "Bookings in an ISO timestamp range of at most 93 days.",
    method: "GET",
    path: "/v1/live-resources/calendar",
    permission: ["teach", "manageOrg"],
    input: z.object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) }),
    query: ["from", "to"],
  },
  {
    name: "list_my_live_waitlists",
    title: "Read my waitlists",
    description: "Own queue positions and time-limited paid booking offers.",
    method: "GET",
    path: "/v1/me/live-waitlist",
    permission: "learn",
    input: z.object({}),
  },
  {
    name: "join_live_waitlist",
    title: "Join a session waitlist",
    description:
      "FIFO queue for all remaining series dates. Free places register automatically; paid places need explicit checkout.",
    method: "POST",
    path: "/v1/live-sessions/{sessionId}/waitlist",
    permission: "learn",
    input: z.object({
      sessionId: id("session"),
      invite: z.string().max(64).optional(),
      timeZone: z.string().max(80).optional(),
    }),
  },
];
