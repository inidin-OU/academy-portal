/**
 * Courses on request from the course factory (ADR 0251): a person's order (Pro, or a member of an
 * organisation) becomes an order job. It takes the owner's topic that fits the wish best, or creates
 * one; has it designed when it has no design; has the blocks it lacks written and checked; and
 * makes the person's course from them. Blocks that passed every check go into this person's course
 * without waiting for a person, as the course is only theirs; for the shared catalogue they stay
 * drafts a person approves. What the person said about themself is sealed and never goes into the
 * topic, which others share: its design gets the subject, the level and the size only.
 */
import type { KitBlockBody, StartCourseRequest } from "@academy/contracts";
import { courseCostCaps } from "./cost-caps.js";
import type { PlatformKms } from "../crypto/kms.js";
import type { Sql } from "../db/client.js";
import { HttpError, notFound } from "../errors.js";
import { factoryRunFor, noteRunCredit } from "../billing/runs.js";
import { courseFromKit } from "./course.js";
import { subjectWords } from "./sources.js";
import { createTopic, versionView } from "./store.js";
import { currentRequestId } from "../logging/context.js";
import { warnIgnored } from "../logging/ignored.js";

/** Hours a course of a size aims at. */
const HOURS = { short: 4, medium: 10, long: 24 } as const;
/** How long an order waits before it looks at its jobs again. */
export const ORDER_POLL = "30 seconds";

/** A Pro person, a member of an organisation, or a trainer ordering for teams (a draft in the catalogue; ADR 0252). */
export type OrderOwner =
  { accountId: string } | { tenantId: string; userId: string } | { tenantId: string; trainerId: string };

/** An order job's state: the wish, the jobs it started and the blocks it tried. */
export interface OrderState {
  order: {
    title: string;
    language: string;
    level: string;
    size: "short" | "medium" | "long";
    /** The jobs it started, whose costs count against its cap. */
    jobs: string[];
    /** Blocks it had written or checked once: not again. */
    tried: string[];
    created: boolean;
    /** A team order's trainer: the course is theirs to check and publish. */
    trainer?: string;
    /** It has run once: an organisation's subscribers heard it started (ADR 0252). */
    started?: boolean;
  };
}

/** The order waits for its jobs: looked at again after a while, not a failure. */
export class Later extends Error {
  constructor() {
    super("waiting for its jobs");
  }
}

const slugOf = (title: string) =>
  title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "course";

/**
 * The owner's topic that fits the title best: at least half of the title's subject words in the
 * topic's title or description (two of them when it has two or more), not archived. Null when none fits.
 */
export async function matchTopic(
  sql: Sql,
  tenantId: string | null,
  title: string,
  language: string,
): Promise<string | null> {
  const words = subjectWords(title);
  if (!words.length) return null;
  const topics = await sql<{ id: string; title: string; key: string; description: string; language: string }[]>`
    select id, title, key, description, language from kit_topics where tenant_id is not distinct from ${tenantId} and archived_at is null
  `;
  let best: { id: string; score: number } | null = null;
  for (const t of topics) {
    // Title and description only: a key may carry a random ending.
    const theirs = new Set(subjectWords(`${t.title} ${t.description}`));
    const shared = words.filter((w) => theirs.has(w)).length;
    // Half of the subject's words, and two of them when it has two or more.
    if (shared < Math.min(2, words.length)) continue;
    const score = shared / words.length + (t.language === language ? 0.05 : 0);
    if (score >= 0.5 && (!best || score > best.score)) best = { id: t.id, score };
  }
  return best?.id ?? null;
}

/**
 * Starts the order job: the owner's topic for the title, or a new one. The platform's orders use
 * the platform's topics (public); an organisation's member's use the organisation's (internal, on
 * its AI). Returns the job.
 */
