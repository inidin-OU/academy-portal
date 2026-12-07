import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { MascotTranslateResponse } from "@academy/contracts";
import { requirePermission } from "../auth/plugin.js";
import { limit } from "../auth/ratelimit.js";
import { planIncludes } from "../billing/plans.js";
import { audit } from "../compliance/audit.js";
import type { Config } from "../config.js";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { credentials, deeplClient } from "../integrations/settings.js";
import { operatorSettings } from "../operator/operator.js";
import { globalAdmin } from "./org-routes.js";
import { LIMITS } from "./own-set.js";
import { deeplTarget, MAX_LANGUAGES, translateText } from "./texts.js";

/**
 * An organisation's mascot texts into other languages (ADR 0376): the text about the figure or an
 * alt text, from the reference language its global administrator picked, by the DeepL account the
 * organisation connected under Admin → Integrations. It pays for its own translations, as for its
 * topics (ADR 0266); the platform's key is never used for it. Nothing is stored here: the page
 * fills its fields and the person saves them with the persona or alt route.
 */
const Language = z.string().regex(/^[a-z]{2}$/, "a two-letter language");
const plain = /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const Translate = z
  .object({
    kind: z.enum(["about", "alt"]),
    from: Language,
    text: z.string().max(LIMITS.about * 2),
    to: z.array(Language).min(1).max(MAX_LANGUAGES),
  })
  .strict();

export async function organisationMascotTextRoutes(
  app: FastifyInstance,
  { sql, redis, keyring, config }: { sql: Sql; redis: Redis; keyring: Keyring; config: Config },
) {
  const editors = { preHandler: [app.authenticate, requirePermission("grantRoles")] };

  app.post(
    "/v1/admin/organisation/mascot/translate",
    { ...editors, bodyLimit: 64 * 1024 },
    async (req): Promise<MascotTranslateResponse> => {
      if ((await operatorSettings(sql)).operationMode === "single")
        throw new HttpError(
          409,
          "mascot_single_instance",
          "in a single instance the mascot is the operator's, set in the admin console",
        );
      const parsed = Translate.safeParse(req.body);
      if (!parsed.success) throw new HttpError(400, "mascot_translate_invalid", "send kind, from, text and to");
      const { kind, from, to } = parsed.data;
      const max = kind === "about" ? LIMITS.about : LIMITS.alt;
      const text = parsed.data.text.replace(/\r\n?/g, "\n").trim();
      if (!text) throw new HttpError(400, "mascot_translate_invalid", "write the text in the reference language first");
      if (text.length > (kind === "about" ? max : max * 2))
        throw new HttpError(400, "mascot_translate_invalid", `at most ${max} characters`);
      if (plain.test(text) || (kind === "alt" && /\n/.test(text)))
        throw new HttpError(400, "mascot_translate_invalid", "plain text only");
      if (!deeplTarget(from))
        throw new HttpError(400, "mascot_translate_invalid", "DeepL doesn't translate from this language");

      const tenantId = req.user.tid;
      const { names, apiKey } = await withTenant(sql, { tenantId, userId: req.user.sub }, async (tx) => {
        await globalAdmin(tx, req.user);
        if (!(await planIncludes(tx, tenantId, "own_mascot")))
          throw new HttpError(409, "plan_feature_missing", "the organisation's plan doesn't include its own mascot");
        const [m] = await tx<{ name: string }[]>`select name from tenant_mascot where tenant_id = ${tenantId}`;
        if (!m) throw new HttpError(409, "mascot_none", "save a name and a spoken name first");
        const creds = await credentials(tx, tenantId, keyring, "deepl");
        if (!creds?.apiKey)
          throw new HttpError(
            409,
            "mascot_deepl_not_connected",
            "connect your organisation's DeepL account under Admin → Integrations to translate",
          );
        return { names: [m.name], apiKey: creds.apiKey };
      });
      // A request per language goes to DeepL: kept to a sensible number per organisation and hour.
      await limit(redis, `mascot-translate:${tenantId}`, 200, 3600);
      const done = await translateText(deeplClient(config, apiKey), text, from, to, { names, max });
      await withTenant(sql, { tenantId, userId: req.user.sub }, (tx) =>
        audit(tx, {
          tenantId,
          actorId: req.user.sub,
          action: "organisation.mascot_texts_translated",
          details: {
            kind,
            from,
            languages: Object.keys(done.texts).sort(),
            skipped: done.skipped.map((s) => s.language),
            failed: done.failed.map((f) => f.language),
            chars: done.chars,
          },
        }),
      );
      return { texts: done.texts, skipped: done.skipped, failed: done.failed };
    },
  );
}
