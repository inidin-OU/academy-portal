/** AI access: what the portal offers a person, and the AI switches an organisation's administrators set. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { lmsGuestFunctions } from "../../auth/lms-guests.js";
import { z } from "zod";
import {
  aiFunctionKeys,
  aiSystemCards,
  SaveOrgAiFunctionsRequest,
  type AiFunctionKey,
  type AiFunctionRecipient,
  type AiFunctionRecipientsView,
  type AiPurpose,
  type AiVendor,
  type InformService,
  type CompanionOrgMissing,
  type MyFeatures,
  type OrgAiFunctionsView,
} from "@academy/contracts";
import { can, requirePermission, type Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql } from "../../db/client.js";
import { forbidden, HttpError, parseBody } from "../../errors.js";
import { policyFor } from "../../policy/learner.js";
import { restrictedError } from "../../policy/person-rights.js";
import type { AiRouter, LlmResolver, PlatformLlm } from "../../ai/resolver.js";
import { freeLearnersHere } from "../../companion/home.js";

/** Trainers, mentors and admins may always use AI in their organisation; it is part of their work. */
const staff = (user: Claims) => can(user, "teach") || can(user, "mentor") || can(user, "manageOrg");

/**
 * Whether someone may use AI in the organisation (the companion and practice questions). Students
 * and mentees bring no AI of their own into the portal; they use what their organisation turns on
 * for them (and their own agents from outside, through MCP). The organisation's switch is its veto
 * for the companion too.
 */
export async function aiAllowed(sql: Sql, user: Claims): Promise<boolean> {
  return (await learnerAi(sql, user)).allowed;
}

/**
 * Who serves someone's AI (ADR 0109, whose account, whose AI): staff and members through their
 * organisation (its switch, its models); external learners, the platform's own learners taking a
 * course here, over the platform's models (ADR 0095).
 */
export async function learnerAi(sql: Sql, user: Claims): Promise<{ allowed: boolean; platform: boolean }> {
  // A platform account's own session (no organisation): a free learner, on the platform's AI (ADR 0340).
  if (user.kind === "account") {
    const [a] = await sql<{ own: boolean }[]>`select tenant_id is null as own from accounts where id = ${user.sub}`;
    return { allowed: !!a?.own && (await freeLearnersHere(sql)), platform: true };
  }
  if (staff(user)) return { allowed: true, platform: false };
  const [u] = await sql<
    { external: boolean }[]
  >`select external from users where id = ${user.sub} and tenant_id = ${user.tid}`;
  // The platform's own learners get the AI features free, on the platform's AI (ADR 0095).
  if (u?.external) return { allowed: true, platform: true };
  const [t] = await sql<{ on: boolean }[]>`select ai_for_learners as on from tenants where id = ${user.tid}`;
  return { allowed: t?.on ?? false, platform: false };
}

/** Whether the platform switched knowledge sources on for the organisation. */
export async function knowledgeEnabled(sql: Sql, tenantId: string): Promise<boolean> {
  const [t] = await sql<{ on: boolean }[]>`select knowledge_sources as on from tenants where id = ${tenantId}`;
  return t?.on ?? false;
}

/** Whether the person may ask the companion about the organisation's knowledge (ADR 0020): staff always, learners when offered. */
export async function askKnowledgeAllowed(sql: Sql, user: Claims): Promise<boolean> {
  const [t] = await sql<
    { on: boolean; learners: boolean }[]
  >`select knowledge_sources as on, knowledge_for_learners as learners from tenants where id = ${user.tid}`;
  return (t?.on ?? false) && (staff(user) || (t?.learners ?? false));
}

const notOffered = () =>
  new HttpError(403, "ai_not_enabled", "your organisation hasn't turned on the AI learning companion");
/** Whether the person restricted the AI on their data (ADR 0293, 0297), where the learner policy applies. */
const aiRestricted = async (sql: Sql, user: Claims) => (await policyFor(sql, user)).restricted.includes("ai");

