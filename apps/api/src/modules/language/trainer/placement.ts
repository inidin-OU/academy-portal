/** Finishing a placement conversation (ADR 0218): the AI's estimate per skill, its own part as an AI step. */
import type { FastifyInstance } from "fastify";
import { FinishPlacementRequest, languageSkills, type LanguageProfileView } from "@academy/contracts";
import { admitPlatformAi } from "../../../auth/premium.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { requireLearnerAi } from "../../../policy/learner.js";
import { learnerAi } from "../../mentor/access.js";
import { practiceTranscript } from "../../mentor/practice-transcript.js";
import { languageName } from "../names.js";
import type { TrainerContext } from "./context.js";
import { LangParams, PlacementOutput, type Stored } from "./shared.js";

/** Registers finishing a placement conversation: the AI's estimate per skill. */
export function registerPlacement(app: FastifyInstance, ctx: TrainerContext) {
  const { sql, redis, gateway, authed, asPerson, save, stored } = ctx;

  /**
   * After a placement conversation (a partner with `placement: true`): the AI estimates each skill
   * it could see, an estimate, not a grade (ADR 0218). Closed to minors unless their organisation
   * switched placement on (ADR 0217). It runs only when the person finishes a placement they started
   * themselves; its result sets their private practice level, nothing else (ADR 0301).
   */
  app.post(
    "/v1/companion/languages/:language/placement",
    authed,
    async (req): Promise<{ language: LanguageProfileView }> => {
      const { language } = LangParams.parse(req.params);
      const { conversationId } = parseBody(FinishPlacementRequest, req.body);
      const user = req.user;
      // Only on the person's own start, in the portal or their own app (ADR 0301, 0379): never through an agent.
      if (user.via && !user.app)
        throw new HttpError(
          403,
          "placement_in_portal",
          "a placement runs only when you start it yourself in the portal",
        );
      await requireLearnerAi(sql, user, "placement");
      const p = await asPerson(user, (tx) => stored(tx, user, language));
      if (!p) throw notFound("language");
      const said = await practiceTranscript(ctx, user, req.companionAt ?? user, conversationId, {
        language,
        placement: true,
      });
      if (said.filter((m) => m.role === "user").length < 3)
        throw new HttpError(409, "placement_too_short", "answer a few more of the partner's questions first");
      const ai = await learnerAi(sql, user);
      const provider = ai.platform
        ? await gateway.platformProvider("chat.practice")
        : await gateway.providerFor(user.tid, "chat.practice");
      await gateway.admit(user.tid, user.sub, "placement");
      if (ai.platform && user.acc) await admitPlatformAi(sql, redis, user.acc);
      const started = Date.now();
      const result = await provider.generateJson({
        feature: "language_placement",
        system: [
          `You estimate a learner's ${languageName(language)} from a short placement conversation with an AI partner, per skill, as a CEFR level (pre_a1 before A1, then A1 to C2).`,
          "Use only what the conversation shows; a skill it didn't show stays unknown (reading and writing show only in what the learner typed, listening in how they understood the partner, pronunciation not at all from text).",
          "The learner's turns may come from speech recognition: a recognition slip is not a language mistake. Judge the language only, never the person's voice, mood or confidence. This is an estimate to start from, not a grade.",
        ].join("\n"),
        prompt: said
          .slice(-30)
          .map((m) => `${m.role === "user" ? "Learner" : "Partner"}: ${m.text}`)
          .join("\n"),
        sources: [],
        schema: PlacementOutput,
      });
      await gateway.record({
        tenantId: user.tid,
        userId: user.sub,
        feature: "language_placement",
        provider: ai.platform ? `platform:${provider.name}` : provider.name,
        model: result.model,
        usage: result.usage,
        latencyMs: Date.now() - started,
        stopReason: result.stopReason,
        servedBy: result.servedBy,
      });
      const estimate = result.value.skills;
      // What the conversation couldn't show keeps what was known.
      const skills = Object.fromEntries(
        languageSkills.map((s) => [s, estimate[s] !== "unknown" ? estimate[s] : (p.skills[s] ?? "unknown")]),
      ) as Stored["skills"];
      return {
        language: await asPerson(user, (tx) => save(tx, user, language, { ...p, skills, source: "placement" }, true)),
      };
    },
  );
}
