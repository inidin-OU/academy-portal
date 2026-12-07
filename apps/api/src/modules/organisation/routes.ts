/** Admin → Organisation: the organisation's profile, its legal texts and its logo, and serving logos. */
import { scanUpload } from "../../security/upload-scan.js";
import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Readable } from "node:stream";
import {
  ORGANISATION_LEGAL_DOCUMENTS,
  UpdateOrganisationProfileRequest,
  withdrawalConfirmationsRequired,
  type OrganisationLegalTexts,
  type OrganisationProfileView,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { TooLargeError, type ObjectStore } from "../../storage/store.js";
import { contentTypeOf, imageTypeOf, readAll, type ImageExt } from "../../storage/images.js";
import * as repo from "./repo.js";
import { confirmationsOf } from "../commerce/withdrawal-confirmations.js";
import { setOrganisationMascot } from "../../mascot/org-routes.js";
import { setOrganisationZone } from "./time-zone.js";

/** The largest logo taken: 2 MB. */
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;

/** `logos/<tenant>/<random>.<ext>`: the random part makes a logo's address unguessable. */
const LOGO_PATH = /^([0-9a-f-]{36})\/([A-Za-z0-9_-]{16,})\.(jpg|png|webp)$/;

/** A new logo's key in the store, with a random part. */
export const newKey = (tenantId: string, ext: string) =>
  `logos/${tenantId}/${randomBytes(12).toString("base64url")}.${ext}`;

/**
 * Admin → Organisation: name, logo, descriptions, contact details, its own legal texts (ADR 0250),
 * the trainers on the page and whether the page (/o/<slug>) is online. Public reads of the profile live with the public catalog.
 */
export async function organisationRoutes(app: FastifyInstance, { sql, store }: { sql: Sql; store: ObjectStore }) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  for (const type of ["image/jpeg", "image/png", "image/webp"]) {
    app.addContentTypeParser(
      type,
      (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
    );
  }

  const view = (tenantId: string) =>
    withTenant(sql, { tenantId }, async (tx): Promise<OrganisationProfileView> => {
      // Its kind, its mascot and who it serves (ADR 0485) are on the tenant, which always exists.
      const [t] = await tx<
        Pick<OrganisationProfileView, "kind" | "mascot" | "audience" | "timeZone">[]
      >`select kind, mascot, audience, time_zone from tenants where id = ${tenantId}`;
      return { ...t!, organisation: await repo.profileOf(tx, tenantId), trainerOptions: await repo.trainerOptions(tx) };
    });

  const ctx: OrganisationRoutesContext = { sql, store, admins, view };
  registerProfileRoutes(app, ctx);
  registerLogoRoutes(app, ctx);
}

/** What the organisation routes share: built once per registration. */
interface OrganisationRoutesContext {
  sql: Sql;
  store: ObjectStore;
  admins: { preHandler: FastifyInstance["authenticate"][] };
  view: (tenantId: string) => Promise<OrganisationProfileView>;
}

/**
 * The legal texts after a change (ADR 0250, 0350): the stored ones with the documents sent changed. Null removes one,
 * an own text is rendered here, anything else must be an https address or a Termly policy.
 */
async function legalAfter(
  tx: Tx,
  tenantId: string,
  pasted: NonNullable<UpdateOrganisationProfileRequest["legal"]>,
): Promise<OrganisationLegalTexts> {
  // Only the documents sent change; null removes one.
  const [row] = await tx<
    { legal: Record<string, unknown> }[]
  >`select legal from organisation_profiles where tenant_id = ${tenantId}`;
  const stored = repo.legalOf(row!.legal);
  const legal: OrganisationLegalTexts = { ...stored };
  for (const key of ORGANISATION_LEGAL_DOCUMENTS) {
    if (!(key in pasted)) continue;
    const raw = pasted[key];
    if (!raw) {
      delete legal[key];
      continue;
    }
    if (typeof raw === "object") {
      // An own text (ADR 0350): rendered and sanitised here; no HTML is taken from the client.
      const text = repo.ownTextOf(raw.text, stored[key]);
      if (text) legal[key] = text;
      else delete legal[key];
      continue;
    }
    const source = repo.legalSourceOf(raw);
    if (!source) throw new HttpError(400, "legal_source_invalid", `${key}: give an https address or a Termly policy`);
    legal[key] = source;
  }
  return legal;
}

/** The profile as the administrators see it, and saving it. */
function registerProfileRoutes(app: FastifyInstance, ctx: OrganisationRoutesContext) {
  const { sql, admins, view } = ctx;
  app.get("/v1/admin/organisation", admins, async (req) => view(req.user.tid));

  /** Saves the fields sent; renaming keeps the slug, so links keep working. */
  // Five own texts of up to 100 000 characters each fit (ADR 0350).
  app.patch("/v1/admin/organisation", { ...admins, bodyLimit: 3 * 1024 * 1024 }, async (req) => {
    const body = parseBody(UpdateOrganisationProfileRequest, req.body);
    const { tid: tenantId, sub: actorId } = req.user;
    await withTenant(sql, { tenantId }, async (tx) => {
      const before = await repo.lockProfile(tx, tenantId);
      if (body.name !== undefined) {
        const [old] = await tx<{ name: string }[]>`select name from tenants where id = ${tenantId}`;
        if (old!.name !== body.name) {
          await tx`update tenants set name = ${body.name} where id = ${tenantId}`;
          await audit(tx, {
            tenantId,
            actorId,
            action: "organisation.renamed",
            details: { from: old!.name, to: body.name },
          });
        }
      }
      await setOrganisationZone(tx, tenantId, actorId, body.timeZone);
      // How the learning companion looks to the organisation's people (ADR 0365, 0370): its own set only for its global administrators.
      if (body.mascot !== undefined) await setOrganisationMascot(tx, sql, req.user, body.mascot);
      if (body.trainerIds !== undefined) {
        const allowed = new Set((await repo.trainerOptions(tx)).map((t) => t.id));
        const ids = [...new Set(body.trainerIds)];
        if (ids.some((id) => !allowed.has(id)))
          throw new HttpError(400, "trainer_not_listed", "only trainers who chose to appear publicly can be shown");
        await repo.setFeaturedTrainers(tx, ids);
      }
      const { legal: pasted, ...profile } = body;
      let legal: OrganisationLegalTexts | undefined;
      if (pasted) legal = await legalAfter(tx, tenantId, pasted);
      // The two withdrawal confirmations (ADR 0285) stay on while the seat that counts is in the EU/EEA or not known.
      if (body.withdrawalConfirmations === false) {
        const now = await confirmationsOf(tx);
        const seat = (body.seatCountry !== undefined ? body.seatCountry : now.seatCountry) ?? now.sellerCountry;
        if (withdrawalConfirmationsRequired(seat))
          throw new HttpError(
            400,
            "withdrawal_confirmations_required",
            "an organisation with its seat in the EU/EEA, or without a seat given, asks for both confirmations",
          );
      }
      await repo.updateProfile(tx, tenantId, profile, legal);
      const { name: _name, trainerIds: _trainers, published, mascot: _mascot, ...fields } = body;
      if (Object.keys(fields).length || body.trainerIds) {
        await audit(tx, {
          tenantId,
          actorId,
          action: "organisation.profile_changed",
          details: { fields: Object.keys(fields), trainers: body.trainerIds?.length },
        });
      }
      if (published !== undefined && published !== before.published) {
        await audit(tx, {
          tenantId,
          actorId,
          action: published ? "organisation.published" : "organisation.unpublished",
        });
      }
    });
    return view(tenantId);
  });
}

/** The logo: replacing and removing it, and serving logos. */
function registerLogoRoutes(app: FastifyInstance, ctx: OrganisationRoutesContext) {
  const { sql, store, admins, view } = ctx;
  /** Replaces the logo and removes the old file. */
  app.put("/v1/admin/organisation/logo", { ...admins, bodyLimit: MAX_LOGO_BYTES + 1024 }, async (req) => {
    const tenantId = req.user.tid;
    let bytes: Buffer;
    try {
      bytes = await readAll(req.body as Readable, MAX_LOGO_BYTES);
    } catch (err) {
      if (err instanceof TooLargeError) throw new HttpError(413, "too_large", "the logo is larger than 2 MB");
      throw err;
    }
    const kind = imageTypeOf(bytes);
    if (!kind) throw new HttpError(415, "unsupported_image", "use a JPEG, PNG or WebP image");
    await scanUpload(bytes, "organisation logo");
    const key = newKey(tenantId, kind.ext);
    await store.put(key, bytes);
    const old = await setLogo(tenantId, req.user.sub, key);
    if (old) await store.deletePrefix(old);
    return view(tenantId);
  });

  app.delete("/v1/admin/organisation/logo", admins, async (req) => {
    const old = await setLogo(req.user.tid, req.user.sub, null);
    if (old) await store.deletePrefix(old);
    return view(req.user.tid);
  });

  async function setLogo(tenantId: string, actorId: string, key: string | null): Promise<string | null> {
    return withTenant(sql, { tenantId }, async (tx) => {
      const { logoKey } = await repo.lockProfile(tx, tenantId);
      await tx`update organisation_profiles set logo_key = ${key}, updated_at = now() where tenant_id = ${tenantId}`;
      await audit(tx, { tenantId, actorId, action: key ? "organisation.logo_changed" : "organisation.logo_removed" });
      return logoKey;
    });
  }

  /** Serves logos. The address changes whenever the logo does. */
  app.get("/v1/logos/*", async (req, reply) => {
    const path = (req.params as { "*": string })["*"];
    const m = LOGO_PATH.exec(path);
    if (!m) return reply.status(404).send({ error: "not_found", message: "not found" });
    const stream = await store.get(`logos/${path}`);
    if (!stream) return reply.status(404).send({ error: "not_found", message: "not found" });
    return reply
      .header("content-type", contentTypeOf(m[3] as ImageExt))
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "public, max-age=31536000, immutable")
      .send(stream);
  });
}