/**
 * preHandler for the AI learning companion's conversations (after authenticate): offered to the
 * person, and an AI to answer. Whose account, whose AI (ADR 0109): the platform's own learners use
 * the platform's, an organisation's own accounts the organisation's.
 */
export const requireCompanion = (sql: Sql, llm: LlmResolver, platform: PlatformLlm) => async (req: FastifyRequest) => {
  const ai = await learnerAi(sql, req.user);
  if (!ai.allowed) throw notOffered();
  // The companion reads what it keeps about the person: not while they restrict the AI (ADR 0293, 0297).
  if (await aiRestricted(sql, req.user)) throw restrictedError("ai");
  if (ai.platform) {
    if (!(await platform.get("chat.companion")))
      throw new HttpError(409, "platform_ai_off", "the AI learning companion is switched off for the platform");
  } else if (!(await llm.forTenant(req.user.tid, "chat.companion"))) {
    throw new HttpError(409, "ai_not_connected", "connect a language model under Admin → Integrations");
  }
};

/** preHandler for practice questions (after authenticate): offered to the person, and the organisation's own language model connected. */
export const requirePractice = (sql: Sql, llm: LlmResolver, platform?: PlatformLlm) => async (req: FastifyRequest) => {
  const ai = await learnerAi(sql, req.user);
  if (!ai.allowed) throw notOffered();
  if (await aiRestricted(sql, req.user)) throw restrictedError("ai");
  // The platform's own learners practise on the platform's model; everyone else on the organisation's.
  if (ai.platform) {
    if (!platform || !(await platform.get("chat.practice")))
      throw new HttpError(409, "platform_ai_off", "the platform's AI is switched off");
    return;
  }
  if (!(await llm.forTenant(req.user.tid, "chat.practice")))
    throw new HttpError(409, "ai_not_connected", "connect a language model under Admin → Integrations");
};

const AiForLearnersRequest = z.object({ enabled: z.boolean() });
const VoiceMinutesRequest = z.object({ perPerson: z.number().int().min(0).max(600).nullable() });

/** What a person from a foreign LMS gets: nothing until the course's export opens it. */
async function lmsGuestFeatures(sql: Sql, llm: LlmResolver, user: Claims): Promise<MyFeatures> {
  const open = user.lms?.course
    ? await lmsGuestFunctions(sql, user.tid, user.lms.course)
    : { tutor: false, readAloud: false };
  const ai =
    open.tutor && (await learnerAi(sql, user)).allowed && (await llm.forTenant(user.tid, "chat.companion")) !== null;
  return {
    processingRestricted: false,
    aiCompanion: ai,
    companionNotSetUp: false,
    companionOrgMissing: null,
    platformAi: false,
    practice: false,
    languageModel: false,
    knowledgeSources: false,
    companyKnowledge: false,
    askKnowledge: false,
    companionVoice: false,
    companionOrganisationAi: ai,
    placement: false,
    languageFeedback: false,
  };
}

/** A platform account's own session (ADR 0340): the companion on the platform's AI, nothing of an organisation. */
async function accountFeatures(
  sql: Sql,
  router: AiRouter,
  user: Claims,
  allowed: boolean,
  platformAi: boolean,
): Promise<MyFeatures> {
  const { functions, restricted } = await policyFor(sql, user);
  const aiOff = restricted.includes("ai");
  const open = allowed && !aiOff && platformAi;
  return {
    processingRestricted: aiOff,
    aiCompanion: open,
    // Theirs but for the platform's AI: the portal says so instead of hiding it (the ticket goes to the platform).
    companionNotSetUp: allowed && !aiOff && !platformAi,
    companionOrgMissing: null,
    platformAi,
    // Practice questions are a course's, in the organisation that runs it.
    practice: false,
    languageModel: false,
    knowledgeSources: false,
    companyKnowledge: false,
    askKnowledge: false,
    companionVoice: open && (await router.speaker(null, "speech.companion")) !== null,
    companionOrganisationAi: false,
    placement: functions.placement,
    languageFeedback: functions.language_feedback,
  };
}

