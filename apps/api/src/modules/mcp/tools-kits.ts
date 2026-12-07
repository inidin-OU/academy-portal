import { z } from "zod";
import {
  ApproveKitVersionRequest,
  ArchiveKitTopicRequest,
  BlockKitVersionRequest,
  ComposeKitCourseRequest,
  CreateKitTopicRequest,
  CreateKitVersionRequest,
  KitAuthor,
  KitKey,
  ReturnKitStepRequest,
  SaveKitBlockRequest,
  SaveKitCompetenciesRequest,
  SaveKitModuleRequest,
  SaveKitProjectRequest,
  UpdateKitTopicRequest,
  UpdateKitVersionRequest,
} from "@academy/contracts";
import { kitLanguages } from "@academy/contracts";
import { ConfirmedStart } from "../kits/agent-starts.js";
import { REVISION_PATTERN } from "../../kits/revision.js";
import type { ToolSpec } from "./tools.js";

/**
 * The organisation's course factory for its trainers (ADR 0245, 0530): the topic kits, their blocks,
 * versions with their check list and every unit's review results and second opinions (ADR 0505), the
 * factory's runs with their cost and cap, the cost estimate, research, sources and translations.
 * The same permission as the course studio ("teach"); the routes keep their scope and log.
 *
 * Part 1 reads and lets a person decide: release or return a step, approve or block a version, stop a
 * run, each only on the person's own word. Continuing a run at its cost cap (a higher cap) is never a
 * tool: it stays the person's step in the portal, and the route refuses access tokens (ADR 0530).
 */

const id = (what: string) => z.uuid().describe(`${what} id`);
const withId = (what: string) => z.object({ id: id(what) });
const key = (what: string) => KitKey.describe(`The ${what}'s key, as the topic kit lists it`);
/** A person's decision, never the assistant's own. */
const decided = z
  .literal(true)
  .describe(
    "Must be true: the person decided this themselves in the conversation, after you showed them what it decides on (the step's result, or the version's checks, units and gaps). Never set it on your own judgement.",
  );
/** A run costs the organisation's AI budget: the person's own yes to the estimate and the cap. */
const paid = z
  .literal(true)
  .describe(
    "Must be true: this costs the organisation's AI budget. Show the person the estimate and the cost cap first, and set it only when they confirmed both in the conversation.",
  );
/** No default: the cap is the person's. */
const cap = (max: number) =>
  z
    .number()
    .min(0.1)
    .max(max)
    .describe("Euros each run may spend, as the person confirmed; at it the run waits for them in the portal");
const teach = "teach" as const;
const base = "/v1/admin/kits";
/** The revision a change was read at (part 3): sent as If-Match, compared to the microsecond by the server. */
const topicRevision = z
  .string()
  .regex(REVISION_PATTERN)
  .describe(
    "The topic's revision as you last read it (get_topic_kit or list_topic_kits: revision; or topicRevision in the answer to your last change). Another change since is refused (kit_changed): read again, show the person what changed and ask again.",
  );
const versionRevision = z
  .string()
  .regex(REVISION_PATTERN)
  .describe(
    "The draft's revision as you last read it (topic_kit_version: revision). Another change since, by a person or the factory, is refused (kit_changed): read again and ask again.",
  );
const ifMatch = { "if-match": "revision" };
/** A version's text an agent writes names who wrote it. */
const author = KitAuthor.describe(
  "Who wrote this text: your provider and model (e.g. anthropic, claude-…). Required: AI text is never recorded as a person's, and the reviews pick other providers.",
);
/** A change the person asked for, in the conversation. */
const asked = z
  .literal(true)
  .describe(
    "Must be true: the person asked for this change in the conversation, after you showed them what it changes. Never set it on your own judgement.",
  );