export async function startKitOrder(
  sql: Sql,
  kms: PlatformKms,
  input: { request: StartCourseRequest; owner: OrderOwner },
): Promise<string> {
  const r = input.request;
  const tenantId = "tenantId" in input.owner ? input.owner.tenantId : null;
  // The month's runs are counted and this one recorded under one lock per organisation: runs
  // started at the same moment can't all pass the count, nor all take a pack's last run.
  return sql.begin(async (tx) => {
    const db = tx as unknown as Sql;
    if (tenantId) await db`select pg_advisory_xact_lock(hashtext(${"factory-runs:" + tenantId}))`;
    // An organisation's run counts against its plan's runs this month, else a pack's (ADR 0413); refused when both are used up.
    const paidBy = tenantId ? await factoryRunFor(db, tenantId) : null;
    let topicId = await matchTopic(db, tenantId, r.title, r.language);
    let created = false;
    if (!topicId) {
      const key = `${slugOf(r.title)}-${Math.random().toString(36).slice(2, 6)}`;
      topicId = await createTopic(
        db,
        {
          key,
          title: r.title.slice(0, 120).padEnd(2, "."),
          description: "",
          language: r.language as never,
          labLanguage: null,
          runtimeVersion: null,
          targetLanguage: null,
          cefr: null,
        },
        null,
        tenantId,
      );
      created = true;
    }
    const personal = { goal: r.goal, prior: r.prior, context: r.context, notes: r.notes, audience: r.audience };
    const state: OrderState = {
      order: {
        title: r.title,
        language: r.language,
        level: r.level,
        size: r.size,
        jobs: [],
        tried: [],
        created,
        ...("trainerId" in input.owner ? { trainer: input.owner.trainerId } : {}),
      },
    };
    const [job] = await db<{ id: string }[]>`
      insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, owner_account_id, owner_user_id, sealed_brief, request_id)
      values (${topicId}, 'order', 'design', ${db.json(state as never)}, ${r.hardCap ?? r.costCap}, false,
              ${"accountId" in input.owner ? input.owner.accountId : null}, ${"userId" in input.owner ? input.owner.userId : null},
              ${kms.sealSecret(JSON.stringify(personal))}, ${currentRequestId() ?? null})
      returning id
    `;
    if (paidBy?.by === "credit") await noteRunCredit(db, job!.id, paidBy.creditId);
    return job!.id;
  });
}

/** What the order's jobs have spent. */
async function spent(sql: Sql, jobs: string[]): Promise<number> {
  if (!jobs.length) return 0;
  const [s] = await sql<
    { eur: string }[]
  >`select coalesce(sum(cost_eur), 0) as eur from kit_jobs where id = any(${jobs}::uuid[])`;
  return Number(s!.eur);
}

/** What an order's step uses: the database, its notes, and starting, approving and topping up its jobs. */
export interface OrderTools {
  sql: Sql;
  note: (stage: string, note: string) => Promise<void>;
  startPlan: (
    topicId: string,
    body: { goal: string; audience: string; targetLevel: string; hours: number; costCap: number },
  ) => Promise<string>;
  startBlock: (
    topicId: string,
    key: string,
    body: { kind: "write" | "check"; versionId?: string; costCap: number },
  ) => Promise<string>;
  approveStep: (jobId: string) => Promise<void>;
  /** A job of the order at its cap goes on with more of the order's budget. */
  resume: (jobId: string, costCap: number) => Promise<void>;
}

/**
 * One stage of an order: design → writing → compose. Throws Later while its jobs work; the job
 * fails when they can't give it a course.
 */
export async function orderStep(t: OrderTools, job: OrderJob): Promise<"design" | "writing" | "compose" | null> {
  const { sql } = t;
  const o = job.state.order;
  o.started = true;
  const left = Number(job.costCapEur) - (await spent(sql, o.jobs));
  const jobs = o.jobs.length
    ? await sql<OrderChild[]>`
        select j.id, j.kind, j.status, j.wait_reason, coalesce((j.state->>'decide')::boolean, false) as decide, b.key as block_key, j.cost_eur, j.cost_cap_eur
        from kit_jobs j left join kit_blocks b on b.id = j.block_id where j.id = any(${o.jobs}::uuid[])`
    : [];
  const working = jobs.filter((j) => j.status === "queued" || j.status === "running");
  const waiting = jobs.filter((j) => j.status === "waiting");

  if (job.stage === "design") return designStage(t, job, { jobs, left });

  if (job.stage === "writing") return writingStage(t, job, { working, waiting, left });

  if (job.stage === "compose") return null;
  return "design";
}

/** An order's job as its step reads it. */
interface OrderJob {
  id: string;
  topicId: string;
  stage: string | null;
  state: OrderState;
  costCapEur: string;
  tenantId: string | null;
}

/** A job the order started, with what it has spent and may spend. */
interface OrderChild {
  id: string;
  kind: string;
  status: string;
  waitReason: string | null;
  decide: boolean;
  blockKey: string | null;
  costEur: string;
  costCapEur: string;
}

