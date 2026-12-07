import type { FastifyInstance, FastifyReply, FastifyRequest, onSendHookHandler, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { inScope } from "../../kits/scope.js";
import { REVISION_FORMAT, REVISION_PATTERN } from "../../kits/revision.js";
import { forAgent } from "./agent-starts.js";

/**
 * An agent builds an organisation's topic kit (ADR 0530 part 3): topics, competencies, blocks, draft
 * versions, module and project templates, a project's approval, compositions and the draft course.
 * The server holds what the tools say, for every request made for an agent (an MCP tool, a personal
 * access token on the REST API):
 *
 * - **No stale or doubled change.** Each change names the revision it was read at (`If-Match`): the
 *   topic's for the topic and its parts, the draft's for a draft. It is compared and moved on in one
 *   statement in the database, to the microsecond (ADR 0520); another revision is refused
 *   (409 `kit_changed`, with the current one), so a change sent twice lands once.
 * - **Honest authorship.** A version an agent writes names its provider and model (`author`): AI text is
 *   never taken for a person's, and the reviews from other providers keep their meaning.
 * - **No cost without an estimate.** Composing in a language the topic isn't translated into starts a
 *   translation: an agent translates first, with the estimate and a confirmed cap (part 2).
 * - **No runaway loop.** At most so many topics and versions per organisation and day through agents.
 *
 * A person signed in in the course studio works as before.
 */

/** How many topics and versions agents may create per organisation in 24 hours (platform_settings 'agentKitLimits'). */
export const AGENT_KIT_LIMITS = { topicsPerDay: 20, versionsPerDay: 300 } as const;
export interface AgentKitLimits {
  topicsPerDay: number;
  versionsPerDay: number;
}

const count = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100_000 ? value : fallback;

/** The limits as the console set them (runtime settings in the database), else the defaults. */
export async function agentKitLimits(sql: Sql): Promise<AgentKitLimits> {
  const [row] = await sql<
    { value: Record<string, unknown> | null }[]
  >`select value from platform_settings where key = 'agentKitLimits'`;
  const v = row?.value && typeof row.value === "object" ? row.value : {};
  return {
    topicsPerDay: count(v.topicsPerDay, AGENT_KIT_LIMITS.topicsPerDay),
    versionsPerDay: count(v.versionsPerDay, AGENT_KIT_LIMITS.versionsPerDay),
  };
}

/** Whose revision a change names: the topic's, or the draft version's. */
type Guarded = "topic" | "version";
interface Rule {
  /** The revision the change was read at; none for a new topic (its key is unique). */
  revision?: Guarded;
  /** Counted against the organisation's daily limit. */
  limit?: { action: string; of: keyof AgentKitLimits };
  /** The version's body is the agent's: it names its author. */
  author?: true;
  /** Composing: no translation started from here. */
  compose?: true;
}

interface Deps {
  sql: Sql;
  prefix: string;
  owner: (req: FastifyRequest) => string;
}

const Uuid = z.uuid();
const params = (req: FastifyRequest) => req.params as { id?: string };
const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, unknown>;

/** The routes an agent builds a kit with, and what each must carry. */
function rulesOf(p: string): Map<string, Rule> {
  const topic: Rule = { revision: "topic" };
  return new Map<string, Rule>([
    [`POST ${p}`, { limit: { action: "kit.topic_created", of: "topicsPerDay" } }],
    [`PATCH ${p}/:id`, topic],
    [`POST ${p}/:id/archive`, topic],
    [`PUT ${p}/:id/competencies`, topic],
    [`PUT ${p}/:id/blocks/:key`, topic],
    [
      `POST ${p}/:id/blocks/:key/versions`,
      { revision: "topic", author: true, limit: { action: "kit.version_created", of: "versionsPerDay" } },
    ],
    [`PUT ${p}/versions/:id`, { revision: "version", author: true }],
    [`DELETE ${p}/versions/:id`, { revision: "version" }],
    [`PUT ${p}/:id/modules/:key`, topic],
    [`DELETE ${p}/:id/modules/:key`, topic],
    [`PUT ${p}/:id/projects/:key`, topic],
    [`POST ${p}/:id/projects/:key/approve`, topic],
    [`POST ${p}/:id/projects/:key/compositions`, { revision: "topic", compose: true }],
    [`POST ${p}/:id/course`, topic],
  ]);
}

/** The revision sent, as `If-Match` (an entity tag may come in quotes). */
function sentRevision(req: FastifyRequest): string {
  const raw = req.headers["if-match"];
  if (raw === undefined || raw === "")
    throw new HttpError(
      428,
      "kit_revision_required",
      "a change an agent makes names the revision it read (If-Match: the topic's or the draft's revision)",
    );
  const value = String(raw)
    .trim()
    .replace(/^W\//, "")
    .replace(/^"(.*)"$/, "$1");
  if (!REVISION_PATTERN.test(value))
    throw new HttpError(400, "kit_revision_invalid", "If-Match: a revision as the topic or the version gives it");
  return value;
}

/** Compares and moves the revision on in one statement; anything else than the one read is refused. */
async function claim(sql: Sql, what: Guarded, id: string, revision: string): Promise<void> {
  const moved =
    what === "topic"
      ? await sql`
          update kit_topics set updated_at = clock_timestamp()
          where id = ${id} and updated_at = ${revision}::text::timestamptz returning id`
      : await sql`
          update kit_block_versions set updated_at = clock_timestamp()
          where id = ${id} and status = 'draft' and updated_at = ${revision}::text::timestamptz returning id`;
  if (moved.length) return;
  const [now] =
    what === "topic"
      ? await sql<{ revision: string; status: string }[]>`
          select to_char(updated_at at time zone 'UTC', ${REVISION_FORMAT}) as revision, 'draft' as status
          from kit_topics where id = ${id}`
      : await sql<{ revision: string; status: string }[]>`
          select to_char(updated_at at time zone 'UTC', ${REVISION_FORMAT}) as revision, status
          from kit_block_versions where id = ${id}`;
  if (!now) throw notFound(what);
  // An approved or blocked version: the route says why it can't change.
  if (now.status !== "draft") return;
  throw new HttpError(
    409,
    "kit_changed",
    `the ${what} changed since it was read: read it again, show the person what changed and ask again`,
    { revision: now.revision },
  );
}

/** How many of these an organisation's agents made in the last 24 hours, from its log. */
async function madeToday(sql: Sql, tenantId: string, action: string): Promise<number> {
  return withTenant(sql, { tenantId }, async (tx) => {
    const [row] = await tx<{ n: number }[]>`
      select count(*)::int as n from audit_log
      where tenant_id = ${tenantId} and action = ${action} and details->>'via' = 'agent'
        and created_at > now() - interval '24 hours'`;
    return row?.n ?? 0;
  });
}

function guard(deps: Deps, rule: Rule): preHandlerHookHandler {
  return async (req) => {
    if (!forAgent(req)) return;
    if (rule.compose && body(req).translate === true)
      throw new HttpError(
        409,
        "agent_compose_translate",
        "composing in a language the topic isn't translated into starts a translation: translate it first with its estimate and a confirmed cap (start_topic_kit_translation), then compose",
      );
    if (rule.author && (typeof body(req).author !== "object" || body(req).author === null))
      throw new HttpError(
        400,
        "agent_author_required",
        "a version an agent writes names its author: the provider and model that wrote it",
      );
    if (rule.limit) {
      const limits = await agentKitLimits(deps.sql);
      const most = limits[rule.limit.of];
      if ((await madeToday(deps.sql, deps.owner(req), rule.limit.action)) >= most)
        throw new HttpError(
          429,
          "agent_kit_limit",
          `agents may create at most ${most} of these per organisation in 24 hours: the person goes on in the course studio`,
          { limit: most },
        );
    }
    if (!rule.revision) return;
    const id = params(req).id;
    // A malformed id: the route answers it.
    if (!Uuid.safeParse(id).success) return;
    await inScope(deps.sql, rule.revision, id!, deps.owner(req));
    await claim(deps.sql, rule.revision, id!, sentRevision(req));
  };
}

/** The answer tells the agent the topic's revision now, so it goes on without reading the topic again. */
const answered =
  (deps: Deps, rule: Rule): onSendHookHandler =>
  async (req: FastifyRequest, reply: FastifyReply, payload) => {
    if (!forAgent(req) || rule.revision !== "topic" || reply.statusCode >= 300 || typeof payload !== "string")
      return payload;
    const id = params(req).id;
    if (!Uuid.safeParse(id).success) return payload;
    const [row] = await deps.sql<{ revision: string }[]>`
      select to_char(updated_at at time zone 'UTC', ${REVISION_FORMAT}) as revision from kit_topics where id = ${id!}`;
    if (!row) return payload;
    try {
      const answer = JSON.parse(payload) as unknown;
      if (!answer || typeof answer !== "object" || Array.isArray(answer)) return payload;
      return JSON.stringify({ ...answer, topicRevision: row.revision });
    } catch {
      return payload;
    }
  };

export function agentEdits(app: FastifyInstance, deps: Deps) {
  const rules = rulesOf(deps.prefix);
  app.addHook("onRoute", (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    const rule = methods.map((m) => rules.get(`${m} ${route.url}`)).find(Boolean);
    if (!rule) return;
    const list = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
    route.preHandler = [...list(route.preHandler), guard(deps, rule)];
    route.onSend = [...list(route.onSend), answered(deps, rule)];
  });
}
