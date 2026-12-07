/** The person's languages (ADR 0218): listing, adding, changing and removing them, and their evidence switch. */
import type { FastifyInstance } from "fastify";
import {
  AddLanguageRequest,
  type MyLanguagesView,
  SetEvidenceRecordingRequest,
  UpdateLanguageRequest,
} from "@academy/contracts";
import { forbidden, notFound, parseBody } from "../../../errors.js";
import { blockFor, policyFor } from "../../../policy/learner.js";
import { listenerOf } from "../../voice/listener.js";
import type { TrainerContext } from "./context.js";
import { LangParams, withGuess, type Row } from "./shared.js";

export function registerLanguageProfiles(app: FastifyInstance, ctx: TrainerContext) {
  const { sql, authed, asPerson, viewOf, save, stored, evidenceOf } = ctx;

  app.get("/v1/companion/languages", authed, async (req): Promise<MyLanguagesView> => {
    const user = req.user;
    const policy = await policyFor(sql, user);
    const languages = await asPerson(user, async (tx) => {
      const rows = await tx<
        Row[]
      >`select id, language, profile, placed_at, updated_at from language_profiles where user_id = ${user.sub} order by created_at`;
      return Promise.all(rows.map((r) => viewOf(tx, user, r)));
    });
    return { languages, placement: blockFor(policy, "placement") === null, evidence: await evidenceOf(user, policy) };
  });

  /**
   * My own switch "Record learning evidence" (ADR 0301). Only I switch it on, in a session of my
   * own (an access token can switch it off, never on); it records nothing while my organisation
   * keeps it off or while I object to profiling.
   */
  app.put("/v1/companion/language-evidence", authed, async (req): Promise<MyLanguagesView["evidence"]> => {
    const { recording } = parseBody(SetEvidenceRecordingRequest, req.body);
    const user = req.user;
    if (recording && ((user.via && !user.app) || user.kind === "account")) throw forbidden();
    await asPerson(
      user,
      (tx) => tx`
      insert into companion_settings (tenant_id, user_id, record_evidence) values (${user.tid}, ${user.sub}, ${recording})
      on conflict (user_id) do update set record_evidence = excluded.record_evidence, updated_at = now()`,
    );
    return evidenceOf(user, await policyFor(sql, user));
  });

  /** Adds a language (or returns it when it is there): its help language is the portal's unless named. */
  app.post("/v1/companion/languages", authed, async (req, reply) => {
    const body = parseBody(AddLanguageRequest, req.body);
    const user = req.user;
    const own = (await listenerOf(sql, user, req.headers["accept-language"])).language;
    const view = await asPerson(user, async (tx) => {
      const before = await stored(tx, user, body.language);
      if (before) return save(tx, user, body.language, before);
      const skills = body.level ? withGuess({}, body.level) : {};
      return save(tx, user, body.language, {
        helpLanguage: body.helpLanguage ?? own,
        goals: body.goals,
        purpose: body.purpose,
        skills,
        source: body.level ? "self" : "none",
      });
    });
    return reply.status(201).send({ language: view });
  });

  app.patch("/v1/companion/languages/:language", authed, async (req) => {
    const { language } = LangParams.parse(req.params);
    const body = parseBody(UpdateLanguageRequest, req.body);
    const user = req.user;
    return {
      language: await asPerson(user, async (tx) => {
        const p = await stored(tx, user, language);
        if (!p) throw notFound("language");
        return save(tx, user, language, {
          ...p,
          ...(body.helpLanguage ? { helpLanguage: body.helpLanguage } : {}),
          ...(body.goals ? { goals: body.goals } : {}),
          ...(body.purpose !== undefined ? { purpose: body.purpose } : {}),
          ...(body.level
            ? { skills: withGuess(p.skills, body.level), source: p.source === "placement" ? "placement" : "self" }
            : {}),
        });
      }),
    };
  });

  app.delete("/v1/companion/languages/:language", authed, async (req, reply) => {
    const { language } = LangParams.parse(req.params);
    await asPerson(
      req.user,
      (tx) => tx`delete from language_profiles where user_id = ${req.user.sub} and language = ${language}`,
    );
    return reply.status(204).send();
  });
}
