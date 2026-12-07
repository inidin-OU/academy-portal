import {
  aiFunctionKeys,
  ageGroups,
  type AiFunctionKey,
  type AgeGroup,
  type EngagementKind,
  type OrganisationKind,
  type PolicyBlock,
  type RestrictionPurpose,
} from "@academy/contracts";
import type { Claims } from "../auth/plugin.js";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { purposesOf } from "./person-rights.js";

/**
 * The learner policy (ADR 0216, 0217): from a person's age group, status and the kind of their
 * organisation, what they may use. It is asked wherever the AI is used (`gateway.admit`,
 * `admitPlatformAi`, the companion's checks), so a kind or age group added later brings rules, not
 * new checks. Adults: everything as before. Minors (14–17 in companies): only once their
 * organisation switched "minors in training" on, and then only the ways to learn that were made
 * for them (`use: "learning"`), with their protections; everything else stays closed to them.
 * A person who restricted the processing of their data for the AI (Art. 18 GDPR, ADR 0293, 0297)
 * gets none of the personal uses, whatever their age.
 */

/** Switched by AGE_POLICY (set in createServices); tests that don't answer the age question leave it off. */
let enabled = true;
export function setLearnerPolicy(on: boolean) {
  enabled = on;
}

/** Whose age it is: an account, or an LMS-created user without one; free learners are the platform's. */
export interface PolicySubject {
  accountId: string | null;
  userId: string | null;
  /** "platform" for free learners (platform accounts, also inside an organisation as its learner). */
  scope: OrganisationKind | "platform";
  tenantId: string | null;
}

export interface AgeRow {
  selfGroup: AgeGroup | null;
  orgGroup: AgeGroup | null;
  engagement: EngagementKind | null;
  engagementSource: "self" | "organisation" | "import" | "sso" | null;
}

/** What an organisation switched on for its minors (ADR 0217), and whether the platform lets it assess them. */
export interface MinorSettings {
  enabled: boolean;
  contact: string | null;
  assessment: boolean;
  platformAllowsAssessment: boolean;
}

/**
 * What a request to the AI is for: learning (made for minors too), feedback on a person's language
 * (learning that assesses, ADR 0291), placement or evidence (a second switch for minors), help with
 * a text the person hands over in that moment (dictation, reading aloud: made for minors too, and
 * it reads nothing kept about them), or anything else.
 */
export type AiUse = "general" | "learning" | "feedback" | "placement" | "evidence" | "assist";

/**
 * The uses that process the person's own words, voice or what is known about them: closed while they
 * restrict the purpose "ai" (ADR 0293, 0297). Dictation and reading aloud ("assist") send what they
 * say or write to an AI service too, so they count (ADR 0297; ADR 0293 had left them open).
 * "general" is the staff's content tools, on course material rather than on the person.
 */
const PERSONAL_USES: ReadonlySet<AiUse> = new Set(["learning", "feedback", "placement", "evidence", "assist"]);

/** The organisation's switch each use answers to (ADR 0291); the others have none of their own. */
const FUNCTION_OF_USE: Partial<Record<AiUse, AiFunctionKey>> = {
  placement: "placement",
  evidence: "evidence",
  feedback: "language_feedback",
};

const ALL_ON = Object.fromEntries(aiFunctionKeys.map((k) => [k, true])) as Record<AiFunctionKey, boolean>;

export interface LearnerPolicy {
  ageGroup: AgeGroup | null;
  minor: boolean;
  needs: ("age" | "engagement")[];
  ai: { allowed: boolean; reason: PolicyBlock | null };
  /** Minors only: whom they can turn to in their organisation (named by the companion). */
  contact: string | null;
  allows: { realtime: boolean; placement: boolean; evidence: boolean; purchases: boolean };
  /**
   * The organisation's AI functions (ADR 0291): false where it switched one off. Free learners have
   * no organisation over them: all on. Asked for everyone, also while AGE_POLICY is off.
   */
  functions: Record<AiFunctionKey, boolean>;
  /** Each sentence is checked before it is shown or spoken (minors). */
  contentCheck: boolean;
  /** Days private conversations are kept (null: as long as the person keeps them). Recordings are kept only with consent (ADR 0293). */
  retention: { chatDays: number | null };
  /** The purposes the person restricted the processing of their data for, where this policy applies (Art. 18 GDPR, ADR 0297). */
  restricted: RestrictionPurpose[];
  version: number;
}

