/** The plan an organisation is on, its plan month and what it uses against the plan's quotas (ADR 0098). */
import type { AddonEffect, OrganisationUsage, PlanFeature, PlanQuotas, PricingPlanKey } from "@academy/contracts";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { now } from "../time/clock.js";
import type { TenantPeriod } from "../time/customer.js";
import { factoryRunsThisMonth, runCreditsLeft } from "./run-counts.js";
import { planMonth, rangeOrPlanMonth } from "./plan-month.js";
export { planMonth, rangeOrPlanMonth } from "./plan-month.js";

/**
 * The plan an organisation is on and what it uses (ADR 0098). A plan given by the platform's team
 * wins, then a running subscription, else Free. Quotas only take effect while the plan is published
 * under Admin console → Pricing: until then nothing changes for anyone.
 */
export interface EffectivePlan {
  key: PricingPlanKey;
  source: "manual" | "subscription" | "free";
  /** Monthly active learners included, with any extra packs of 100. */
  learners: number;
  extraPacks: number;
  quotas: PlanQuotas;
  /** Functions the plan includes (ADR 0370), switched per plan in the admin console. */
  features: PlanFeature[];
  published: boolean;
  until: string | null;
  /** A plan given through a beta code (ADR 0408): it yields to a subscription of the organisation's own. */
  beta: boolean;
}

const LIVE = ["trialing", "active", "past_due"];

/**
 * Until when a plan runs: a plan given by hand, its last day (`YYYY-MM-DD`); a subscription, Stripe's instant its term
 * ends, which the web shows in the viewer's zone (ADR 0535 addendum Z6).
 */
function untilOf(manual: Date | null, periodEnd: Date | null): string | null {
  // zone: utc – a date column comes back as its day's midnight UTC, so this is the day stored
  if (manual) return manual.toISOString().slice(0, 10);
  return periodEnd?.toISOString() ?? null;
}

/** A plan the platform's team gave by hand (organisation_plans). */
type GivenPlan = {
  plan: PricingPlanKey;
  extraPacks: number;
  until: Date | null;
  beta: boolean;
  addons: Record<string, number>;
};
/** The organisation's newest running subscription. */
type LiveSubscription = { id: string; plan: PricingPlanKey; extraPacks: number; periodEnd: Date | null };
/** Where the plan comes from: a plan given by hand that holds, else a running subscription, else neither (Free). */
type PlanSources = { manual: GivenPlan | undefined; sub: LiveSubscription | undefined };
/** The plan's row in pricing_plans. */
type PricingRow = { learners: number; quotas: PlanQuotas; features: PlanFeature[]; published: boolean };

/** The plan given by hand and the running subscription, and which of them holds. */
async function planSources(sql: Sql | Tx, tenantId: string): Promise<PlanSources> {
  const [given] = await sql<GivenPlan[]>`
    select plan, extra_packs, until, beta, addons from organisation_plans where tenant_id = ${tenantId} and (until is null
      -- zone: customer – a plan given until a day holds until that day's end in the organisation's zone (ADR 0535, R21)
      or until >= (${now()}::timestamptz at time zone (select time_zone from tenants where id = ${tenantId}))::date)`;
  const [sub] =
    given && !given.beta
      ? []
      : await sql<LiveSubscription[]>`
    select id, plan, extra_packs, period_end from organisation_subscriptions where tenant_id = ${tenantId} and status = any(${LIVE}) order by created_at desc limit 1`;
  // A beta plan yields to a plan the organisation bought itself (ADR 0408).
  const manual = given && !(given.beta && sub) ? given : undefined;
  return { manual, sub };
}

/**
 * Add-ons add their effect to the quotas (ADR 0412, 0415): those given with a plan by hand, or
 * those running on the subscription (a cancelled one until its term ends). Units per add-on.
 */
async function addonUnits(sql: Sql | Tx, { manual, sub }: PlanSources): Promise<Record<string, number>> {
  const units: Record<string, number> = {};
  if (manual)
    for (const [k, q] of Object.entries(manual.addons ?? {})) units[k] = (units[k] ?? 0) + Math.max(0, Number(q) || 0);
  else if (sub)
    for (const r of await sql<{ addon: string; n: number }[]>`
    select addon, count(*)::int as n from organisation_subscription_addons where subscription_id = ${sub.id} and status in ('active', 'ending') group by addon`)
      units[r.addon] = r.n;
  return units;
}