/** What the organisation hasn't set up for an organisation's own person's companion (MyFeatures.companionOrgMissing). */
function orgMissing(
  ai: { allowed: boolean; platform: boolean },
  aiOff: boolean,
  languageModel: boolean,
): CompanionOrgMissing | null {
  if (ai.platform || aiOff) return null;
  if (!ai.allowed) return "notOffered";
  return languageModel ? null : "model";
}

/** The services the AI access routes use. */
interface AiAccessDeps {
  sql: Sql;
  llm: LlmResolver;
  platform: PlatformLlm;
  router: AiRouter;
}

/** What the AI access route groups share, built once per registration. */
function aiAccessContext(app: FastifyInstance, { sql, llm, platform, router }: AiAccessDeps) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  /**
   * The AI functions that assess people, each switched on or off for the whole organisation (ADR
   * 0291, AI Act Art. 26: the deployer can stop a function). Its own administrators only, in a
   * session of their own: an access token can't change it. Learning evidence is off until an
   * administrator confirms, with a note, that purpose, legal basis and risk classification are
   * documented (ADR 0301); the confirmation is kept with the switch and in the audit log.
   */
  async function functionsView(tenantId: string): Promise<OrgAiFunctionsView> {
    const [t] = await withTenant(
      sql,
      { tenantId },
      (tx) => tx<
        { off: string[]; documentedAt: Date | null; documentedNote: string | null; documentedBy: string | null }[]
      >`
      select t.ai_functions_off as off, t.evidence_documented_at as documented_at, t.evidence_documented_note as documented_note,
        case when u.erased_at is null then u.name end as documented_by
      from tenants t left join users u on u.id = t.evidence_documented_by where t.id = ${tenantId}`,
    );
    const off = new Set(t?.off ?? []);
    return {
      functions: Object.fromEntries(aiFunctionKeys.map((k) => [k, !off.has(k)])) as Record<AiFunctionKey, boolean>,
      evidenceDocumentation:
        t?.documentedAt && t.documentedNote
          ? { at: t.documentedAt.toISOString(), byName: t.documentedBy ?? null, note: t.documentedNote }
          : null,
    };
  }
  return { sql, llm, platform, router, admins, functionsView };
}

type AiAccessContext = ReturnType<typeof aiAccessContext>;

/** What the portal offers this person. */
function registerFeatureRoutes(app: FastifyInstance, shared: AiAccessContext): void {
  const { sql, llm, platform, router } = shared;
  /** What the portal offers this person, so the web app shows only that. */
  app.get("/v1/me/features", { preHandler: [app.authenticateAccount] }, async (req): Promise<MyFeatures> => {
    // A person from a foreign LMS gets none of these until the course's export opens them.
    if (req.user.lms) return lmsGuestFeatures(sql, llm, req.user);
    // Whose account, whose AI (ADR 0109): the platform's for its own learners, the organisation's for its own accounts.
    const ai = await learnerAi(sql, req.user),
      allowed = ai.allowed;
    const platformAi = (await platform.get()) !== null;
    // A platform account's own session (ADR 0340): the companion on the platform's AI, nothing of an organisation.
    if (req.user.kind === "account") return accountFeatures(sql, router, req.user, allowed, platformAi);
    const languageModel = (await llm.forTenant(req.user.tid)) !== null;
    const answers = ai.platform ? platformAi : languageModel;
    // The organisation's switches per AI function (ADR 0291), as the server applies them to this person.
    const { functions, restricted } = await policyFor(sql, req.user);
    // While the person restricts the AI on their data, it is off (ADR 0293, 0297).
    const aiOff = restricted.includes("ai");
    const open = allowed && !aiOff;
    return {
      processingRestricted: aiOff,
      aiCompanion: answers && open,
      // The platform's own learners here (ADR 0095) wait for the platform's AI, not their organisation's.
      companionNotSetUp: open && ai.platform && !platformAi,
      // The organisation's own people wait for their organisation, not the platform: said, with the way to its administrators.
      companionOrgMissing: orgMissing(ai, aiOff, languageModel),
      platformAi,
      practice: answers && open,
      languageModel,
      // Administration, so not while it is paused for want of a second step.
      knowledgeSources:
        can(req.user, "manageOrg") && !(await app.adminPaused(req.user)) && (await knowledgeEnabled(sql, req.user.tid)),
      companyKnowledge: can(req.user, "teach") && (await knowledgeEnabled(sql, req.user.tid)),
      askKnowledge: answers && open && (await askKnowledgeAllowed(sql, req.user)),
      companionVoice:
        answers && open && (await router.speaker(ai.platform ? null : req.user.tid, "speech.companion")) !== null,
      companionOrganisationAi: answers && open && !ai.platform,
      placement: functions.placement,
      languageFeedback: functions.language_feedback,
    };
  });
}

