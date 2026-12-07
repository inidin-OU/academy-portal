/**
 * "Learned today" and what comes back (ADR 0220): finishing a session with the AI's summary and evidence,
 * and the can-dos due again. Their own part because they write and read the person's learning evidence.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { EvidenceStage, LanguageEvidenceView, LanguageProgressView, LearnedView } from "@academy/contracts";
import { admitPlatformAi } from "../../../auth/premium.js";
import type { Claims } from "../../../auth/plugin.js";
import type { Tx } from "../../../db/client.js";
import { HttpError, notFound } from "../../../errors.js";
import { blockFor, policyFor } from "../../../policy/learner.js";
import { learnerAi } from "../../mentor/access.js";
import { practiceTranscript } from "../../mentor/practice-transcript.js";
import { listenerOf } from "../../voice/listener.js";
import { stripMarks } from "../../voice/sentences.js";
import { languageName } from "../names.js";
import type { TrainerContext } from "./context.js";
import {
  F_EVIDENCE,
  F_LEARNED,
  F_SESSION,
  LangParams,
  LearnedOutput,
  REVIEW_DAYS,
  SESSION_REVIEW_DAYS,
  type EvidenceRow,
  type SessionPlan,
  type SessionRow,
} from "./shared.js";

/** What a finished session's evidence is written for. */
interface EvidenceWrite {
  user: Claims;
  session: SessionRow;
  evidence: z.infer<typeof LearnedOutput>["evidence"];
  model: string;
}

/** Writes the evidence the AI saw in a session, an "alone" turned "again" when the same can-do held earlier. */
async function writeEvidence(ctx: TrainerContext, tx: Tx, w: EvidenceWrite): Promise<LanguageEvidenceView[]> {
  const { personKeys, evidenceView } = ctx;
  const { user, session: r } = w;
  // Earlier evidence of the same can-do, for "alone again later".
  const before = await tx<
    EvidenceRow[]
  >`select * from language_evidence where user_id = ${user.sub} and language = ${r.language}`;
  const earlier = await Promise.all(
    before.map(async (e) => ({
      ...e,
      canDo: (
        await personKeys.openJson<{ canDo: string }>(
          tx,
          { tenantId: user.tid, userId: user.sub, field: F_EVIDENCE },
          e.detail,
        )
      ).canDo.toLowerCase(),
    })),
  );
  const written: LanguageEvidenceView[] = [];
  for (const e of w.evidence) {
    const heldBefore = earlier.some(
      (x) =>
        x.skill === e.skill &&
        x.canDo === e.canDo.toLowerCase() &&
        (x.stage === "alone" || x.stage === "again") &&
        Date.now() - x.observedAt.getTime() > 20 * 3600_000,
    );
    const stage: EvidenceStage = e.stage === "alone" && heldBefore ? "again" : e.stage;
    const [row] = await tx<EvidenceRow[]>`
      insert into language_evidence (tenant_id, user_id, language, session_id, skill, level, stage, reliability, detail, model, next_review_at)
      values (${user.tid}, ${user.sub}, ${r.language}, ${r.id}, ${e.skill}, ${e.level}, ${stage}, ${e.reliability},
        ${tx.json(await personKeys.sealJson(tx, user.sub, F_EVIDENCE, { canDo: e.canDo, helps: e.helps }))}, ${w.model},
        now() + make_interval(days => ${REVIEW_DAYS[stage]}))
      returning *
    `;
    written.push(await evidenceView(tx, user, row!));
  }
  return written;
}

