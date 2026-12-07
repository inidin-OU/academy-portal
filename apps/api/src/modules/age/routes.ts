/** Age groups and statuses of people (ADR 0216, 0217): their own, the organisation's minors switch and its settings. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  engagementKinds,
  SaveMinorAssessmentRequest,
  SaveMyAgeRequest,
  SaveOrgMinorsRequest,
  SetPersonAgeRequest,
  type OrgMinorsView,
  type AgeGroup,
  type EngagementKind,
  type MyAgeView,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import {
  ageRowOf,
  isMinor,
  policyForSubject,
  subjectOf,
  subjectOfUser,
  younger,
  type PolicySubject,
} from "../../policy/learner.js";

/** The age groups a scope may have (free learners: "platform"). */
export async function ageOptions(sql: Sql | Tx, scope: PolicySubject["scope"]): Promise<AgeGroup[]> {
  const rows = await sql<{ ageGroup: AgeGroup }[]>`
    select k.age_group from organisation_kind_age_groups k join age_groups g on g.key = k.age_group where k.kind = ${scope} order by g.sort
  `;
  return rows.map((r) => r.ageGroup);
}

/** The statuses a scope offers, with their youngest age; none for free learners. */
export async function engagementOptions(
  sql: Sql | Tx,
  scope: PolicySubject["scope"],
): Promise<{ key: EngagementKind; minAge: number }[]> {
  if (scope === "platform") return [];
  return sql<
    { key: EngagementKind; minAge: number }[]
  >`select key, min_age from engagement_kinds where ${scope} = any (kinds) order by sort`;
}

/** Whether a status fits an age group: nobody younger than its youngest age has it. */
async function fits(sql: Sql | Tx, group: AgeGroup, engagement: EngagementKind): Promise<boolean> {
  const [r] = await sql<{ ok: boolean }[]>`
    select coalesce(g.max_age, 200) >= e.min_age as ok from age_groups g, engagement_kinds e where g.key = ${group} and e.key = ${engagement}
  `;
  return r?.ok ?? false;
}

/** Writes one side of a person's age group and status (only what is given). */
export async function writeAge(
  sql: Sql | Tx,
  s: PolicySubject,
  set: {
    self?: AgeGroup;
    org?: { group: AgeGroup; by: string | null; source: "organisation" | "import" | "sso" };
    engagement?: { kind: EngagementKind; source: "self" | "organisation" | "import" | "sso" };
  },
) {
  const self = set.self ?? null,
    org = set.org?.group ?? null,
    kind = set.engagement?.kind ?? null;
  if (s.accountId)
    await sql`insert into account_age_status (account_id) values (${s.accountId}) on conflict (account_id) do nothing`;
  else await sql`insert into account_age_status (user_id) values (${s.userId}) on conflict (user_id) do nothing`;
  await sql`
    update account_age_status set
      self_group = coalesce(${self}, self_group),
      self_at = case when ${self}::text is null then self_at else now() end,
      org_group = coalesce(${org}, org_group),
      org_by = case when ${org}::text is null then org_by else ${set.org?.by ?? null}::uuid end,
      org_at = case when ${org}::text is null then org_at else now() end,
      org_source = case when ${org}::text is null then org_source else ${set.org?.source ?? null} end,
      engagement = coalesce(${kind}, engagement),
      engagement_source = case when ${kind}::text is null then engagement_source else ${set.engagement?.source ?? null} end,
      engagement_at = case when ${kind}::text is null then engagement_at else now() end,
      updated_at = now()
    where ${s.accountId ? sql`account_id = ${s.accountId}` : sql`user_id = ${s.userId}`}
  `;
}

/**
 * Checks and writes what an organisation sets for one of its people (Manage → People, invitations,
 * imports): an age group its kind allows and a status that fits it. Free learners set their own.
 */