export const kitTools: ToolSpec[] = [
  // ── Reading ──
  {
    name: "list_topic_kits",
    title: "Topic kits of the course factory",
    permission: teach,
    method: "GET",
    path: base,
    input: z.object({}),
    description:
      "The topic kits of my organisation's course factory (Teach → Course studio → Topics): each topic with its work path, language, lab language, competencies, blocks and approved blocks, and whether it is archived.",
  },
  {
    name: "get_topic_kit",
    title: "A topic kit",
    permission: teach,
    method: "GET",
    path: `${base}/{id}`,
    input: withId("Topic kit"),
    description:
      "One topic kit: its competencies, blocks with their versions and gaps, module and project templates, lab environment and the course design it was built from. Start here to see where a topic stands.",
  },
  {
    name: "topic_kit_block",
    title: "A block of a topic kit",
    permission: teach,
    method: "GET",
    path: `${base}/{id}/blocks/{key}`,
    input: z.object({ id: id("Topic kit"), key: key("block") }),
    description:
      "One block: its brief, minutes, competencies and every content version (newest first) with status and gaps.",
  },
  {
    name: "topic_kit_version",
    title: "A block version with its checks",
    permission: teach,
    method: "GET",
    path: `${base}/versions/{id}`,
    input: withId("Block version"),
    description:
      "One version of a block: its content, the checks made on it (run, review, claims, security, originality, units), its gaps, the check list it was written to (its units), and every unit's review results, newest first: passed, failed (problem, why it matters, fix, criterion), cannot_check (for a person), unchecked, and the second opinion on a finding after a unit's three rounds. A unit past its rounds that is still failed is for a person to decide or deliver. Large: read it when the person asks about one version.",
  },
  {
    name: "topic_kit_jobs",
    title: "The factory's runs on a topic",
    permission: teach,
    method: "GET",
    path: `${base}/{id}/jobs`,
    input: withId("Topic kit"),
    description:
      "The factory's runs (jobs) on one topic, newest first: kind (write, check, plan, path, verify, scout, translate, order), status, the block it works on, cost so far against its cap, why a waiting run waits (cost: it reached its cap; step: a step waits for a person), and whether it hangs.",
  },
  {
    name: "topic_kit_job",
    title: "One run of the course factory",
    permission: teach,
    method: "GET",
    path: `${base}/jobs/{id}`,
    input: withId("Run"),
    description:
      "One run in full: status, stage, the waiting step's result (output) for a person to release or return, cost and cap, the model and cost of each task, its log, a course design's checks stage by stage with their history, and the brief. A run waiting for its cost cap is continued or stopped by the person in the portal (Teach → Course studio), never through a tool.",
  },
  {
    name: "topic_kit_estimate",
    title: "What writing a block costs about",
    permission: teach,
    method: "GET",
    path: `${base}/estimate`,
    input: z.object({}),
    description:
      "What writing one block with its checks and repairs costs about now, with my organisation's models, prices and effort: in euros, per task, its basis (history or defaults), whether it is complete, and what would hold a run up before it starts (issues: a task without a model, a model without a price, too few providers for the third review). Null when it can't be told.",
  },
  {
    name: "topic_kit_research",
    title: "A topic's research",
    permission: teach,
    method: "GET",
    path: `${base}/{id}/research`,
    input: withId("Topic kit"),
    description: "What the research agent was asked for the topic, what it answered and from which sources.",
  },
  {
    name: "topic_kit_sources",
    title: "A topic's sources",
    permission: teach,
    method: "GET",
    path: `${base}/{id}/sources`,
    input: withId("Topic kit"),
    description:
      "The topic's sources: the register's sources with their status, the sources a person gave the topic, when the source agent last scouted it, and the catalogue of what its approved blocks rest on. Letting a source in or giving one is the person's declaration in the portal.",
  },
  {
    name: "topic_kit_translations",
    title: "A topic's other languages",
    permission: teach,
    method: "GET",
    path: `${base}/{id}/translations`,
    input: withId("Topic kit"),
    description:
      "Where each other language of the topic stands: blocks and texts current, waiting as a draft, out of date or missing, what translating the rest would cost about, whether a translation runs, and whether DeepL is set up.",
  },
  {
    name: "topic_kit_project",
    title: "A project template of a topic kit",
    permission: teach,
    method: "GET",
    path: `${base}/{id}/projects/{key}`,
    input: z.object({ id: id("Topic kit"), key: key("project") }),
    description:
      "One project template: its spec, milestones with their goals, tests and lessons, the path it was planned on, its gaps, whether it is approved, and the courses composed from it.",
  },
  {
    name: "topic_kit_composition",
    title: "A course composed from a topic kit",
    permission: teach,
    method: "GET",
    path: `${base}/compositions/{id}`,
    input: withId("Composition"),
    description:
      "A course composed from a project template: its modules, items with the pinned block versions and milestones, mandatory competencies nothing covers, and pinned versions blocked since.",
  },

  // ── A person's decisions ──
  {
    name: "approve_topic_kit_step",
    title: "Release a run's step",
    permission: teach,
    method: "POST",
    dangerous: true,
    path: `${base}/jobs/{id}/approve`,
    input: withId("Run").extend({ confirm: decided }),
    description:
      "Releases the step a run in step mode waits on (waitReason step), so the run goes on within its cost cap. Show the person the step's result (topic_kit_job, output) first; release only on their word. A run waiting for its cost cap can't be released here: the person continues or stops it in the portal.",
  },
  {
    name: "return_topic_kit_step",
    title: "Send a run's step back",
    permission: teach,
    method: "POST",
    dangerous: true,
    path: `${base}/jobs/{id}/return`,
    input: ReturnKitStepRequest.extend({ id: id("Run"), confirm: decided }),
    description:
      "Sends the step a run waits on back with the person's note (feedback): a design step runs again with it, a block's note goes to its repair and every check runs again, within the run's cost cap. The note says what the person wants changed, in their words; ask before sending it.",
  },
  {
    name: "approve_topic_kit_version",
    title: "Approve a block version",
    permission: teach,
    method: "POST",
    dangerous: true,
    path: `${base}/versions/{id}/approve`,
    input: ApproveKitVersionRequest.extend({ id: id("Block version"), confirm: decided }),
    description:
      "Approves a block version for courses. The route approves only a version with every check made on its text as it is and no open gaps; a version thinner than the approved one it replaces needs acceptThinner, the person's own reason. Show the person the version's checks, units and gaps (topic_kit_version) first; approve only on their word.",
  },
  {
    name: "block_topic_kit_version",
    title: "Block a block version",
    permission: teach,
    method: "POST",
    dangerous: true,
    path: `${base}/versions/{id}/block`,
    input: BlockKitVersionRequest.extend({ id: id("Block version"), confirm: decided }),
    description:
      "Blocks a version for a critical mistake, with the person's reason: courses composed with it are named in the answer and must take another version. Only on the person's word.",
  },
  {
    name: "cancel_topic_kit_job",
    title: "Stop a run",
    permission: teach,
    method: "POST",
    dangerous: true,
    path: `${base}/jobs/{id}/cancel`,
    input: withId("Run").extend({ confirm: decided }),
    description:
      "Stops a run: it spends nothing more; what it made so far stays. It can be started again in the portal. Only on the person's word.",
  },
  // ── Starting runs, with the estimate shown and the cap confirmed (part 2) ──
  {
    name: "start_topic_kit_block",
    title: "Have a block written",
    permission: teach,
    method: "POST",
    path: `${base}/{id}/blocks/{key}/jobs`,
    dangerous: true,
    fixedBody: { kind: "write" },
    input: z.object({
      id: id("Topic kit"),
      key: key("block"),
      sourceUrls: z
        .array(z.url().max(2000))
        .max(6)
        .optional()
        .describe("Pages of the official documentation to write from"),
      notes: z.string().trim().max(2000).optional().describe("What the person wants of the block, in their words"),
      stepwise: z.boolean().optional().describe("Stop after every step for the person"),
      costCap: cap(20),
      confirmed: ConfirmedStart.omit({ blocks: true }),
      confirm: paid,
    }),
    description:
      "Writes one block, with its checks and repairs, on the organisation's AI. First read topic_kit_estimate and show the person its euros (per block) and anything under issues; then ask for the cost cap. Pass the estimate you showed (confirmed.estimateEur) and the cap they confirmed (costCap = confirmed.costCap). The server refuses a changed estimate (estimate_changed: show the new one, ask again), one that can't be counted (estimate_incomplete: start it in the portal) and a different cap. At the cap the run waits for the person in the portal.",
  },
  {
    name: "start_topic_kit_blocks",
    title: "Have every due block written",
    permission: teach,
    method: "POST",
    path: `${base}/{id}/jobs`,
    dangerous: true,
    fixedBody: { kind: "write" },
    input: z.object({
      id: id("Topic kit"),
      stepwise: z.boolean().optional().describe("Stop after every step for the person"),
      costCap: cap(20),
      confirmed: ConfirmedStart.required({ blocks: true }),
      confirm: paid,
    }),
    description:
      "Writes every block of a topic that has no version yet, one run each. Count those blocks (get_topic_kit: blocks with no versions), read topic_kit_estimate, and show the person the number of blocks, the estimate per block and in total, and the cap per run (the most it can cost is the cap times the blocks). Pass confirmed.blocks, confirmed.estimateEur (the total you showed) and the cap they confirmed. The server counts the blocks again and refuses a different number, total or cap.",
  },
  {
    name: "start_topic_kit_translation",
    title: "Have a topic translated",
    permission: teach,
    method: "POST",
    path: `${base}/{id}/translations`,
    dangerous: true,
    input: z.object({
      id: id("Topic kit"),
      language: z.enum(kitLanguages).describe("The language to translate the topic into"),
      costCap: cap(50),
      confirmed: ConfirmedStart.omit({ blocks: true }),
      confirm: paid,
    }),
    description:
      "Translates a topic's approved blocks and its own texts into one language (DeepL, with a sense check), only what is missing or out of date. Read topic_kit_translations, show the person that language's estimate in euros, ask for the cap, and pass the estimate shown and the cap confirmed. The server refuses a changed estimate or a different cap.",
  },
  // ── Building the kit, on the person's word and the revision read (part 3) ──
  {
    name: "create_topic_kit",
    title: "Create a topic kit",
    permission: teach,
    method: "POST",
    path: base,
    input: CreateKitTopicRequest,
    description:
      "Creates a topic in my organisation's course factory: key (unique, lower-case), title, description, the language its blocks are written in, the code lab's language and runtime (none for topics without code), a language topic's target language and CEFR level, and its work path (org_internal: only for the organisation's own people, may quote its material; org_public: offered to everyone, own words and the source register). Then build its competencies, blocks, modules and projects. The answer has its revision.",
  },
  {
    name: "update_topic_kit",
    title: "Change a topic kit",
    permission: teach,
    method: "PATCH",
    path: `${base}/{id}`,
    headers: ifMatch,
    input: UpdateKitTopicRequest.extend({ id: id("Topic kit"), revision: topicRevision }),
    description:
      "Changes a topic's title, description, lab language and runtime, lab environment, a language topic's target language and level, or whether it is built only from the sources a person gave it. Only the fields given change.",
  },
  {
    name: "archive_topic_kit",
    title: "Archive a topic kit or bring it back",
    permission: teach,
    method: "POST",
    path: `${base}/{id}/archive`,
    headers: ifMatch,
    dangerous: true,
    input: ArchiveKitTopicRequest.extend({ id: id("Topic kit"), revision: topicRevision, confirm: asked }),
    description:
      "Takes a topic out of the course studio's list (archived: true), everything in it kept, or brings it back (false). Deleting a topic stays the person's step in the portal.",
  },
  {
    name: "save_topic_kit_competencies",
    title: "Save a topic's competencies",
    permission: teach,
    method: "PUT",
    path: `${base}/{id}/competencies`,
    headers: ifMatch,
    input: SaveKitCompetenciesRequest.extend({ id: id("Topic kit"), revision: topicRevision }),
    description:
      "Replaces the topic's whole competency graph: each competency with key, title, what the person can observably do, level, whether it is mandatory, the evidence and the keys it requires. Keys stay stable; one left out goes, unless a block or milestone still uses it (kit_competency_in_use). Read get_topic_kit first and send every competency that should stay.",
  },
  {
    name: "save_topic_kit_block",
    title: "Save a block of a topic kit",
    permission: teach,
    method: "PUT",
    path: `${base}/{id}/blocks/{key}`,
    headers: ifMatch,
    input: SaveKitBlockRequest.extend({ id: id("Topic kit"), key: key("block"), revision: topicRevision }),
    description:
      "Creates a block or changes it: title, the competencies it teaches (or practises, or checks), its minutes and the brief the factory writes from. Its content is a version (create_topic_kit_version), or the factory writes one (start_topic_kit_block).",
  },
  {
    name: "create_topic_kit_version",
    title: "Write a draft version of a block",
    permission: teach,
    method: "POST",
    path: `${base}/{id}/blocks/{key}/versions`,
    headers: ifMatch,
    input: CreateKitVersionRequest.extend({ id: id("Topic kit"), key: key("block"), revision: topicRevision, author }),
    description:
      "Adds a draft version of a block with its content (objectives, explanation, examples, exercises with tests, mistakes, questions, flashcards, claims, sources): a base version, or a variant based on one. A draft is checked by the factory and approved by a person; it is never in a course before. Name yourself as author.",
  },
  {
    name: "update_topic_kit_version",
    title: "Change a draft version",
    permission: teach,
    method: "PUT",
    path: `${base}/versions/{id}`,
    headers: ifMatch,
    input: UpdateKitVersionRequest.extend({ id: id("Block version"), revision: versionRevision, author }),
    description:
      "Replaces a draft's content. Only drafts change (an approved or blocked version is refused); its checks stay but count only for the text they were made on, so a changed draft is checked again before it can be approved. Name yourself as author.",
  },
  {
    name: "delete_topic_kit_version",
    title: "Delete a draft version",
    permission: teach,
    method: "DELETE",
    path: `${base}/versions/{id}`,
    headers: ifMatch,
    dangerous: true,
    input: withId("Block version").extend({ revision: versionRevision, confirm: asked }),
    description:
      "Deletes a draft version for good (not an approved or blocked one; a draft variants are based on goes only after them). Only on the person's word.",
  },
  {
    name: "save_topic_kit_module",
    title: "Save a module template",
    permission: teach,
    method: "PUT",
    path: `${base}/{id}/modules/{key}`,
    headers: ifMatch,
    input: SaveKitModuleRequest.extend({ id: id("Topic kit"), key: key("module"), revision: topicRevision }),
    description:
      "Creates a module template or changes it: title, goal, its blocks in their order, its final task with tests and its position.",
  },
  {
    name: "delete_topic_kit_module",
    title: "Delete a module template",
    permission: teach,
    method: "DELETE",
    path: `${base}/{id}/modules/{key}`,
    headers: ifMatch,
    dangerous: true,
    input: z.object({ id: id("Topic kit"), key: key("module"), revision: topicRevision, confirm: asked }),
    description: "Deletes a module template (its blocks stay). Only on the person's word.",
  },
  {
    name: "save_topic_kit_project",
    title: "Save a project template",
    permission: teach,
    method: "PUT",
    path: `${base}/{id}/projects/{key}`,
    headers: ifMatch,
    dangerous: true,
    input: SaveKitProjectRequest.omit({ path: true }).extend({
      id: id("Topic kit"),
      key: key("project"),
      revision: topicRevision,
      confirm: asked,
    }),
    description:
      "Creates a project template or changes it: title, summary, the spec, milestones with goals, competencies, acceptance tests and lessons, and who wrote the code and who wrote the tests (authors: name yourself for what you wrote; code and tests by the same provider can't be approved). Saving an approved template takes its approval back: tell the person before.",
  },
  {
    name: "approve_topic_kit_project",
    title: "Approve a project template",
    permission: teach,
    method: "POST",
    path: `${base}/{id}/projects/{key}/approve`,
    headers: ifMatch,
    dangerous: true,
    input: z.object({ id: id("Topic kit"), key: key("project"), revision: topicRevision, confirm: decided }),
    description:
      "Approves a project template for courses, after the person played it through in the lab. The route approves only a template without gaps (every milestone with tests, their author known and another provider than the code's). Show the person the template and its gaps (topic_kit_project) first; approve only on their word.",
  },
  {
    name: "compose_topic_kit_course",
    title: "Compose a course from a project template",
    permission: teach,
    method: "POST",
    path: `${base}/{id}/projects/{key}/compositions`,
    headers: ifMatch,
    input: ComposeKitCourseRequest.omit({ translate: true, costCap: true }).extend({
      id: id("Topic kit"),
      key: key("project"),
      revision: topicRevision,
    }),
    description:
      "Pins a course from a project template: its items in order (blocks or modules in their part, the project's milestones), each block with its approved version. In another language than the topic's, only once the topic is translated into it (start_topic_kit_translation, with its estimate and the person's cap).",
  },
  {
    name: "course_from_topic_kit",
    title: "Make a draft course from a topic kit",
    permission: teach,
    method: "POST",
    path: `${base}/{id}/course`,
    headers: ifMatch,
    dangerous: true,
    input: z.object({ id: id("Topic kit"), revision: topicRevision, confirm: asked }),
    description:
      "Makes a draft course in my organisation's catalogue from the topic's approved blocks (the answer names the course and the blocks left out). It is a draft: publishing it stays the person's step. Only on the person's word.",
  },
];