/** Registers finishing a session: the AI's summary and the evidence it records. */
export function registerLearned(app: FastifyInstance, ctx: TrainerContext) {
  const { sql, redis, gateway, personKeys, authed, asPerson, stored, recordsEvidence, riseLevels } = ctx;

  /**
   * "Learned today" (ADR 0220): finishes a session with a short summary and its new words, in the
   * help language, and, where evidence is open to the person, what they showed per skill and can-do:
   * met, with help, alone, or alone again later. A skill's level rises only after several reliable
   * pieces managed alone, one of them later again. Never a grade, never shown to anyone else.
   */
  app.post("/v1/companion/sessions/:id/learned", authed, async (req): Promise<LearnedView> => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const user = req.user;
    const policy = await policyFor(sql, user);
    const withEvidence = await recordsEvidence(user, policy);
    const { r, p } = await asPerson(user, async (tx) => {
      const [r] = await tx<SessionRow[]>`select * from language_sessions where id = ${id} and user_id = ${user.sub}`;
      if (!r) throw notFound("session");
      return { r, p: await stored(tx, user, r.language) };
    });
    const said = await practiceTranscript(ctx, user, req.companionAt ?? user, r.conversationId, {
      language: r.language,
      placement: false,
    });
    if (!said.some((m) => m.role === "user"))
      throw new HttpError(409, "nothing_said", "nothing was said in this session yet");
    const help = p?.helpLanguage ?? (await listenerOf(sql, user, req.headers["accept-language"])).language;
    const ai = await learnerAi(sql, user);
    const provider = ai.platform
      ? await gateway.platformProvider("chat.practice")
      : await gateway.providerFor(user.tid, "chat.practice");
    await gateway.admit(user.tid, user.sub, withEvidence ? "evidence" : "learning");
    if (ai.platform && user.acc) await admitPlatformAi(sql, redis, user.acc);
    const started = Date.now();
    const result = await provider.generateJson({
      feature: "language_learned",
      system: [
        `You read a ${languageName(r.language)} practice session of a learner with an AI partner; the learner's turns may come from speech recognition.`,
        `summary: two or three sentences in ${languageName(help)} on what they practised and did well. words: the useful new words and phrases of the session, with their meaning in ${languageName(help)}.`,
        withEvidence
          ? 'evidence: up to six things the learner showed, each a skill, the CEFR level of the task (pre_a1 to C2), a short can-do in the help language ("order a coffee and pay"), and the stage: met (came across it), helped (managed with a hint, a choice or the start of a sentence; name the help in helps), alone (managed without help). reliability: low when speech recognition makes it unclear what they said. Only what the conversation shows.'
          : "evidence: always empty.",
        "Judge the language only, never the person's voice, mood or confidence. This is for the learner alone, never a grade.",
      ].join("\n"),
      prompt: said
        .slice(-40)
        .map((m) => `${m.role === "user" ? "Learner" : "Partner"}: ${stripMarks(m.text)}`)
        .join("\n"),
      sources: [],
      schema: LearnedOutput,
    });
    await gateway.record({
      tenantId: user.tid,
      userId: user.sub,
      feature: "language_learned",
      provider: ai.platform ? `platform:${provider.name}` : provider.name,
      model: result.model,
      usage: result.usage,
      latencyMs: Date.now() - started,
      stopReason: result.stopReason,
      servedBy: result.servedBy,
    });
    const { summary, words } = result.value;
    return asPerson(user, async (tx) => {
      await tx`update language_sessions set status = 'done', updated_at = now(), learned = ${tx.json(await personKeys.sealJson(tx, user.sub, F_LEARNED, { summary, words }))} where id = ${r.id}`;
      if (!withEvidence) return { summary, words, evidence: null };
      const written = await writeEvidence(ctx, tx, {
        user,
        session: r,
        evidence: result.value.evidence,
        model: result.model,
      });
      if (p && written.length) await riseLevels(tx, user, r.language, p);
      return { summary, words, evidence: written };
    });
  });
}

/** Registers the progress route: what to come back to in a language, and the latest evidence. */
export function registerProgress(app: FastifyInstance, ctx: TrainerContext) {
  const { sql, personKeys, authed, asPerson, evidenceView } = ctx;

  /** What to come back to in a language, and the latest evidence where it is open to me. */
  app.get("/v1/companion/languages/:language/progress", authed, async (req): Promise<LanguageProgressView> => {
    const { language } = LangParams.parse(req.params);
    const user = req.user;
    const withEvidence = blockFor(await policyFor(sql, user), "evidence") === null;
    return asPerson(user, async (tx) => {
      if (!withEvidence) {
        // Without evidence: the goals of finished sessions come back after a few days, not by a judgement.
        const done = await tx<SessionRow[]>`
          select * from language_sessions where user_id = ${user.sub} and language = ${language} and status = 'done'
            and updated_at < now() - make_interval(days => ${SESSION_REVIEW_DAYS}) order by updated_at desc limit 20
        `;
        const seen = new Set<string>();
        const due: LanguageProgressView["due"] = [];
        for (const x of done) {
          const goal = (
            await personKeys.openJson<SessionPlan>(
              tx,
              { tenantId: user.tid, userId: user.sub, field: F_SESSION },
              x.plan,
            )
          ).goal;
          if (goal && !seen.has(goal.toLowerCase())) {
            seen.add(goal.toLowerCase());
            due.push({ canDo: goal, skill: null, since: x.updatedAt.toISOString() });
          }
        }
        return { due: due.slice(0, 5), evidence: null };
      }
      const rows = await tx<
        EvidenceRow[]
      >`select * from language_evidence where user_id = ${user.sub} and language = ${language} order by observed_at desc limit 200`;
      const views = await Promise.all(rows.map((r) => evidenceView(tx, user, r)));
      // Each can-do once, by its latest evidence; due when that one's time has come.
      const latest = new Map<string, LanguageEvidenceView>();
      for (const v of views)
        if (!latest.has(`${v.skill}:${v.canDo.toLowerCase()}`)) latest.set(`${v.skill}:${v.canDo.toLowerCase()}`, v);
      const due = [...latest.values()]
        .filter((v) => new Date(v.nextReviewAt).getTime() <= Date.now())
        .sort((a, b) => a.nextReviewAt.localeCompare(b.nextReviewAt))
        .slice(0, 5)
        .map((v) => ({ canDo: v.canDo, skill: v.skill, since: v.nextReviewAt }));
      return { due, evidence: views.slice(0, 20) };
    });
  });
}