export const POLICY_VERSION = 2;
/** Minors' private conversations go after this many days (ADR 0217). */
export const MINOR_CHAT_DAYS = 90;

/** The younger of two groups (youngest first in `ageGroups`). */
export const younger = (a: AgeGroup | null, b: AgeGroup | null): AgeGroup | null =>
  a && b ? (ageGroups.indexOf(a) <= ageGroups.indexOf(b) ? a : b) : (a ?? b);

export const isMinor = (g: AgeGroup | null) => g !== null && g !== "18_plus";

export async function subjectOfAccount(sql: Sql | Tx, accountId: string): Promise<PolicySubject> {
  const [a] = await sql<{ tenantId: string | null; kind: OrganisationKind | null }[]>`
    select a.tenant_id, t.kind from accounts a left join tenants t on t.id = a.tenant_id where a.id = ${accountId}
  `;
  return {
    accountId,
    userId: null,
    scope: a?.tenantId ? (a.kind ?? "business") : "platform",
    tenantId: a?.tenantId ?? null,
  };
}

/** An organisation's user: their account's, or the platform account's for its learner records. */
export async function subjectOfUser(sql: Sql | Tx, userId: string): Promise<PolicySubject | null> {
  const [u] = await sql<{ accountId: string | null; external: boolean; tenantId: string; kind: OrganisationKind }[]>`
    select u.account_id, u.external, u.tenant_id, t.kind from users u join tenants t on t.id = u.tenant_id where u.id = ${userId}
  `;
  if (!u) return null;
  if (u.accountId) {
    const account = await subjectOfAccount(sql, u.accountId);
    return account.scope === "platform" ? account : { ...account, scope: u.kind, tenantId: u.tenantId };
  }
  return { accountId: null, userId, scope: u.external ? "platform" : u.kind, tenantId: u.tenantId };
}

export async function subjectOf(sql: Sql | Tx, user: Claims): Promise<PolicySubject | null> {
  if (user.kind === "account") return subjectOfAccount(sql, user.sub);
  return subjectOfUser(sql, user.sub);
}

export async function ageRowOf(sql: Sql | Tx, s: PolicySubject): Promise<AgeRow> {
  const [r] = s.accountId
    ? await sql<
        AgeRow[]
      >`select self_group, org_group, engagement, engagement_source from account_age_status where account_id = ${s.accountId}`
    : await sql<
        AgeRow[]
      >`select self_group, org_group, engagement, engagement_source from account_age_status where user_id = ${s.userId}`;
  return r ?? { selfGroup: null, orgGroup: null, engagement: null, engagementSource: null };
}

const NO_MINORS: MinorSettings = { enabled: false, contact: null, assessment: false, platformAllowsAssessment: false };

/** What the subject's organisation switched on for minors; free learners are adults only. */
export async function minorSettingsOf(sql: Sql | Tx, s: PolicySubject): Promise<MinorSettings> {
  if (s.scope === "platform" || !s.tenantId) return NO_MINORS;
  const [t] = await sql<{ enabledAt: Date | null; contact: string | null; assessmentAt: Date | null }[]>`
    select minors_enabled_at as enabled_at, minors_contact as contact, minor_assessment_at as assessment_at from tenants where id = ${s.tenantId}
  `;
  const [p] = await sql<{ value: unknown }[]>`select value from platform_settings where key = 'minorAssessment'`;
  return {
    enabled: !!t?.enabledAt,
    contact: t?.contact ?? null,
    assessment: !!t?.assessmentAt,
    platformAllowsAssessment: p?.value !== false,
  };
}

