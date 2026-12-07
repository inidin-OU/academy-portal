/** The language trainer (ADR 0218–0220): practice level and partner, its routes, and the person's export. */
import type { FastifyInstance } from "fastify";
import type { z } from "zod";
import { cefrLevels, SendMentorMessageRequest, type LanguageSkill, SkillLevel } from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import type { PersonKeyring } from "../../crypto/person-keys.js";
import type { Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { trainerContext, type TrainerDeps } from "./trainer/context.js";
import { registerLearned, registerProgress } from "./trainer/learned.js";
import { registerPlacement } from "./trainer/placement.js";
import { registerLanguageProfiles } from "./trainer/profiles.js";
import { registerSessions } from "./trainer/sessions.js";
import {
  F_EVIDENCE,
  F_PROFILE,
  F_SESSION,
  type EvidenceRow,
  type Row,
  type SessionPlan,
  type SessionRow,
  type Stored,
} from "./trainer/shared.js";

/** The level to practise at: the speaking level, else the lowest known one. */
export function practiceLevel(
  skills: Partial<Record<LanguageSkill, z.infer<typeof SkillLevel>>>,
): (typeof cefrLevels)[number] | undefined {
  if (skills.speaking && skills.speaking !== "unknown") return skills.speaking;
  const known = Object.values(skills).filter((l): l is (typeof cefrLevels)[number] => !!l && l !== "unknown");
  return known.sort((a, b) => cefrLevels.indexOf(a) - cefrLevels.indexOf(b))[0];
}

/**
 * The partner a practice session asks for (ADR 0219), built on the server: the language, the
 * level from the profile, the mode, the goal, when to correct and what to watch, a situation's card.
 */
export async function sessionPartner(
  tx: Tx,
  keys: PersonKeyring,
  user: Claims,
  sessionId: string,
  conversationId: string,
): Promise<NonNullable<z.output<typeof SendMentorMessageRequest>["partner"]>> {
  const [r] = await tx<
    SessionRow[]
  >`select * from language_sessions where id = ${sessionId} and user_id = ${user.sub} and conversation_id = ${conversationId}`;
  if (!r) throw notFound("session");
  if (r.status === "done") throw new HttpError(409, "session_done", "this practice session is finished");
  const plan = await keys.openJson<SessionPlan>(tx, { tenantId: user.tid, userId: user.sub, field: F_SESSION }, r.plan);
  const [profile] = await tx<
    Row[]
  >`select id, language, profile, placed_at, updated_at from language_profiles where user_id = ${user.sub} and language = ${r.language}`;
  const skills = profile
    ? (await keys.openJson<Stored>(tx, { tenantId: user.tid, userId: user.sub, field: F_PROFILE }, profile.profile))
        .skills
    : {};
  const level = practiceLevel(skills);
  await tx`update language_sessions set updated_at = now(), status = 'active' where id = ${r.id}`;
  return {
    language: r.language,
    strictness: "normal" as const,
    correction: r.correction,
    focus: r.focus,
    mode: r.mode,
    ...(level ? { level } : {}),
    ...(plan.goal ? { goal: plan.goal } : {}),
    ...(plan.situation ? { roleplay: { ...plan.situation, phrases: [] } } : {}),
  };
}

/**
 * A confirmed language wish from the planning (ADR 0218) starts the language's profile, when the
 * person has none for it yet; the wish's goal and purpose come along, the skills are unknown.
 */
export async function ensureLanguageProfile(
  tx: Tx,
  keys: PersonKeyring,
  p: { tenantId: string; userId: string },
  init: { language: string; helpLanguage: string; goals: string[]; purpose: string | null },
): Promise<void> {
  const [had] = await tx`select id from language_profiles where user_id = ${p.userId} and language = ${init.language}`;
  if (had) return;
  const profile: Stored = {
    helpLanguage: init.helpLanguage,
    goals: init.goals,
    purpose: init.purpose,
    skills: {},
    source: "none",
  };
  await tx`
    insert into language_profiles (tenant_id, user_id, language, profile)
    values (${p.tenantId}, ${p.userId}, ${init.language}, ${tx.json(await keys.sealJson(tx, p.userId, F_PROFILE, profile))})
    on conflict (user_id, language) do nothing
  `;
}

/**
 * A person's languages (ADR 0218): their own, in their vault; the language trainer's starting point.
 * The routes live in parts under trainer/: profiles, placement, sessions, then what was learned, with one shared context.
 */
export async function languageTrainerRoutes(app: FastifyInstance, deps: TrainerDeps) {
  const ctx = trainerContext(app, deps);
  registerLanguageProfiles(app, ctx);
  registerPlacement(app, ctx);
  registerSessions(app, ctx);
  registerLearned(app, ctx);
  registerProgress(app, ctx);
}

/** For the person's own export (ADR 0220): their languages, sessions and evidence, opened. */
export async function languagesExport(tx: Tx, keys: PersonKeyring, p: { tenantId: string; userId: string }) {
  const profiles = await tx<
    Row[]
  >`select id, language, profile, placed_at, updated_at from language_profiles where user_id = ${p.userId}`;
  const sessions = await tx<
    SessionRow[]
  >`select * from language_sessions where user_id = ${p.userId} order by created_at`;
  const evidence = await tx<
    EvidenceRow[]
  >`select * from language_evidence where user_id = ${p.userId} order by observed_at`;
  return {
    profiles: await Promise.all(
      profiles.map(async (r) => ({
        language: r.language,
        ...(await keys.openJson<Stored>(tx, { tenantId: p.tenantId, userId: p.userId, field: F_PROFILE }, r.profile)),
        placedAt: r.placedAt,
      })),
    ),
    sessions: await Promise.all(
      sessions.map(async (r) => ({
        language: r.language,
        mode: r.mode,
        status: r.status,
        createdAt: r.createdAt,
        ...(await keys.openJson<SessionPlan>(tx, { tenantId: p.tenantId, userId: p.userId, field: F_SESSION }, r.plan)),
      })),
    ),
    evidence: await Promise.all(
      evidence.map(async (r) => ({
        skill: r.skill,
        level: r.level,
        stage: r.stage,
        reliability: r.reliability,
        observedAt: r.observedAt,
        ...(await keys.openJson<{ canDo: string; helps: string[] }>(
          tx,
          { tenantId: p.tenantId, userId: p.userId, field: F_EVIDENCE },
          r.detail,
        )),
      })),
    ),
  };
}

/** "Forget everything" includes the language trainer's data. */
export async function forgetLanguages(tx: Tx, userId: string): Promise<void> {
  await tx`delete from language_evidence where user_id = ${userId}`;
  await tx`delete from language_sessions where user_id = ${userId}`;
  await tx`delete from language_profiles where user_id = ${userId}`;
}