/** Adds the add-ons' effects to `quotas` in place. */
async function addAddonEffects(sql: Sql | Tx, units: Record<string, number>, quotas: PlanQuotas): Promise<void> {
  if (Object.keys(units).length) {
    const effects = await sql<
      { key: string; effect: AddonEffect }[]
    >`select key, effect from organisation_addons where key in ${sql(Object.keys(units))}`;
    for (const { key: k, effect } of effects)
      for (const [q, v] of Object.entries(effect)) {
        const name = q as keyof PlanQuotas;
        if (typeof v === "number" && (quotas[name] !== undefined || name === "factoryRuns"))
          (quotas as Record<string, number | undefined>)[name] = (quotas[name] ?? 0) + v * units[k]!;
      }
  }
}

/** The plan as the callers see it, from its sources, its pricing row and the quotas with add-ons. */
function planOf(
  key: PricingPlanKey,
  { manual, sub }: PlanSources,
  p: PricingRow | undefined,
  extraPacks: number,
  quotas: PlanQuotas,
): EffectivePlan {
  return {
    key,
    source: manual ? "manual" : sub ? "subscription" : "free",
    learners: (p?.learners ?? 0) + extraPacks * 100,
    extraPacks,
    quotas,
    features: p?.features ?? [],
    published: p?.published ?? false,
    until: untilOf(manual?.until ?? null, sub?.periodEnd ?? null),
    beta: !!manual?.beta,
  };
}

/** The plan an organisation is on now, with its quotas and the add-ons' effects on them. */
export async function effectivePlan(sql: Sql | Tx, tenantId: string): Promise<EffectivePlan> {
  const sources = await planSources(sql, tenantId);
  const { manual, sub } = sources;
  const key = manual?.plan ?? sub?.plan ?? "free";
  const [p] = await sql<
    PricingRow[]
  >`select learners, quotas, features, published from pricing_plans where key = ${key}`;
  const extraPacks = manual?.extraPacks ?? sub?.extraPacks ?? 0;
  const units = await addonUnits(sql, sources);
  const quotas: PlanQuotas = { ...p!.quotas };
  await addAddonEffects(sql, units, quotas);
  return planOf(key, sources, p, extraPacks, quotas);
}

/**
 * Whether the organisation's plan includes a function (ADR 0370). Unlike quotas, a plan's features
 * hold whether it is published or not, so they apply during the beta too.
 */
export async function planIncludes(sql: Sql | Tx, tenantId: string, feature: PlanFeature): Promise<boolean> {
  const plan = await effectivePlan(sql, tenantId);
  return plan.features.includes(feature);
}

/**
 * People who learned in the organisation in a month: used a lesson, answered a quiz, handed in an
 * assignment, took part live, or used SCORM or a learning package. Administration and authoring
 * alone leave none of these traces.
 */
export async function activeLearners(sql: Sql | Tx, tenantId: string, start?: Date, end?: Date): Promise<number> {
  const { from, to } = await rangeOrPlanMonth(sql, tenantId, start, end);
  const [r] = await sql<{ n: number }[]>`select count(distinct user_id)::int as n from (
    select user_id from xapi_statements where tenant_id = ${tenantId} and stored_at >= ${from} and stored_at < ${to}
    union select user_id from quiz_attempts where tenant_id = ${tenantId} and created_at >= ${from} and created_at < ${to}
    union select user_id from lo_progress where tenant_id = ${tenantId} and updated_at >= ${from} and updated_at < ${to}
    union select user_id from assignment_submissions where tenant_id = ${tenantId} and submitted_at >= ${from} and submitted_at < ${to}
    union select user_id from live_attendance_events where tenant_id = ${tenantId} and occurred_at >= ${from} and occurred_at < ${to}
    union select user_id from scorm_attempts where tenant_id = ${tenantId} and updated_at >= ${from} and updated_at < ${to}
    union select user_id from package_registrations where tenant_id = ${tenantId} and created_at >= ${from} and created_at < ${to}
  ) a where user_id is not null
    -- People from a foreign LMS are counted apart (ADR 0429, point 7).
    and not exists (select 1 from users u where u.id = a.user_id and u.lms_guest_until is not null)`;
  return r?.n ?? 0;
}

/** People who came from a foreign LMS in a month (ADR 0429): a guest per launch, erased or not. */
export async function lmsGuests(sql: Sql | Tx, tenantId: string, start?: Date, end?: Date): Promise<number> {
  const { from, to } = await rangeOrPlanMonth(sql, tenantId, start, end);
  const [r] = await sql<{ n: number }[]>`select count(*)::int as n from users
    where tenant_id = ${tenantId} and lms_guest_until is not null and lms_guest_until <> 'infinity' and created_at >= ${from} and created_at < ${to}`;
  return r?.n ?? 0;
}

