/**
 * What the language trainer's route parts share, built once per registration: the
 * services, the route options, the person's sealed profiles and the views of sessions and evidence.
 */
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import {
  cefrLevels,
  languageSkills,
  type LanguageEvidenceView,
  type LanguageProfileView,
  type LanguageSkill,
  type MyLanguagesView,
  type PracticeSessionView,
} from "@academy/contracts";
import type { AiGateway } from "../../../ai/gateway.js";
import type { Claims } from "../../../auth/plugin.js";
import type { PersonKeyring } from "../../../crypto/person-keys.js";
import { withTenant, type Sql, type Tx } from "../../../db/client.js";
import { blockFor, type LearnerPolicy } from "../../../policy/learner.js";
import { profilingOff } from "../../../policy/person-rights.js";
import {
  F_EVIDENCE,
  F_PROFILE,
  F_SESSION,
  RISE_AFTER,
  unknownSkills,
  type EvidenceRow,
  type Row,
  type SessionPlan,
  type SessionRow,
  type Stored,
} from "./shared.js";

/** What the mentor's routes hand the language trainer. */
export interface TrainerDeps {
  sql: Sql;
  redis: Redis;
  gateway: AiGateway;
  personKeys: PersonKeyring;
}

type AsPerson = <T>(user: Claims, fn: (tx: Tx) => Promise<T>) => Promise<T>;