/**
 * The AI functions the subject's organisation left on (ADR 0291). Free learners (platform scope)
 * use the platform's AI, where the organisation is not the deployer: all on.
 */
export async function aiFunctionsOf(sql: Sql | Tx, s: PolicySubject): Promise<Record<AiFunctionKey, boolean>> {
  if (s.scope === "platform" || !s.tenantId) return ALL_ON;
  const [t] = await sql<{ off: string[] }[]>`select ai_functions_off as off from tenants where id = ${s.tenantId}`;
  const off = new Set(t?.off ?? []);
  return Object.fromEntries(aiFunctionKeys.map((k) => [k, !off.has(k)])) as Record<AiFunctionKey, boolean>;
}

/** The policy for what is known: the younger group counts, and organisations' people need a status. */
export function policyOf(
  s: PolicySubject,
  row: AgeRow,
  minors: MinorSettings = NO_MINORS,
  functions: Record<AiFunctionKey, boolean> = ALL_ON,
  restricted: RestrictionPurpose[] = [],
): LearnerPolicy {
  const ageGroup = younger(row.selfGroup, row.orgGroup);
  const needs: LearnerPolicy["needs"] = [];
  if (!ageGroup) needs.push("age");
  if (s.scope !== "platform" && !row.engagement) needs.push("engagement");
  const minor = isMinor(ageGroup);
  const reason: PolicyBlock | null = !enabled
    ? null
    : needs.length
      ? "age_required"
      : minor && !minors.enabled
        ? "minor_not_enabled"
        : null;
  const assess = !minor || (minors.assessment && minors.platformAllowsAssessment);
  return {
    ageGroup,
    minor,
    needs,
    ai: { allowed: reason === null, reason },
    contact: minor ? minors.contact : null,
    allows: {
      realtime: !minor,
      placement: assess && functions.placement,
      evidence: assess && functions.evidence,
      purchases: !minor,
    },
    functions,
    contentCheck: enabled && minor,
    retention: { chatDays: minor ? MINOR_CHAT_DAYS : null },
    restricted,
    version: POLICY_VERSION,
  };
}

export async function policyForSubject(sql: Sql | Tx, s: PolicySubject | null): Promise<LearnerPolicy> {
  if (!s)
    return policyOf(
      { accountId: null, userId: null, scope: "platform", tenantId: null },
      { selfGroup: null, orgGroup: null, engagement: null, engagementSource: null },
    );
  const row = await ageRowOf(sql, s);
  const restricted = await purposesOf(sql, s);
  return policyOf(
    s,
    row,
    isMinor(younger(row.selfGroup, row.orgGroup)) ? await minorSettingsOf(sql, s) : NO_MINORS,
    await aiFunctionsOf(sql, s),
    restricted,
  );
}

export const policyFor = async (sql: Sql | Tx, user: Claims) => policyForSubject(sql, await subjectOf(sql, user));

const BLOCKS: Record<PolicyBlock, () => HttpError> = {
  age_required: () => new HttpError(403, "age_required", "tell us your age group and status first (Profile)"),
  minor_not_enabled: () =>
    new HttpError(403, "minor_not_enabled", "your organisation hasn't opened the AI to people under 18"),
  not_for_minors: () => new HttpError(403, "not_for_minors", "this AI feature isn't open to people under 18"),
  assessment_off: () =>
    new HttpError(403, "assessment_off", "placement and learning evidence are off for people under 18"),
  function_off: () => new HttpError(403, "ai_function_off", "your organisation switched this AI function off"),
  processing_restricted: () =>
    new HttpError(
      403,
      "processing_restricted",
      "you restricted the processing of your data by an AI; change it under My account → My data to use this",
      { purpose: "ai" },
    ),
};