/** Files the organisation keeps: videos, course and diagram files, live and mentoring files, packages, assignments, Creative assets. */
export async function mediaBytes(sql: Sql | Tx, tenantId: string): Promise<number> {
  const [r] = await sql<{ b: string | null }[]>`select sum(b)::text as b from (
    select size_bytes as b from video_assets where tenant_id = ${tenantId}
    union all select size_bytes from course_files where tenant_id = ${tenantId}
    union all select size_bytes from lesson_pictures where tenant_id = ${tenantId}
    union all select size_bytes from diagram_files where tenant_id = ${tenantId}
    union all select size_bytes from live_session_files where tenant_id = ${tenantId}
    union all select size_bytes from mentoring_files where tenant_id = ${tenantId}
    union all select bytes from scorm_packages where tenant_id = ${tenantId}
    union all select bytes from learning_packages where tenant_id = ${tenantId}
    union all select coalesce(file_size, 0) from assignment_submissions where tenant_id = ${tenantId}
    union all select coalesce(ca.bytes, ca.reserved_bytes) from creative_assets ca join creative_artifacts ar on ar.id = ca.artifact_id
      join creative_spaces s on s.id = ar.space_id where s.tenant_id = ${tenantId}
  ) x`;
  return Number(r?.b ?? 0);
}

/** Lab work the organisation keeps (ADR 0201): project files and their versions, saved states, Git repositories. */
export async function labBytes(sql: Sql | Tx, tenantId: string): Promise<number> {
  const [r] = await sql<{ b: string | null }[]>`select sum(b)::text as b from (
    select octet_length(files::text)::bigint as b from lab_projects where tenant_id = ${tenantId}
    union all select octet_length(files::text) from lab_project_versions where tenant_id = ${tenantId}
    union all select bytes from lab_project_states where tenant_id = ${tenantId}
    union all select size_bytes from git_repos where tenant_id = ${tenantId}
  ) x`;
  return Number(r?.b ?? 0);
}

/** Minutes the organisation's lab sessions ran in a month, from ready to stopped (or now). */
export async function labMinutes(sql: Sql | Tx, tenantId: string, start?: Date, end?: Date): Promise<number> {
  const { from, to } = await rangeOrPlanMonth(sql, tenantId, start, end);
  const [r] = await sql<{ m: number }[]>`
    select coalesce(sum(extract(epoch from least(coalesce(stopped_at, now()), now(), ${to}) - greatest(ready_at, ${from})) / 60), 0)::int as m
    from lab_sessions where tenant_id = ${tenantId} and ready_at is not null and ready_at < ${to} and (stopped_at is null or stopped_at > ${from})`;
  return Math.max(0, r?.m ?? 0);
}

/** Places the organisation's sessions take now; a session's places follow its environment (ADR 0183). */
export async function labPlacesNow(sql: Sql | Tx, tenantId: string): Promise<number> {
  const [r] = await sql<
    { n: number }[]
  >`select coalesce(sum(greatest(coalesce((spec->>'places')::int, 1), 1)), 0)::int as n
    from lab_sessions where tenant_id = ${tenantId} and status in ('starting', 'running', 'stopping')`;
  return r?.n ?? 0;
}

/**
 * A new lab session of the organisation, if the plan has room (ADR 0201): a place for it and storage
 * left. No hours (ADR 0215): a learner's time is the course's or the class's. Running sessions are never stopped. Sessions in the
 * organisation's own pool count against its servers, not against the plan.
 */
export async function assertLabSessionFits(sql: Sql | Tx, tenantId: string, places: number): Promise<void> {
  const plan = await effectivePlan(sql, tenantId);
  if (!plan.published) return;
  const q = plan.quotas;
  if ((await labPlacesNow(sql, tenantId)) + places > q.labPlaces)
    throw new HttpError(
      409,
      "plan_quota_lab_places",
      "all of the organisation's lab places are taken; try again when a session ends",
    );
  if ((await labBytes(sql, tenantId)) >= q.labStorageGb * GB)
    throw new HttpError(
      409,
      "plan_quota_lab_storage",
      "the organisation's lab storage is full; delete old projects or upgrade the plan",
    );
}

/** Keeps the most places the organisation's sessions took at once in its plan month (for the plan page and the warnings). */
export async function noteLabPlaces(sql: Sql | Tx, tenantId: string): Promise<void> {
  const places = await labPlacesNow(sql, tenantId);
  const month = await planMonth(sql, tenantId);
  await sql`insert into organisation_usage (tenant_id, month, lab_peak_places) values (${tenantId}, ${month.key}::date, ${places})
    on conflict (tenant_id, month) do update set lab_peak_places = greatest(organisation_usage.lab_peak_places, excluded.lab_peak_places)`;
}