/** The person's language profiles, sealed under their key. */
function profileStore(personKeys: PersonKeyring) {
  async function viewOf(tx: Tx, user: Claims, r: Row): Promise<LanguageProfileView> {
    const p = await personKeys.openJson<Stored>(
      tx,
      { tenantId: user.tid, userId: user.sub, field: F_PROFILE },
      r.profile,
    );
    return {
      language: r.language,
      helpLanguage: p.helpLanguage,
      goals: p.goals,
      purpose: p.purpose,
      skills: { ...unknownSkills(), ...p.skills },
      source: p.source,
      placedAt: r.placedAt?.toISOString() ?? null,
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async function save(tx: Tx, user: Claims, language: string, p: Stored, placed = false) {
    const sealed = tx.json(await personKeys.sealJson(tx, user.sub, F_PROFILE, p));
    const [r] = await tx<Row[]>`
      insert into language_profiles (tenant_id, user_id, language, profile, placed_at)
      values (${user.tid}, ${user.sub}, ${language}, ${sealed}, ${placed ? new Date() : null})
      on conflict (user_id, language) do update set profile = excluded.profile, updated_at = now(),
        placed_at = case when ${placed} then now() else language_profiles.placed_at end
      returning id, language, profile, placed_at, updated_at
    `;
    return viewOf(tx, user, r!);
  }

  const stored = async (tx: Tx, user: Claims, language: string): Promise<Stored | null> => {
    const [r] = await tx<
      Row[]
    >`select id, language, profile, placed_at, updated_at from language_profiles where user_id = ${user.sub} and language = ${language}`;
    return r
      ? personKeys.openJson<Stored>(tx, { tenantId: user.tid, userId: user.sub, field: F_PROFILE }, r.profile)
      : null;
  };

  return { viewOf, save, stored };
}

/** Whether learning evidence is open to the person and recorded for them. */
function evidenceSwitch(sql: Sql, asPerson: AsPerson) {
  /**
   * Whether learning evidence is recorded for me (ADR 0301): my organisation switched it on with
   * its documentation (free learners: always), I didn't object to profiling or restrict evaluation
   * (Art. 21, 18 GDPR), and I switched "Record learning evidence" on myself. It is a voluntary
   * addition to the trainer, so it is off until I choose it.
   */
  async function evidenceOf(user: Claims, policy: LearnerPolicy): Promise<MyLanguagesView["evidence"]> {
    const block = blockFor(policy, "evidence");
    const rights = await profilingOff(sql, user.sub);
    const [s] = await asPerson(
      user,
      (tx) => tx<{ on: boolean }[]>`select record_evidence as on from companion_settings where user_id = ${user.sub}`,
    );
    const blocked =
      block === "function_off"
        ? "organisation"
        : block === "processing_restricted" || rights
          ? "rights"
          : block
            ? "other"
            : null;
    return { available: blocked === null, recording: s?.on ?? false, blocked };
  }
  const recordsEvidence = async (user: Claims, policy: LearnerPolicy) => {
    const e = await evidenceOf(user, policy);
    return e.available && e.recording;
  };

  return { evidenceOf, recordsEvidence };
}

/** A practice session and a piece of evidence as the person sees them, opened from their vault. */
function trainerViews(personKeys: PersonKeyring) {
  async function sessionView(tx: Tx, user: Claims, r: SessionRow): Promise<PracticeSessionView> {
    const plan = await personKeys.openJson<SessionPlan>(
      tx,
      { tenantId: user.tid, userId: user.sub, field: F_SESSION },
      r.plan,
    );
    return {
      id: r.id,
      language: r.language,
      conversationId: r.conversationId,
      mode: r.mode,
      goal: plan.goal,
      situation: plan.situation,
      correction: r.correction,
      focus: r.focus,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async function evidenceView(tx: Tx, user: Claims, r: EvidenceRow): Promise<LanguageEvidenceView> {
    const d = await personKeys.openJson<{ canDo: string; helps: string[] }>(
      tx,
      { tenantId: user.tid, userId: user.sub, field: F_EVIDENCE },
      r.detail,
    );
    return {
      id: r.id,
      skill: r.skill,
      level: r.level,
      canDo: d.canDo,
      stage: r.stage,
      helps: d.helps,
      reliability: r.reliability,
      observedAt: r.observedAt.toISOString(),
      nextReviewAt: r.nextReviewAt.toISOString(),
    };
  }

  return { sessionView, evidenceView };
}

/** Raising a skill's level from the evidence, saved through the profile store. */
function levelRiser(save: ReturnType<typeof profileStore>["save"]) {
  /** A skill's level rises to the highest level with enough reliable evidence managed alone, one later again. */
  return async function riseLevels(tx: Tx, user: Claims, language: string, p: Stored) {
    const rows = await tx<{ skill: LanguageSkill; level: (typeof cefrLevels)[number]; alone: number; again: number }[]>`
      select skill, level, count(*)::int as alone, count(*) filter (where stage = 'again')::int as again from language_evidence
      where user_id = ${user.sub} and language = ${language} and stage in ('alone', 'again') and reliability <> 'low'
      group by skill, level
    `;
    const skills = { ...p.skills };
    let rose = false;
    for (const skill of languageSkills) {
      const held = rows.filter((x) => x.skill === skill && x.alone >= RISE_AFTER && x.again >= 1).map((x) => x.level);
      const top = held.sort((a, b) => cefrLevels.indexOf(b) - cefrLevels.indexOf(a))[0];
      const now = skills[skill];
      if (top && (!now || now === "unknown" || cefrLevels.indexOf(top) > cefrLevels.indexOf(now))) {
        skills[skill] = top;
        rose = true;
      }
    }
    if (rose) await save(tx, user, language, { ...p, skills, source: "evidence" });
  };
}

/** Builds the shared context once; every route part gets the same route options and helpers. */
export function trainerContext(app: FastifyInstance, { sql, redis, gateway, personKeys }: TrainerDeps) {
  const authed = { preHandler: [app.authenticateCompanion] };
  const asPerson: AsPerson = (user, fn) => withTenant(sql, { tenantId: user.tid, userId: user.sub }, fn);
  const profiles = profileStore(personKeys);
  return {
    sql,
    redis,
    gateway,
    personKeys,
    authed,
    asPerson,
    ...profiles,
    ...evidenceSwitch(sql, asPerson),
    ...trainerViews(personKeys),
    riseLevels: levelRiser(profiles.save),
  };
}

/** What the trainer's route parts share, built once per registration. */
export type TrainerContext = ReturnType<typeof trainerContext>;