/** Why this use of the AI is closed to the person (null: open). */
export function blockFor(p: LearnerPolicy, use: AiUse): PolicyBlock | null {
  // The person's own restriction counts for everyone, whatever the age policy (ADR 0293, 0297).
  if (p.restricted.includes("ai") && PERSONAL_USES.has(use)) return "processing_restricted";
  // The organisation's switch counts for everyone, whatever the age policy (ADR 0291).
  const fn = FUNCTION_OF_USE[use];
  if (fn && !p.functions[fn]) return "function_off";
  if (!enabled) return null;
  if (!p.ai.allowed) return p.ai.reason;
  if (!p.minor) return null;
  if (use === "general") return "not_for_minors";
  if ((use === "placement" && !p.allows.placement) || (use === "evidence" && !p.allows.evidence))
    return "assessment_off";
  return null;
}

function assert(p: LearnerPolicy, use: AiUse) {
  const block = blockFor(p, use);
  if (block) throw BLOCKS[block]();
}

/**
 * Throws 403 when the person may not buy (ADR 0278): nobody under 18 is asked to pay or can start a
 * purchase, whatever the organisation offers (Annex I No. 28 of the Unfair Commercial Practices
 * Directive; minors' contracts). Their organisation books for them.
 */
export async function requirePurchase(sql: Sql | Tx, user: Claims): Promise<void> {
  if (!(await policyFor(sql, user)).allows.purchases)
    throw new HttpError(
      403,
      "minor_purchase",
      "people under 18 can't buy here; your organisation books courses for you",
    );
}

/** The error of `requireAdultForCourses`: the web app asks for the statement when it sees it. */
export const adultConfirmationRequired = () =>
  new HttpError(
    403,
    "adult_confirmation_required",
    "confirm that you are 18 or older before you start a course (the question appears after signing in, or under My account)",
  );

/**
 * Free learners (platform accounts, also as an organisation's learner) state that they are 18 or
 * older before they enrol in, buy, order or work on a course (ADR 0304, GDPR Art. 8; the platform is
 * for adults, ADR 0216). Until now only the AI waited for it. People of an organisation keep its
 * rules (minors in training, ADR 0217): their age group is the organisation's to know. Off with
 * AGE_POLICY, like the rest of the age policy. Owner connection (accounts), so before `withTenant`.
 */
export async function requireAdultForCourses(sql: Sql | Tx, user: Claims): Promise<void> {
  if (!enabled) return;
  const s = await subjectOf(sql, user);
  if (!s || s.scope !== "platform") return;
  if ((await ageRowOf(sql, s)).selfGroup !== "18_plus") throw adultConfirmationRequired();
}

/** Throws 403 when the person may not use the AI for this (ADR 0216, 0217). */
export async function requireLearnerAi(sql: Sql | Tx, user: Claims, use: AiUse = "general"): Promise<LearnerPolicy> {
  const p = await policyFor(sql, user);
  assert(p, use);
  return p;
}

/**
 * A speech-to-speech avatar (live tutor, presenter; HeyGen LiveAvatar) as the realtime conversation
 * is (the DPIA; ADR 0217, 0297): closed to learners under 18, whose sentences can't be
 * checked before they are heard, and closed while the person restricted AI processing.
 */
export async function requireLiveAvatar(sql: Sql | Tx, user: Claims): Promise<void> {
  const p = await requireLearnerAi(sql, user, "learning");
  if (!p.allows.realtime)
    throw new HttpError(403, "agent_not_for_minors", "live conversations are not open to learners under 18");
}

/** The same, by an organisation's user or a platform account (where the gateway admits AI requests). */
export async function requireAiForUser(sql: Sql | Tx, userId: string, use: AiUse = "general"): Promise<void> {
  if (!enabled && !FUNCTION_OF_USE[use] && !PERSONAL_USES.has(use)) return;
  // A platform session admits with its account's id.
  assert(await policyForSubject(sql, (await subjectOfUser(sql, userId)) ?? (await subjectOfAccount(sql, userId))), use);
}
export async function requireAiForAccount(sql: Sql | Tx, accountId: string, use: AiUse = "general"): Promise<void> {
  if (!enabled && !FUNCTION_OF_USE[use] && !PERSONAL_USES.has(use)) return;
  assert(await policyForSubject(sql, await subjectOfAccount(sql, accountId)), use);
}
