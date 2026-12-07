/** The exchange tools, part 2 of 3, in the catalogue's order. */
import { z } from "zod";
import {
  BlockRequest,
  CreateTicketRequest,
  MergeTicketRequest,
  MuteCommunityAuthor,
  PostMessageRequest,
  RateTicketRequest,
  ReportCommunityPost,
  ReportMessageRequest,
  ResolveCommunityReport,
  SaveCommunityArea,
  SaveCommunityOrgSettings,
  TicketListQuery,
  TicketReplyRequest,
  UpdateCommunityArea,
  UpdateCommunityTopic,
  UpdateTicketRequest,
} from "@academy/contracts";
import type { ToolSpec } from "../tools.js";
import { id, confirm, empty, learn, moderators, SHOW_FIRST, ticket, post, postText } from "./exchange-fields.js";

export const exchangeTools2: ToolSpec[] = [
  {
    name: "create_community_topic",
    title: "Open a community topic",
    permission: learn,
    method: "POST",
    path: "/v1/community/topics",
    input: z.object({ areaId: id("Area"), title: z.string().trim().min(1).max(200), ...postText }),
    description: `Open a topic in an area with its first post, in my name. Everyone in the area sees it. ${SHOW_FIRST}`,
  },
  {
    name: "reply_in_community_topic",
    title: "Reply in a community topic",
    permission: learn,
    method: "POST",
    path: "/v1/community/topics/{id}/posts",
    input: z.object({
      id: id("Topic"),
      replyTo: z.uuid().nullable().optional().describe("The post answered, if any"),
      ...postText,
    }),
    description: `Write a post in a topic, in my name, optionally answering one post. ${SHOW_FIRST}`,
  },
  {
    name: "edit_community_post",
    title: "Edit my community post",
    permission: learn,
    method: "PATCH",
    path: "/v1/community/posts/{id}",
    input: post.extend(postText),
    description: `Replace the text of one of my posts (marked as edited). ${SHOW_FIRST}`,
  },
  {
    name: "delete_community_post",
    title: "Delete a community post",
    permission: learn,
    method: "DELETE",
    path: "/v1/community/posts/{id}",
    input: post.extend({
      confirm,
      reason: z
        .string()
        .trim()
        .max(3000)
        .optional()
        .describe(
          "A moderator removing someone else's post: why (at least 10 characters); its author gets it as a statement of reasons",
        ),
      rule: z.string().trim().max(500).optional().describe("The rule the post breaks"),
    }),
    dangerous: true,
    description:
      "Delete one of my posts (moderators: any post of their area, with the reason): it is hidden at once and waits 30 days in the trash of whoever deleted it; then its text and files go, its place in the topic stays.",
  },
  {
    name: "like_community_post",
    title: "Like a community post",
    permission: learn,
    method: "POST",
    path: "/v1/community/posts/{id}/like",
    input: post,
    description: "Like someone else's post, or take the like back (it toggles).",
  },
  {
    name: "update_community_topic",
    title: "Change a community topic",
    permission: learn,
    method: "PATCH",
    path: "/v1/community/topics/{id}",
    input: UpdateCommunityTopic.extend({ id: id("Topic") }),
    description:
      "The author or a moderator renames a topic or marks a post as its solution (question areas; null clears it); moderators also pin, close or move it to another area of the same audience.",
  },
  {
    name: "translate_community_post",
    title: "Translate a community post",
    permission: learn,
    method: "POST",
    path: "/v1/community/posts/{id}/translate",
    input: post,
    description: "A post translated into my language, where the organisation or the platform offers translation.",
  },
  {
    name: "community_post_link_previews",
    title: "Link previews of a post",
    permission: learn,
    method: "GET",
    path: "/v1/community/posts/{id}/previews",
    input: post,
    description: "Title, description and site of the links in a post.",
  },
  {
    name: "report_community_post",
    title: "Report a community post",
    permission: learn,
    method: "POST",
    path: "/v1/community/posts/{id}/report",
    input: ReportCommunityPost.omit({ goodFaith: true }).extend({ id: id("Community post") }),
    description:
      "Report someone else's post to the area's moderators, with the reason. Only when the person explicitly wants to report it. A notice under the Digital Services Act, with the person's statement of good faith, the person files themselves in the portal (Report in the post's menu).",
  },
  {
    name: "my_content_reports",
    title: "My reports",
    permission: learn,
    method: "GET",
    path: "/v1/content-notices/mine",
    input: empty,
    description: "The content I reported and how each report stands (open or decided, and the decision).",
  },
  {
    name: "open_creative_room_board",
    title: "A class room's board area",
    permission: learn,
    method: "GET",
    path: "/v1/community/creative/{id}",
    input: z.object({ id: id("Creative Space room") }),
    description:
      "The board area of a Creative Space class room I belong to (made on first use); read its topics with list_community_topics.",
  },

  // ── Community moderation and areas ─────────────────────────────────────────
  {
    name: "community_reports",
    title: "Reported community posts",
    permission: moderators,
    method: "GET",
    path: "/v1/community/reports",
    input: empty,
    description: "Open reports in the areas I moderate: the post, its author, the reason and who reported it.",
  },
  {
    name: "resolve_community_report",
    title: "Decide on a reported post",
    permission: moderators,
    method: "POST",
    path: "/v1/community/reports/{id}/resolve",
    input: ResolveCommunityReport.extend({ id: id("Report") }),
    description:
      "Moderators keep a reported post or hide it; the decision settles every report of that post. Hiding needs the facts (why) and optionally the rule broken: the author gets them as a statement of reasons. Act only on the person's decision.",
  },
  {
    name: "mute_community_author",
    title: "Mute someone in an area",
    permission: moderators,
    method: "POST",
    path: "/v1/community/areas/{id}/mutes",
    input: MuteCommunityAuthor.extend({ id: id("Area") }),
    description:
      "Moderators stop someone posting in an area for some days, with a reason (and optionally the rule broken); the person gets them as a statement of reasons. Only on the person's explicit decision.",
  },
  {
    name: "unmute_community_author",
    title: "Let someone post again",
    permission: moderators,
    method: "DELETE",
    path: "/v1/community/areas/{id}/mutes/{accountId}",
    input: z.object({ id: id("Area"), accountId: id("Account") }),
    description: "Moderators end someone's mute in an area.",
  },
  {
    name: "create_community_area",
    title: "Create a community area",
    permission: moderators,
    method: "POST",
    path: "/v1/community/areas",
    input: SaveCommunityArea,
    description:
      "Create an area: organisation (administrators) or class (its trainer, one per class, classId). Moderators-only posting and question areas (with solutions) are options.",
  },
  {
    name: "update_community_area",
    title: "Change a community area",
    permission: moderators,
    method: "PATCH",
    path: "/v1/community/areas/{id}",
    input: UpdateCommunityArea.extend({ id: id("Area") }),
    description:
      "Moderators rename, describe, reorder or archive an area, and switch moderators-only posting and questions.",
  },
  {
    name: "set_community_translation",
    title: "Offer translation on the board",
    permission: "manageOrg",
    method: "PUT",
    path: "/v1/community/settings",
    input: SaveCommunityOrgSettings,
    description: "Administrators switch machine translation of posts on or off for the organisation's people.",
  },

  // ── Messages: contacts, blocking, reporting ────────────────────────────────
  {
    name: "unread_messages_count",
    title: "Unread messages",
    permission: learn,
    method: "GET",
    path: "/v1/inbox/unread",
    input: empty,
    description: "How many messages I haven't read yet.",
  },
  {
    name: "message_contacts",
    title: "People I know to write to",
    permission: learn,
    method: "GET",
    path: "/v1/inbox/contacts",
    input: empty,
    description:
      "People I know from my classes, courses, live sessions and team, and the administrators, grouped, to start a conversation with.",
  },
  {
    name: "blocked_people",
    title: "People I blocked",
    permission: learn,
    method: "GET",
    path: "/v1/inbox/blocks",
    input: empty,
    description: "The people I blocked in messages.",
  },
  {
    name: "block_person",
    title: "Block someone in messages",
    permission: learn,
    method: "POST",
    path: "/v1/inbox/blocks",
    input: BlockRequest,
    description:
      "Block someone of the organisation: no new conversations from them, their messages hidden (not the administrators). Only on the person's explicit wish.",
  },
  {
    name: "unblock_person",
    title: "Unblock someone",
    permission: learn,
    method: "DELETE",
    path: "/v1/inbox/blocks/{userId}",
    input: z.object({ userId: id("Person") }),
    description: "Unblock someone I blocked in messages.",
  },
  {
    name: "report_message",
    title: "Report a message",
    permission: learn,
    method: "POST",
    path: "/v1/inbox/messages/{id}/report",
    input: ReportMessageRequest.extend({ id: id("Message") }),
    description:
      "Report someone else's message: a support ticket with the message quoted goes to the organisation's administrators (to the platform when an administrator wrote it). Only when the person explicitly wants to report it.",
  },

  // ── Messages from the platform's team ──────────────────────────────────────
  {
    name: "list_platform_messages",
    title: "Messages from the platform's team",
    permission: learn,
    method: "GET",
    path: "/v1/platform-messages",
    input: empty,
    description:
      "My conversations with the platform's team (announcements and direct messages), newest first, with unread counts.",
  },
  {
    name: "platform_messages_unread",
    title: "Unread platform messages",
    permission: learn,
    method: "GET",
    path: "/v1/platform-messages/unread",
    input: empty,
    description: "How many messages from the platform's team I haven't read yet.",
  },
  {
    name: "read_platform_conversation",
    title: "Read a platform conversation",
    permission: learn,
    method: "GET",
    path: "/v1/platform-messages/{id}",
    input: z.object({ id: id("Conversation") }),
    description: "All messages of one conversation with the platform's team. Reading it marks it read.",
  },
  {
    name: "reply_to_platform_team",
    title: "Answer the platform's team",
    permission: learn,
    method: "POST",
    path: "/v1/platform-messages/{id}",
    input: PostMessageRequest.extend({ id: id("Conversation") }),
    description: `Write an answer in a conversation with the platform's team, in my name. ${SHOW_FIRST}`,
  },
  {
    name: "report_platform_message",
    title: "Report a platform message",
    permission: learn,
    method: "POST",
    path: "/v1/platform-messages/{id}/messages/{messageId}/report",
    input: ReportMessageRequest.extend({ id: id("Conversation"), messageId: id("Message") }),
    description:
      "Report a message from the platform's team to the platform's administrators (a ticket). Only when the person explicitly wants to report it.",
  },

  // ── Support tickets ────────────────────────────────────────────────────────
  {
    name: "list_tickets",
    title: "Support tickets",
    permission: learn,
    method: "GET",
    path: "/v1/tickets",
    input: TicketListQuery,
    query: ["scope", "status"],
    description:
      "Tickets I opened (scope mine), or the organisation's queue I handle as an administrator (scope organisation), by status (active, all or one status).",
  },
  {
    name: "open_ticket",
    title: "Open a support ticket",
    permission: learn,
    method: "POST",
    path: "/v1/tickets",
    input: CreateTicketRequest,
    description: `Ask for help: members reach their organisation's administrators, administrators and free learners the platform's team. ${SHOW_FIRST}`,
  },
  {
    name: "get_ticket",
    title: "A support ticket",
    permission: learn,
    method: "GET",
    path: "/v1/tickets/{id}",
    input: ticket,
    description: "A ticket with its messages, files, history and what I may do with it (answer, close, rate, hand on).",
  },
  {
    name: "reply_to_ticket",
    title: "Answer in a support ticket",
    permission: learn,
    method: "POST",
    path: "/v1/tickets/{id}/messages",
    input: TicketReplyRequest.extend({ id: id("Ticket") }),
    description: `Answer in a ticket, in my name; those who handle it can write an internal note instead (internal: true). ${SHOW_FIRST}`,
  },
  {
    name: "update_ticket",
    title: "Change or close a ticket",
    permission: learn,
    method: "PATCH",
    path: "/v1/tickets/{id}",
    input: UpdateTicketRequest.extend({ id: id("Ticket") }),
    description:
      "The person who opened it closes it (status closed); those who handle it set status, priority and who is on it (null: nobody).",
  },
  {
    name: "rate_ticket",
    title: "Rate a solved ticket",
    permission: learn,
    method: "POST",
    path: "/v1/tickets/{id}/rating",
    input: RateTicketRequest.extend({ id: id("Ticket") }),
    description:
      "The person who opened a solved ticket gives 1–5 stars and an optional word. Use the person's own rating.",
  },
  {
    name: "ticket_assignees",
    title: "Who can take a ticket",
    permission: "manageOrg",
    method: "GET",
    path: "/v1/tickets/{id}/assignees",
    input: ticket,
    description: "The people who may be put on a ticket I handle.",
  },
  {
    name: "escalate_ticket",
    title: "Hand a ticket on to the platform",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/tickets/{id}/escalate",
    input: ticket,
    description: "The organisation's administrators hand a ticket on to the platform's team; they keep seeing it.",
  },
  {
    name: "merge_ticket",
    title: "Merge a ticket into another",
    permission: "manageOrg",
    method: "POST",
    path: "/v1/tickets/{id}/merge",
    input: MergeTicketRequest.extend({ id: id("Ticket"), confirm }),
    dangerous: true,
    description:
      "Move this ticket's messages and files into another ticket of the same person in the same queue (by its number) and close this one.",
  },
  {
    name: "list_ticket_replies",
    title: "Prepared ticket answers",
    permission: "manageOrg",
    method: "GET",
    path: "/v1/ticket-replies",
    input: z.object({
      queue: z
        .enum(["organisation"])
        .describe("organisation: my organisation's (the platform team keeps its own in the admin console)"),
    }),
    query: ["queue"],
    description: "The prepared answers of a queue I handle.",
  },
];