/** Voice minutes per person (ADR 0202) and the organisation's AI functions. */
function registerVoiceAndFunctionRoutes(app: FastifyInstance, shared: AiAccessContext): void {
  const { sql, admins, functionsView } = shared;
  /** Minutes a day each person may speak with the AI in the conversation mode (ADR 0202); null: no limit. */
  app.get("/v1/admin/voice-minutes", admins, async (req) => {
    const [t] = await sql<
      { perPerson: number | null }[]
    >`select voice_minutes_per_person as per_person from tenants where id = ${req.user.tid}`;
    return { perPerson: t?.perPerson ?? null };
  });

  app.put("/v1/admin/voice-minutes", admins, async (req) => {
    const { perPerson } = parseBody(VoiceMinutesRequest, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    await sql`update tenants set voice_minutes_per_person = ${perPerson} where id = ${tenantId}`;
    await withTenant(sql, { tenantId }, (tx) =>
      audit(tx, { tenantId, actorId, action: "voice_minutes.set", details: { perPerson } }),
    );
    return { perPerson };
  });

  app.get("/v1/admin/ai-functions", admins, async (req): Promise<OrgAiFunctionsView> => functionsView(req.user.tid));
}

/** Who receives each AI function's data (ADR 0318), and switching the functions. */
function registerFunctionSettingRoutes(app: FastifyInstance, shared: AiAccessContext): void {
  const { sql, router, admins, functionsView } = shared;
  /**
   * Who receives each AI function's data in the organisation (ADR 0318), for the text that informs
   * employees: the vendors of its providers for the function's tasks (as its accounts use them),
   * and the services it connected (integrations, the Teams and Slack apps with the bot).
   */
  app.get("/v1/admin/ai-functions/recipients", admins, async (req): Promise<AiFunctionRecipientsView> => {
    const tenantId = req.user.tid;
    const connected = await withTenant(sql, { tenantId }, async (tx) => {
      const rows = await tx<{ provider: string }[]>`
        select provider from integration_settings
        union all select 'msteams' from teams_apps where bot
        union all select 'slack' from slack_installations`;
      return new Set(rows.map((r) => r.provider));
    });
    const vendorsOf = new Map<AiPurpose, AiVendor[]>();
    for (const purpose of new Set(aiSystemCards.flatMap((c) => c.purposes as readonly AiPurpose[])))
      vendorsOf.set(
        purpose,
        (await router.links(tenantId, purpose)).map((l) => l.vendor),
      );
    const recipients = Object.fromEntries(
      aiSystemCards.map((c) => [
        c.key,
        {
          ai: [...new Set((c.purposes as readonly AiPurpose[]).flatMap((p) => vendorsOf.get(p) ?? []))].sort(),
          services: (c.services as readonly InformService[]).filter((s) => connected.has(s)),
        } satisfies AiFunctionRecipient,
      ]),
    ) as AiFunctionRecipientsView["recipients"];
    return { recipients };
  });

  app.put("/v1/admin/ai-functions", admins, async (req): Promise<OrgAiFunctionsView> => {
    if (req.user.via) throw forbidden();
    const { functions, evidenceDocumented } = parseBody(SaveOrgAiFunctionsRequest, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    const before = (await functionsView(tenantId)).functions;
    const next = { ...before, ...functions };
    const changed = aiFunctionKeys.filter((k) => next[k] !== before[k]);
    const evidenceOn = changed.includes("evidence") && next.evidence;
    // Switching learning evidence on is the deployer's documented decision (ADR 0301).
    if (evidenceOn && !evidenceDocumented)
      throw new HttpError(
        422,
        "evidence_documentation_required",
        "confirm that purpose, legal basis and risk classification of learning evidence are documented, and say where",
      );
    if (changed.length) {
      const off = aiFunctionKeys.filter((k) => !next[k]);
      const note = evidenceOn ? evidenceDocumented!.note : null;
      await sql`update tenants set ai_functions_off = ${off}::text[],
        evidence_documented_at = case when ${evidenceOn} then now() else evidence_documented_at end,
        evidence_documented_by = case when ${evidenceOn} then ${actorId}::uuid else evidence_documented_by end,
        evidence_documented_note = case when ${evidenceOn} then ${note} else evidence_documented_note end
        where id = ${tenantId}`;
      await withTenant(sql, { tenantId }, async (tx) => {
        await audit(tx, {
          tenantId,
          actorId,
          action: "ai_functions.changed",
          target: `tenant:${tenantId}`,
          details: {
            ...Object.fromEntries(changed.map((k) => [k, next[k]])),
            ...(note ? { evidenceDocumented: note } : {}),
          },
        });
      });
    }
    return functionsView(tenantId);
  });
}

/** Whether learners may use the AI and ask about the organisation's knowledge. */
function registerLearnerAccessRoutes(app: FastifyInstance, shared: AiAccessContext): void {
  const { sql, admins } = shared;
  app.get("/v1/admin/ai-for-learners", admins, async (req) => {
    const [t] = await sql<{ on: boolean }[]>`select ai_for_learners as on from tenants where id = ${req.user.tid}`;
    return { enabled: t?.on ?? false };
  });

  /** Whether learners may ask the companion about the organisation's knowledge (staff always may). */
  app.get("/v1/admin/knowledge-for-learners", admins, async (req) => {
    const [t] = await sql<
      { on: boolean }[]
    >`select knowledge_for_learners as on from tenants where id = ${req.user.tid}`;
    return { enabled: t?.on ?? false };
  });

  app.put("/v1/admin/knowledge-for-learners", admins, async (req) => {
    const { enabled } = parseBody(AiForLearnersRequest, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    if (enabled && !(await knowledgeEnabled(sql, tenantId)))
      throw new HttpError(409, "knowledge_disabled", "knowledge sources aren't switched on for your organisation");
    await sql`update tenants set knowledge_for_learners = ${enabled} where id = ${tenantId}`;
    await withTenant(sql, { tenantId }, (tx) =>
      audit(tx, {
        tenantId,
        actorId,
        action: enabled ? "knowledge_for_learners.enabled" : "knowledge_for_learners.disabled",
      }),
    );
    return { enabled };
  });

  app.put("/v1/admin/ai-for-learners", admins, async (req) => {
    const { enabled } = parseBody(AiForLearnersRequest, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    await sql`update tenants set ai_for_learners = ${enabled} where id = ${tenantId}`;
    await withTenant(sql, { tenantId }, (tx) =>
      audit(tx, { tenantId, actorId, action: enabled ? "ai_for_learners.enabled" : "ai_for_learners.disabled" }),
    );
    return { enabled };
  });
}

/** Registers what the portal offers a person, and the organisation's AI switches for its administrators. */
export async function aiAccessRoutes(app: FastifyInstance, deps: AiAccessDeps) {
  const shared = aiAccessContext(app, deps);
  registerFeatureRoutes(app, shared);
  registerVoiceAndFunctionRoutes(app, shared);
  registerFunctionSettingRoutes(app, shared);
  registerLearnerAccessRoutes(app, shared);
}
