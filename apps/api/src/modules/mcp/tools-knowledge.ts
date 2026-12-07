import { z } from "zod";
import {
  ChangeDraftSenderRequest,
  KnowledgeDecisionRequest,
  KnowledgeHandlingRequest,
  KnowledgeValidityFields,
} from "@academy/contracts";
import type { ToolSpec } from "./tools.js";

/**
 * The tools around a knowledge source's documents (ADR 0016, 0017): syncing a source, searching the
 * organisation's knowledge, one document, its passages in full, and the decision on it; and a draft
 * written from the knowledge, whose sender the person changes (ADR 0540). Kept apart from the long
 * tool lists; listed with the administration's tools, each with its own permission.
 */

const id = (what: string) => z.uuid().describe(`${what} id`);
const withId = (what: string) => z.object({ id: id(what) });
const confirm = z.literal(true).describe("Must be true: this cannot be undone. Ask the user before setting it.");
const admin = "manageOrg" as const;

export const knowledgeDocumentTools: ToolSpec[] = [
  {
    name: "sync_knowledge_source",
    title: "Sync a knowledge source now",
    description:
      "Asks the source's connector to sync it now instead of at the next scheduled time. With full, it reads the whole source again instead of only what changed (e.g. files an earlier filter left out).",
    method: "POST",
    path: "/v1/admin/knowledge/sources/{sourceId}/sync",
    permission: "manageOrg",
    input: z.object({ sourceId: id("knowledge source"), full: z.boolean().optional() }),
  },
  {
    name: "search_company_knowledge",
    title: "Search the organisation's knowledge",
    description:
      "Passages from the organisation's released documents that match a question or keywords (full text and, with embeddings set up, by meaning), with the document's title and link. Use it to build courses from what the organisation already wrote down.",
    method: "GET",
    path: "/v1/knowledge/search",
    permission: "teach",
    input: z.object({
      q: z.string().min(2).max(500),
      topic: id("knowledge topic").optional(),
      source: id("knowledge source").optional(),
      limit: z.number().int().min(1).max(50).optional(),
    }),
    query: ["q", "topic", "source", "limit"],
  },
  {
    name: "knowledge_document",
    title: "A knowledge document",
    permission: admin,
    method: "GET",
    path: "/v1/admin/knowledge/documents/{id}",
    input: withId("Document"),
    description:
      "One document of a knowledge source: status, why it waits for review (personal data, sensitivity), topics, access and passages.",
  },
  {
    name: "knowledge_document_passages",
    title: "A knowledge document's passages",
    permission: admin,
    method: "GET",
    path: "/v1/admin/knowledge/documents/{id}/passages",
    input: withId("Document").extend({ page: z.number().int().min(1).optional() }),
    query: ["page"],
    description:
      "The full passages the portal keeps of a released document or one under review, in order and page by page, e.g. to check that every row of a table arrived.",
  },
  {
    name: "decide_knowledge_document",
    title: "Decide on a knowledge document",
    permission: admin,
    method: "POST",
    path: "/v1/admin/knowledge/documents/{id}/decision",
    input: KnowledgeDecisionRequest.extend({ id: id("Document"), confirm }),
    dangerous: true,
    description:
      "Release a document under review, exclude it (its passages are deleted), or have it analysed again (with the organisation's AI). Documents with personal data can't be released.",
  },
  {
    name: "confirm_knowledge_document_validity",
    title: "Confirm a knowledge document's version and validity",
    permission: admin,
    method: "POST",
    path: "/v1/admin/knowledge/documents/{id}/validity",
    input: KnowledgeValidityFields.extend({ id: id("Document") }),
    description:
      "Confirm or correct the version and the dates a document is valid from and until (YYYY-MM-DD, null when it gives none). Until confirmed they are what the AI read and decide nothing: only a confirmed end date takes an expired document out of answers, and only confirmed dates decide which of two near-identical documents applies. New content makes them a proposal again.",
  },
  {
    name: "set_knowledge_document_handling",
    title: "Set how a knowledge document is handled",
    permission: admin,
    method: "POST",
    path: "/v1/admin/knowledge/documents/{id}/handling",
    input: KnowledgeHandlingRequest.extend({ id: id("Document"), confirm }),
    dangerous: true,
    description:
      "auto: the rules decide. skip: left out now (its passages are deleted) and not analysed again, also when it changes. force: never left out for its people; they are removed and it gives a result. search_only: like force, and a search hit shows its names, read live from the source, to people who may read the original there. Other than skip, it is analysed again (with the organisation's AI).",
  },
  {
    name: "reread_knowledge_document",
    title: "Read a knowledge document again",
    permission: admin,
    method: "POST",
    path: "/v1/admin/knowledge/documents/{id}/reread",
    input: withId("Document"),
    description:
      "Read a document again from its source, from the start: also one that hangs (waiting, being read, being analysed) or failed. What runs for it stops, its source is asked for it at once, and it is analysed anew (with the organisation's AI). An upload is analysed again from its passages, or must be uploaded again.",
  },
  {
    name: "change_draft_sender",
    title: "Change a draft's sender",
    permission: "learn",
    method: "POST",
    path: "/v1/mentor/messages/{id}/sender",
    input: ChangeDraftSenderRequest.extend({ id: id("Message") }),
    description:
      "Write a draft answer from the organisation's knowledge for another sender the person chose (open placeholder, themself, a named person or role, or a practice role). The text stays the same apart from the sender; no new answer, and the sender changes nobody's access.",
  },
];