/** Everything measured for the organisation's page and the warnings, in its plan month (given, else the current one). */
export async function organisationUsage(
  sql: Sql | Tx,
  tenantId: string,
  month?: TenantPeriod,
): Promise<OrganisationUsage> {
  const period = month ?? (await planMonth(sql, tenantId));
  const from = period.start,
    to = period.next;
  const [k] = await sql<{ docs: number; bytes: string | null; sources: number }[]>`select
    (select count(*)::int from knowledge_documents where tenant_id = ${tenantId} and status in ('awaiting_content', 'pending', 'processing', 'ready', 'review')) as docs,
    (select sum(stored_bytes)::text from knowledge_documents where tenant_id = ${tenantId}) as bytes,
    (select count(*)::int from knowledge_sources where tenant_id = ${tenantId}) as sources`;
  const [l] = await sql<{ minutes: number }[]>`select count(*)::int as minutes from live_attendance_events
    where tenant_id = ${tenantId} and kind = 'heartbeat' and occurred_at >= ${from} and occurred_at < ${to}`;
  const [c] = await sql<
    { rooms: number }[]
  >`select count(*)::int as rooms from creative_spaces where tenant_id = ${tenantId} and status = 'active' and kind <> 'personal'`;
  const [p] = await sql<
    { peak: number }[]
  >`select lab_peak_places as peak from organisation_usage where tenant_id = ${tenantId} and month = ${period.key}::date`;
  return {
    month: period.key.slice(0, 7),
    timeZone: period.zone,
    activeLearners: await activeLearners(sql, tenantId, from, to),
    lmsGuests: await lmsGuests(sql, tenantId, from, to),
    mediaBytes: await mediaBytes(sql, tenantId),
    knowledgeBytes: Number(k?.bytes ?? 0),
    knowledgeDocuments: k?.docs ?? 0,
    knowledgeSources: k?.sources ?? 0,
    liveMinutes: l?.minutes ?? 0,
    creativeRooms: c?.rooms ?? 0,
    labMinutes: await labMinutes(sql, tenantId, from, to),
    labBytes: await labBytes(sql, tenantId),
    labPeakPlaces: Math.max(p?.peak ?? 0, await labPlacesNow(sql, tenantId)),
    factoryRuns: await factoryRunsThisMonth(sql, tenantId, from, to),
    runCredits: await runCreditsLeft(sql, tenantId),
  };
}

const GB = 1024 ** 3;

/** A new file must still fit in the plan's media storage (only while the plan is published). */
export async function assertMediaFits(sql: Sql | Tx, tenantId: string, bytes: number): Promise<void> {
  const plan = await effectivePlan(sql, tenantId);
  if (!plan.published) return;
  if ((await mediaBytes(sql, tenantId)) + bytes > plan.quotas.mediaGb * GB)
    throw new HttpError(
      409,
      "plan_quota_media",
      "the organisation's media storage is full; upgrade the plan or remove files",
    );
}

/** One more Creative room, if the plan has room for it. */
export async function assertCreativeRoomFits(sql: Sql | Tx, tenantId: string): Promise<void> {
  const plan = await effectivePlan(sql, tenantId);
  if (!plan.published) return;
  const [c] = await sql<
    { n: number }[]
  >`select count(*)::int as n from creative_spaces where tenant_id = ${tenantId} and status = 'active' and kind <> 'personal'`;
  if ((c?.n ?? 0) >= plan.quotas.creativeRooms)
    throw new HttpError(409, "plan_quota_creative", "the organisation's plan has no more Creative rooms");
}

/** A new person in a live room, if it isn't full; people already in it and the host always get back in. */
export async function assertLiveRoomFits(
  sql: Sql | Tx,
  tenantId: string,
  sessionId: string,
  userId: string,
): Promise<void> {
  const plan = await effectivePlan(sql, tenantId);
  if (!plan.published) return;
  const [c] = await sql<
    { n: number; me: boolean; host: boolean }[]
  >`select count(*)::int as n, coalesce(bool_or(user_id = ${userId}), false) as me,
    exists (select 1 from live_sessions where id = ${sessionId} and host_id = ${userId}) as host
    from live_participants where session_id = ${sessionId} and removed_at is null`;
  if (!c?.me && !c?.host && (c?.n ?? 0) >= plan.quotas.liveRoomSize)
    throw new HttpError(409, "plan_quota_live", "this live room is full for the organisation's plan");
}

/** The knowledge limits a published plan sets, below an explicit setting of the platform's team. */
export async function planKnowledgeLimits(
  sql: Sql | Tx,
  tenantId: string,
): Promise<{ documents: number; storageMb: number } | null> {
  const plan = await effectivePlan(sql, tenantId);
  return plan.published ? { documents: plan.quotas.knowledgeDocuments, storageMb: plan.quotas.knowledgeMb } : null;
}