/** The design stage: the topic's design, started, waited for, topped up or taken as it is. */
async function designStage(
  t: OrderTools,
  job: OrderJob,
  { jobs, left }: { jobs: OrderChild[]; left: number },
): Promise<"writing"> {
  const { sql } = t;
  const o = job.state.order;
  const [topic] = await sql<{ plan: unknown }[]>`select plan from kit_topics where id = ${job.topicId}`;
  if (topic?.plan) return "writing";
  const plan = jobs.find((j) => j.kind === "plan");
  if (!plan) {
    // Another order (or a person in the factory) is designing this topic already: wait for its design
    // instead of failing on a second plan. Should that design end without
    // one, the next look starts this order's own.
    const [other] =
      await sql`select 1 from kit_jobs where topic_id = ${job.topicId} and kind = 'plan' and status in ('queued', 'running', 'waiting')`;
    if (other) {
      await t.note("design", "the topic is being designed for another order: waiting for that design");
      throw new Later();
    }
    if (left < 0.5) throw new HttpError(409, "kit_order_budget", "the order's budget doesn't reach a design");
    const id = await t.startPlan(job.topicId, {
      goal: `A course on ${o.title}`,
      audience: `Learners at ${o.level} level`,
      targetLevel: o.level === "beginner" ? "beginner" : o.level === "intermediate" ? "intermediate" : "advanced",
      hours: HOURS[o.size],
      costCap: Math.min(left, 10),
    });
    o.jobs.push(id);
    await t.note("design", "the topic has no design yet: designing it");
    throw new Later();
  }
  // A design out of revisions takes what it has when nothing structural is wrong; else the order stops.
  if (plan.status === "waiting" && plan.decide) {
    await t.approveStep(plan.id);
    await t.note("design", "the design's checks were used up: taking it as it is");
    throw new Later();
  }
  if (plan.status === "waiting") return topUp(t, plan, left);
  if (plan.status === "failed" || plan.status === "cancelled")
    throw new HttpError(409, "kit_order_design", "the topic's design didn't finish");
  throw new Later();
}

/** The writing stage: waiting jobs topped up, then every block not yet approved written or checked. */
async function writingStage(
  t: OrderTools,
  job: OrderJob,
  { working, waiting, left }: { working: OrderChild[]; waiting: OrderChild[]; left: number },
): Promise<"compose"> {
  const { sql } = t;
  const o = job.state.order;
  for (const w of waiting) await topUp(t, w, left / waiting.length);
  if (waiting.length) throw new Later();
  if (working.length) throw new Later();
  const due = await sql<{ key: string; draftId: string | null; ready: boolean }[]>`
    select b.key,
      (select v.id from kit_block_versions v where v.block_id = b.id and v.variant = 'base' and v.status = 'draft' order by v.content_version desc limit 1) as draft_id,
      exists (select 1 from kit_block_versions v where v.block_id = b.id and v.variant = 'base' and v.status = 'approved') as ready
    from kit_modules m join kit_module_blocks mb on mb.module_id = m.id join kit_blocks b on b.id = mb.block_id
    where m.topic_id = ${job.topicId} order by m.position, mb.position
  `;
  const gaps = await personalGaps(
    sql,
    due.filter((d) => !d.ready && d.draftId).map((d) => d.draftId!),
  );
  const todo = due.filter(
    (d) => !d.ready && !o.tried.includes(d.key) && (!d.draftId || (gaps.get(d.draftId) ?? []).length > 0),
  );
  if (!todo.length) return "compose";
  // What one block's job may spend at most (platform_settings 'courseCostCaps').
  const each = Math.min((await courseCostCaps(sql)).blockEur, left / todo.length);
  if (each < 0.2) throw new HttpError(409, "kit_order_budget", "the course would cost more than the order's budget");
  for (const d of todo) {
    const id = await t
      .startBlock(
        job.topicId,
        d.key,
        d.draftId ? { kind: "check", versionId: d.draftId, costCap: each } : { kind: "write", costCap: each },
      )
      .catch(
        warnIgnored(
          "kits.order-block",
          "an order's block job couldn't be started: the course goes on without it",
          null,
        ),
      );
    if (id) o.jobs.push(id);
    o.tried.push(d.key);
  }
  await t.note("blocks", `${todo.length} block(s) to write or check for the course`);
  throw new Later();
}

/** The gaps of drafts, as for approval: a draft without any passed every check. */
async function personalGaps(sql: Sql, ids: string[]): Promise<Map<string, string[]>> {
  if (!ids.length) return new Map();
  const out = new Map<string, string[]>();
  for (const id of ids) out.set(id, (await versionView(sql, id)).gaps);
  return out;
}

/**
 * A job of the order waits: at its cost cap it goes on with more of the order's budget while there is
 * some; a step a person must decide (it never waits at steps, being started without step mode) or
 * an empty budget ends the order.
 */
async function topUp(
  t: OrderTools,
  child: { id: string; waitReason: string | null; costEur: string; costCapEur: string },
  left: number,
): Promise<never> {
  if (child.waitReason !== "cost") throw new HttpError(409, "kit_order_step", "a job of the order waits for a person");
  if (left < 0.2) throw new HttpError(409, "kit_order_budget", "the course would cost more than the order's budget");
  await t.resume(
    child.id,
    Math.round((Number(child.costCapEur) + Math.min(left, (await courseCostCaps(t.sql)).blockEur)) * 100) / 100,
  );
  throw new Later();
}

