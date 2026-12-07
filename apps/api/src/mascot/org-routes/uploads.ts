/**
 * The uploads into the organisation's set: a slot's picture as raw bytes and a speech loop's prepared files, live at
 * once or into a folder's draft. Its own part, in its own route scope for the raw bytes.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { audit } from "../../compliance/audit.js";
import { LIMITS } from "../own-set.js";
import { changeDraft, changeLive, slotChange, speechChange } from "./changes.js";
import type { OrgMascotContext } from "./context.js";
import { rightsInBody, rightsInQuery, slotOf, variantOf } from "./request.js";

/** The four upload routes, in the registrar's order, in their own scope. */
export async function registerUploads(app: FastifyInstance, ctx: OrgMascotContext): Promise<void> {
  const { editors, notSingle, edit, uploads, mayAdd } = ctx;
  // Raw bytes (a slot's picture) and the speech loops' files: their own route scope.
  await app.register(async (scope) => {
    scope.addContentTypeParser(
      "application/octet-stream",
      { parseAs: "buffer", bodyLimit: LIMITS.upload + 1 },
      (_req: FastifyRequest, body: Buffer, done: (err: null, body: Buffer) => void) => done(null, body),
    );

    /** One slot's picture (PNG, WebP or JPEG): made into the slot's files, live at once. */
    scope.put(
      "/v1/admin/organisation/mascot/slots/:slot",
      { ...editors, bodyLimit: LIMITS.upload + 1 },
      async (req) => {
        await notSingle();
        const slot = slotOf(req);
        rightsInQuery(req);
        await uploads(req);
        await mayAdd(req);
        const change = await slotChange(slot, req.body);
        return edit(req, true, async (tx) => {
          const version = await changeLive(tx, req, change, true);
          await audit(tx, {
            tenantId: req.user.tid,
            actorId: req.user.sub,
            action: "organisation.mascot_slot_replaced",
            details: { slot, version, rightsConfirmed: true },
          });
        });
      },
    );
    /** The same into the draft of a folder being sent. */
    scope.put(
      "/v1/admin/organisation/mascot/draft/slots/:slot",
      { ...editors, bodyLimit: LIMITS.upload + 1 },
      async (req) => {
        await notSingle();
        const slot = slotOf(req);
        rightsInQuery(req);
        await uploads(req);
        await mayAdd(req);
        const change = await slotChange(slot, req.body);
        await edit(req, true, (tx) => changeDraft(tx, req, change));
        return { slot, ok: true };
      },
    );

    /** One speech loop from its prepared files: timing, WebM and sprite (Base64), live at once. */
    const speechLimit = Math.ceil((LIMITS.webm + LIMITS.spriteUpload) / 3) * 4 + 256 * 1024;
    scope.put("/v1/admin/organisation/mascot/speech/:variant", { ...editors, bodyLimit: speechLimit }, async (req) => {
      await notSingle();
      const variant = variantOf(req);
      rightsInBody(req.body);
      await uploads(req);
      await mayAdd(req);
      const change = await speechChange(variant, req.body);
      return edit(req, true, async (tx) => {
        const version = await changeLive(tx, req, change, true);
        await audit(tx, {
          tenantId: req.user.tid,
          actorId: req.user.sub,
          action: "organisation.mascot_speech_replaced",
          details: { variant, version, rightsConfirmed: true },
        });
      });
    });
    scope.put(
      "/v1/admin/organisation/mascot/draft/speech/:variant",
      { ...editors, bodyLimit: speechLimit },
      async (req) => {
        await notSingle();
        const variant = variantOf(req);
        rightsInBody(req.body);
        await uploads(req);
        await mayAdd(req);
        const change = await speechChange(variant, req.body);
        await edit(req, true, (tx) => changeDraft(tx, req, change));
        return { variant, ok: true };
      },
    );
  });
}