export async function setByOrganisation(
  sql: Sql | Tx,
  userId: string,
  input: { ageGroup: AgeGroup | null; engagement: EngagementKind | null },
  by: { actorId: string | null; source: "organisation" | "import" | "sso" },
) {
  if (!input.ageGroup && !input.engagement) return;
  const s = await subjectOfUser(sql, userId);
  if (!s) throw notFound("person");
  if (s.scope === "platform") throw new HttpError(409, "external_learner", "free learners set their own age group");
  if (input.ageGroup && !(await ageOptions(sql, s.scope)).includes(input.ageGroup)) {
    throw new HttpError(
      400,
      "age_group_not_allowed",
      `this kind of organisation can't have people aged ${input.ageGroup}`,
    );
  }
  if (input.engagement && !(await engagementOptions(sql, s.scope)).some((e) => e.key === input.engagement)) {
    throw new HttpError(400, "engagement_not_allowed", "not a status of this kind of organisation");
  }
  const row = await ageRowOf(sql, s);
  const group = input.ageGroup ?? younger(row.selfGroup, row.orgGroup);
  const engagement = input.engagement ?? row.engagement;
  if (group && engagement && !(await fits(sql, group, engagement)))
    throw new HttpError(400, "engagement_too_young", "nobody of that age group has this status");
  await writeAge(sql, s, {
    ...(input.ageGroup ? { org: { group: input.ageGroup, by: by.actorId, source: by.source } } : {}),
    ...(input.engagement ? { engagement: { kind: input.engagement, source: by.source } } : {}),
  });
}

/**
 * A rule presets a person's status (ADR 0216) while none is set, inside the organisation's
 * transaction; the person sees it chosen at the first sign-in. "already": one is set.
 */
export async function presetEngagement(
  tx: Tx,
  userId: string,
  engagement: EngagementKind,
): Promise<"set" | "already" | "unavailable"> {
  const [u] = await tx<
    { accountId: string | null; external: boolean }[]
  >`select account_id, external from users where id = ${userId}`;
  if (!u || u.external) return "unavailable";
  const key = u.accountId ? tx`account_id = ${u.accountId}` : tx`user_id = ${userId}`;
  if (u.accountId)
    await tx`insert into account_age_status (account_id) values (${u.accountId}) on conflict (account_id) do nothing`;
  else await tx`insert into account_age_status (user_id) values (${userId}) on conflict (user_id) do nothing`;
  const done = await tx`
    update account_age_status set engagement = ${engagement}, engagement_source = 'organisation', engagement_at = now(), updated_at = now()
    where ${key} and engagement is null returning id
  `;
  return done.length ? "set" : "already";
}

/** Statuses as spreadsheets name them, besides their keys. */
const ENGAGEMENT_NAMES: Record<string, EngagementKind> = {
  mitarbeitende: "employee",
  mitarbeiter: "employee",
  mitarbeiterin: "employee",
  angestellte: "employee",
  auszubildende: "apprentice",
  azubi: "apprentice",
  auszubildender: "apprentice",
  lehrling: "apprentice",
  dual_studierende: "dual_student",
  werkstudent: "working_student",
  werkstudentin: "working_student",
  werkstudierende: "working_student",
  studentische_hilfskraft: "working_student",
  praktikant: "intern",
  praktikantin: "intern",
  schuelerpraktikum: "pupil_internship",
  schülerpraktikum: "pupil_internship",
  aushilfe: "temporary",
  minijob: "temporary",
  extern: "external",
  fuehrungskraft: "manager",
  führungskraft: "manager",
  sonstige: "other",
};

/** Parses a status cell of an import: a key or a usual name, or empty (left out). */
export function importedEngagement(cell: string | undefined): EngagementKind | null | "invalid" {
  const v = cell
    ?.trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (!v) return null;
  return (engagementKinds as readonly string[]).includes(v)
    ? (v as EngagementKind)
    : (ENGAGEMENT_NAMES[v] ?? "invalid");
}

/** Parses a cell of an import: a key, or empty (left out). */
export function importedAge(cell: string | undefined): AgeGroup | null | "invalid" {
  const v = cell
    ?.trim()
    .toLowerCase()
    .replace(/[\s–-]+/g, "_")
    .replace(/\+$/, "_plus");
  if (!v) return null;
  return (["under_6", "6_9", "10_13", "14_15", "16_17", "18_plus"] as const).find((g) => g === v) ?? "invalid";
}

const IdParams = z.object({ id: z.uuid() });

/** What the age route groups share, built once per registration. */
function ageContext(app: FastifyInstance, { sql }: { sql: Sql }) {
  const signedIn = { preHandler: [app.authenticateAccount] };
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  return { sql, signedIn, admins };
}

type AgeContext = ReturnType<typeof ageContext>;