/**
 * The person's course: the topic's approved blocks, and drafts that passed every check (only for
 * this course, ADR 0251), in the owner's place, given to them.
 */
export async function composeOrder(
  sql: Sql,
  job: {
    topicId: string;
    ownerAccountId: string | null;
    ownerUserId: string | null;
    trainer: string | null;
    tenantId: string | null;
  },
  academy: () => Promise<{ tenantId: string; authorId: string }>,
): Promise<{ courseId: string; lessons: number; skipped: string[] }> {
  const place = job.tenantId
    ? { tenantId: job.tenantId, authorId: (job.ownerUserId ?? job.trainer)! }
    : await academy();
  const drafts = await sql<{ id: string; body: KitBlockBody }[]>`
    select distinct on (v.block_id) v.id, v.body from kit_block_versions v join kit_blocks b on b.id = v.block_id
    where b.topic_id = ${job.topicId} and v.variant = 'base' and v.status = 'draft'
      and not exists (select 1 from kit_block_versions a where a.block_id = v.block_id and a.variant = 'base' and a.status = 'approved')
    order by v.block_id, v.content_version desc
  `;
  const gaps = await personalGaps(
    sql,
    drafts.map((d) => d.id),
  );
  const passed = new Set(drafts.filter((d) => (gaps.get(d.id) ?? ["x"]).length === 0).map((d) => d.id));
  const made = await courseFromKit(sql, job.topicId, place, { alsoVersions: passed });
  if (!made) throw notFound("course");
  // A team's course stays a draft of the catalogue for its trainer to check and publish (ADR 0252).
  if (job.ownerAccountId || job.ownerUserId) await giveCourse(sql, place.tenantId, made.courseId, job);
  return made;
}

/** The course is the person's only: restricted, published, with them in it (as ADR 0147, 0161). */
async function giveCourse(
  sql: Sql,
  tenantId: string,
  courseId: string,
  owner: { ownerAccountId: string | null; ownerUserId: string | null },
): Promise<void> {
  if (owner.ownerAccountId) {
    await sql`update courses set owner_account_id = ${owner.ownerAccountId}, access = 'restricted', status = 'published', published_at = now() where id = ${courseId}`;
    const [acc] = await sql<
      { email: string; name: string; locale: string | null }[]
    >`select email, name, locale from accounts where id = ${owner.ownerAccountId}`;
    let [user] = await sql<
      { id: string }[]
    >`select id from users where tenant_id = ${tenantId} and account_id = ${owner.ownerAccountId} limit 1`;
    if (!user && acc) {
      [user] = await sql<{ id: string }[]>`
        insert into users (tenant_id, email, name, roles, locale, external, account_id) values (${tenantId}, ${acc.email}, ${acc.name}, '{student}', ${acc.locale}, true, ${owner.ownerAccountId})
        on conflict (tenant_id, email) do update set account_id = excluded.account_id returning id
      `;
    }
    if (user) await enrol(sql, tenantId, courseId, user.id);
  } else if (owner.ownerUserId) {
    await sql`update courses set owner_user_id = ${owner.ownerUserId}, access = 'restricted', status = 'published', published_at = now() where id = ${courseId}`;
    await enrol(sql, tenantId, courseId, owner.ownerUserId);
  }
}

async function enrol(sql: Sql, tenantId: string, courseId: string, userId: string): Promise<void> {
  await sql`
    insert into course_enrollments (tenant_id, course_id, user_id, source) values (${tenantId}, ${courseId}, ${userId}, 'assigned')
    on conflict (course_id, user_id) do update set status = 'active'
  `;
}

/** An order job ended, or waits (ADR 0251): for the person's order and their notices. */
export interface KitOrderEvent {
  jobId: string;
  status: string;
  courseId: string | null;
  title: string;
}
const handlers = new Set<(e: KitOrderEvent) => Promise<void>>();

/** Subscribes to an order's end (a course or a failure); the returned function unsubscribes. */
export function onKitOrderChanged(handler: (e: KitOrderEvent) => Promise<void>): () => void {
  handlers.add(handler);
  return () => handlers.delete(handler);
}

/** Tells the subscribers how an order ended, once it has. */
export async function notifyOrder(
  sql: Sql,
  jobId: string,
  log?: { error(obj: unknown, msg?: string): void },
): Promise<void> {
  if (!handlers.size) return;
  const [j] = await sql<{ status: string; courseId: string | null; title: string | null }[]>`
    select status, course_id, state->'order'->>'title' as title from kit_jobs where id = ${jobId} and kind = 'order'
  `;
  if (!j) return;
  for (const h of handlers)
    await h({ jobId, status: j.status, courseId: j.courseId, title: j.title ?? "" }).catch((err) =>
      log?.error({ job: jobId, err: err instanceof Error ? err.message : String(err) }, "order handler failed"),
    );
}
