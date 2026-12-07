/**
 * One part of the organisation's live set at a time: a slot's alt texts, a slot removed, a speech loop removed. Its
 * own part of the organisation mascot's routes.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../compliance/audit.js";
import { HttpError } from "../../errors.js";
import { savedAlt } from "../alt-save.js";
import { MAX_LANGUAGES, settleOrigin, TextOrigin } from "../texts.js";
import { changeLive } from "./changes.js";
import type { OrgMascotContext } from "./context.js";
import { Language, slotOf, variantOf } from "./request.js";

/** A slot's alt texts and removing a slot or a speech loop, in the registrar's order. */
export function registerParts(app: FastifyInstance, { editors, notSingle, edit }: OrgMascotContext): void {
  /** A slot's alt texts; `{name}` stands for the figure's name. */
  app.put("/v1/admin/organisation/mascot/slots/:slot/alt", editors, async (req) => {
    await notSingle();
    const slot = slotOf(req);
    const parsed = z
      .object({ alt: z.record(Language, z.string().max(400)), origin: TextOrigin.optional() })
      .strict()
      .safeParse(req.body);
    if (!parsed.success)
      throw new HttpError(400, "mascot_alt_invalid", "send alt: a text per language, and where each came from");
    if (Object.keys(parsed.data.alt).length > MAX_LANGUAGES)
      throw new HttpError(400, "mascot_alt_invalid", `at most ${MAX_LANGUAGES} languages`);
    return edit(req, true, async (tx) => {
      const version = await changeLive(tx, req, (m, name) => {
        const still = m.stills[slot];
        if (!still) throw new HttpError(404, "mascot_slot_empty", "the set has no picture in this slot");
        const alt = savedAlt(parsed.data.alt, name);
        const { altOrigin: _old, ...rest } = still;
        const origin = settleOrigin(parsed.data.origin, parsed.data.alt, alt);
        return {
          manifest: {
            ...m,
            stills: { ...m.stills, [slot]: { ...rest, alt, ...(origin ? { altOrigin: origin } : {}) } },
          },
          fresh: [],
        };
      });
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "organisation.mascot_alt_saved",
        details: { slot, version },
      });
    });
  });

  /** A slot leaves the set: its people see the set's related slot, at last the neutral figure. */
  app.delete("/v1/admin/organisation/mascot/slots/:slot", editors, async (req) => {
    await notSingle();
    const slot = slotOf(req);
    return edit(req, false, async (tx) => {
      const version = await changeLive(tx, req, (m) => {
        if (!m.stills[slot]) throw new HttpError(404, "mascot_slot_empty", "the set has no picture in this slot");
        const { [slot]: _gone, ...stills } = m.stills;
        return { manifest: { ...m, stills }, fresh: [] };
      });
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "organisation.mascot_slot_removed",
        details: { slot, version },
      });
    });
  });

  app.delete("/v1/admin/organisation/mascot/speech/:variant", editors, async (req) => {
    await notSingle();
    const variant = variantOf(req);
    return edit(req, false, async (tx) => {
      const version = await changeLive(tx, req, (m) => {
        if (!m.speech.some((v) => v.variant === variant))
          throw new HttpError(404, "mascot_slot_empty", "the set has no such speech loop");
        return { manifest: { ...m, speech: m.speech.filter((v) => v.variant !== variant) }, fresh: [] };
      });
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "organisation.mascot_speech_removed",
        details: { variant, version },
      });
    });
  });
}