/** A person's own age group and status, and whether the AI is open to them. */
function registerMyAgeRoutes(app: FastifyInstance, shared: AgeContext): void {
  const { sql, signedIn } = shared;
  async function myView(user: Parameters<typeof subjectOf>[1]): Promise<MyAgeView> {
    const s = await subjectOf(sql, user);
    if (!s) throw notFound("person");
    const row = await ageRowOf(sql, s);
    const policy = await policyForSubject(sql, s);
    return {
      ageGroup: policy.ageGroup,
      self: row.selfGroup,
      organisation: row.orgGroup,
      managed: s.scope !== "platform",
      conflict: !!row.selfGroup && !!row.orgGroup && row.selfGroup !== row.orgGroup,
      engagement: row.engagement,
      engagementSource: row.engagementSource,
      needs: policy.needs,
      ageOptions: await ageOptions(sql, s.scope),
      engagementOptions: await engagementOptions(sql, s.scope),
      ai: policy.ai,
    };
  }

  /** My age group and status, and whether the AI is open to me (ADR 0216). */
  app.get("/v1/me/age", signedIn, async (req): Promise<MyAgeView> => myView(req.user));

  /**
   * I tell my age group (and in an organisation my status, unless it set one). Moving myself out of
   * an age group under 18 needs my organisation; a status my organisation set stays its own.
   */
  app.put("/v1/me/age", signedIn, async (req): Promise<MyAgeView> => {
    const body = parseBody(SaveMyAgeRequest, req.body);
    const s = await subjectOf(sql, req.user);
    if (!s) throw notFound("person");
    if (!(await ageOptions(sql, s.scope)).includes(body.ageGroup)) {
      throw new HttpError(
        400,
        s.scope === "platform" ? "adults_only" : "age_group_not_allowed",
        s.scope === "platform"
          ? "the platform is open to people of 18 and over"
          : `this kind of organisation can't have people aged ${body.ageGroup}`,
      );
    }
    const row = await ageRowOf(sql, s);
    if (isMinor(row.selfGroup) && !isMinor(body.ageGroup))
      throw new HttpError(
        409,
        "ask_your_organisation",
        "your organisation changes an age group under 18 to 18 and over",
      );
    let engagement: { kind: EngagementKind; source: "self" } | undefined;
    if (body.engagement && s.scope !== "platform") {
      if (row.engagementSource && row.engagementSource !== "self" && row.engagement !== body.engagement)
        throw new HttpError(409, "set_by_organisation", "your organisation set your status");
      if (!(await engagementOptions(sql, s.scope)).some((e) => e.key === body.engagement))
        throw new HttpError(400, "engagement_not_allowed", "not a status of this kind of organisation");
      if (!row.engagementSource || row.engagementSource === "self")
        engagement = { kind: body.engagement, source: "self" };
    }
    const group = younger(body.ageGroup, row.orgGroup)!;
    const status = engagement?.kind ?? row.engagement;
    if (status && !(await fits(sql, group, status)))
      throw new HttpError(400, "engagement_too_young", "nobody of that age group has this status");
    await writeAge(sql, s, { self: body.ageGroup, ...(engagement ? { engagement } : {}) });
    return myView(req.user);
  });
}

/** Minors in training (ADR 0217): the organisation's switch, its contact and its assessment. */
function registerMinorsRoutes(app: FastifyInstance, shared: AgeContext): void {
  const { sql, admins } = shared;
  async function minorsView(tenantId: string): Promise<OrgMinorsView> {
    const [t] = await sql<{ enabledAt: Date | null; contact: string | null; assessmentAt: Date | null }[]>`
      select minors_enabled_at as enabled_at, minors_contact as contact, minor_assessment_at as assessment_at from tenants where id = ${tenantId}
    `;
    const [n] = await sql<
      { n: number }[]
    >`select count(*)::int as n from user_age_groups g join users u on u.id = g.user_id where g.tenant_id = ${tenantId} and g.minor and u.erased_at is null`;
    const [p] = await sql<{ value: unknown }[]>`select value from platform_settings where key = 'minorAssessment'`;
    return {
      enabled: !!t?.enabledAt,
      enabledAt: t?.enabledAt?.toISOString() ?? null,
      contact: t?.contact ?? null,
      minors: n?.n ?? 0,
      assessment: {
        enabled: !!t?.assessmentAt,
        enabledAt: t?.assessmentAt?.toISOString() ?? null,
        allowedByPlatform: p?.value !== false,
      },
    };
  }

  /** Minors in training (ADR 0217): whether people under 18 may use the AI features made for them. */
  app.get("/v1/admin/minors", admins, async (req): Promise<OrgMinorsView> => minorsView(req.user.tid));

  app.put("/v1/admin/minors", admins, async (req): Promise<OrgMinorsView> => {
    const body = parseBody(SaveOrgMinorsRequest, req.body);
    const tenantId = req.user.tid;
    if (body.enabled) {
      if (!body.lawful || !body.providerAllows || !body.contact)
        throw new HttpError(400, "minors_confirmations", "confirm both points and name a contact person");
      await sql`update tenants set minors_enabled_at = coalesce(minors_enabled_at, now()), minors_enabled_by = ${req.user.sub}, minors_contact = ${body.contact} where id = ${tenantId}`;
    } else {
      // Off again: the AI closes to minors, and so do placement and evidence.
      await sql`update tenants set minors_enabled_at = null, minors_enabled_by = ${req.user.sub}, minor_assessment_at = null where id = ${tenantId}`;
    }
    await withTenant(sql, { tenantId }, (tx) =>
      audit(tx, {
        tenantId,
        actorId: req.user.sub,
        action: body.enabled ? "minors.enabled" : "minors.disabled",
        target: `tenant:${tenantId}`,
        details: { contact: body.contact || null },
      }),
    );
    return minorsView(tenantId);
  });

  app.put("/v1/admin/minors/assessment", admins, async (req): Promise<OrgMinorsView> => {
    const body = parseBody(SaveMinorAssessmentRequest, req.body);
    const tenantId = req.user.tid;
    if (body.enabled) {
      const view = await minorsView(tenantId);
      if (!view.enabled) throw new HttpError(409, "minors_off", "switch minors in training on first");
      if (!view.assessment.allowedByPlatform)
        throw new HttpError(409, "assessment_locked", "the platform doesn't allow placement and evidence for minors");
      if (!body.checked)
        throw new HttpError(400, "assessment_unchecked", "confirm that your organisation checked this itself");
      await sql`update tenants set minor_assessment_at = coalesce(minor_assessment_at, now()), minor_assessment_by = ${req.user.sub} where id = ${tenantId}`;
    } else {
      await sql`update tenants set minor_assessment_at = null, minor_assessment_by = ${req.user.sub} where id = ${tenantId}`;
    }
    await withTenant(sql, { tenantId }, (tx) =>
      audit(tx, {
        tenantId,
        actorId: req.user.sub,
        action: body.enabled ? "minors.assessment_enabled" : "minors.assessment_disabled",
        target: `tenant:${tenantId}`,
      }),
    );
    return minorsView(tenantId);
  });
}

/** An administrator sets a person's age group and status. */
function registerPersonAgeRoutes(app: FastifyInstance, shared: AgeContext): void {
  const { sql, admins } = shared;
  /** An administrator sets a person's age group and status (Manage → People). */
  app.put("/v1/admin/people/:id/age", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(SetPersonAgeRequest, req.body);
    const [u] = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx<{ id: string }[]>`select id from users where id = ${id} and erased_at is null`,
    );
    if (!u) throw notFound("person");
    await setByOrganisation(sql, id, body, { actorId: req.user.sub, source: "organisation" });
    await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "person.age_set",
        target: `user:${id}`,
        details: { ageGroup: body.ageGroup, engagement: body.engagement },
      }),
    );
    const row = await ageRowOf(sql, (await subjectOfUser(sql, id))!);
    return {
      ageGroup: younger(row.selfGroup, row.orgGroup),
      engagement: row.engagement,
      ageConflict: !!row.selfGroup && !!row.orgGroup && row.selfGroup !== row.orgGroup,
    };
  });
}

/** Registers the age routes on the app: a person's own, and the organisation's for its people. */
export async function ageRoutes(app: FastifyInstance, deps: { sql: Sql }) {
  const shared = ageContext(app, deps);
  registerMyAgeRoutes(app, shared);
  registerMinorsRoutes(app, shared);
  registerPersonAgeRoutes(app, shared);
}
