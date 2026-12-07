/** The register of consent of the people shown in own avatars and cloned voices, and deletions at the providers. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  DeleteLikenessAtProviderRequest,
  RecordLikenessConsentRequest,
  RevokeLikenessConsentRequest,
  type LikenessConsentView,
  type LikenessCovers,
  type LikenessKind,
  type LikenessProvider,
  type ProviderDeletionKind,
  type ProviderDeletionProvider,
} from "@academy/contracts";
import { deletionsOf, queueDeletion } from "../../integrations/provider-deletions.js";
import { markRevokedVideos } from "../../policy/likeness.js";
import { requirePermission } from "../../auth/plugin.js";
import { limit } from "../../auth/ratelimit.js";
import { audit } from "../../compliance/audit.js";
import type { Keyring } from "../../crypto/keyring.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";

const IdParams = z.object({ id: z.uuid() });

/** The keyring fields (ADR 0288): the person's details are encrypted with the organisation's key. */
export const LIKENESS_FIELDS = {
  name: "likeness_consents.subject_name",
  email: "likeness_consents.subject_email",
  scope: "likeness_consents.scope",
  evidence: "likeness_consents.evidence_note",
  reason: "likeness_consents.revoke_reason",
} as const;
const F = LIKENESS_FIELDS;

interface ConsentRow {
  id: string;
  subjectName: string;
  subjectEmail: string | null;
  covers: LikenessCovers;
  scope: string;
  givenOn: string;
  evidenceNote: string | null;
  recordedByName: string | null;
  recordedAt: Date;
  revokedAt: Date | null;
  revokedByName: string | null;
  revokeReason: string | null;
}

interface ItemRow {
  consentId: string;
  provider: LikenessProvider;
  kind: LikenessKind;
  externalId: string;
  label: string;
}

/**
 * Administration → Integrations → consent of the people shown (ADR 0288): organisation admins record
 * the consent of a real person for the own avatars and cloned voices made of them, and revoke it.
 * Signed in only, with the admin's own session: an access token (MCP, the integration API) neither
 * reads the people's details nor records or revokes for them. There is no public way in: a person
 * without an account revokes through the organisation, or the platform's contact form or e-mail,
 * and an admin revokes here.
 */
export async function likenessConsentRoutes(
  app: FastifyInstance,
  { sql, keyring, redis }: { sql: Sql; keyring: Keyring; redis: Redis },
) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  app.addHook("onSend", async (_req, reply) => {
    reply.header("cache-control", "no-store");
  });

  const own = async (req: FastifyRequest, write: boolean) => {
    if (req.user.via) throw forbidden();
    await limit(redis, `likeness:${write ? "w" : "r"}:${req.user.sub}`, write ? 30 : 300, 600);
    return req.user;
  };

  const load = consentLoader(keyring);
  const ctx: LikenessCtx = { sql, keyring, admins, own, load };
  registerConsentRecords(app, ctx);
  registerConsentRevoke(app, ctx);
  registerProviderDeletions(app, ctx);
}

/** What the consent routes share, built once per registration: the guard, the own-session check, the loader. */
interface LikenessCtx {
  sql: Sql;
  keyring: Keyring;
  admins: { preHandler: FastifyInstance["authenticate"][] };
  own: (req: FastifyRequest, write: boolean) => Promise<FastifyRequest["user"]>;
  load: ReturnType<typeof consentLoader>;
}

/** Reads the organisation's consents (or one of them) with their avatars and voices, opened with its keys. */
function consentLoader(keyring: Keyring) {
  const viewOf = async (tx: Tx, tenantId: string, r: ConsentRow, items: ItemRow[]): Promise<LikenessConsentView> => {
    const open = (field: string, v: string | null) =>
      v === null ? Promise.resolve(null) : keyring.decryptOr(tx, tenantId, field, v, "[encrypted; key unavailable]");
    return {
      id: r.id,
      subjectName: (await open(F.name, r.subjectName)) ?? "",
      subjectEmail: await open(F.email, r.subjectEmail),
      covers: r.covers,
      scope: (await open(F.scope, r.scope)) ?? "",
      givenOn: r.givenOn,
      evidenceNote: await open(F.evidence, r.evidenceNote),
      recordedBy: r.recordedByName,
      recordedAt: r.recordedAt.toISOString(),
      revokedAt: r.revokedAt?.toISOString() ?? null,
      revokedBy: r.revokedByName,
      revokeReason: await open(F.reason, r.revokeReason),
      items: items
        .filter((i) => i.consentId === r.id)
        .map((i) => ({ provider: i.provider, kind: i.kind, externalId: i.externalId, label: i.label })),
    };
  };

  const load = async (tx: Tx, tenantId: string, id?: string): Promise<LikenessConsentView[]> => {
    const rows = await tx<ConsentRow[]>`
      select c.id, c.subject_name, c.subject_email, c.covers, c.scope, to_char(c.given_on, 'YYYY-MM-DD') as given_on, c.evidence_note,
        r.name as recorded_by_name, c.recorded_at, c.revoked_at, v.name as revoked_by_name, c.revoke_reason
      from likeness_consents c
      left join users r on r.id = c.recorded_by
      left join users v on v.id = c.revoked_by
      ${id ? tx`where c.id = ${id}` : tx``}
      order by c.revoked_at is not null, c.recorded_at desc
      limit 500
    `;
    if (!rows.length) return [];
    const items = await tx<ItemRow[]>`
      select consent_id, provider, kind, external_id, label from likeness_consent_items
      where consent_id in ${tx(rows.map((r) => r.id))} order by provider, kind, label, external_id
    `;
    return Promise.all(rows.map((r) => viewOf(tx, tenantId, r, items)));
  };

  return load;
}

/** The register of consents, and recording a new one. */
function registerConsentRecords(app: FastifyInstance, ctx: LikenessCtx) {
  const { sql, keyring, admins, own, load } = ctx;
  app.get("/v1/admin/likeness-consents", admins, async (req) => {
    const user = await own(req, false);
    return { consents: await withTenant(sql, { tenantId: user.tid }, (tx) => load(tx, user.tid)) };
  });

  /** Records a consent with the avatars and voices it is for; one of them already under a given consent: 409. */
  app.post("/v1/admin/likeness-consents", admins, async (req, reply) => {
    const user = await own(req, true);
    const body = parseBody(RecordLikenessConsentRequest, req.body);
    const items = [...new Map(body.items.map((i) => [`${i.provider}:${i.kind}:${i.externalId}`, i])).values()];
    const consent = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const seal = (field: string, v: string | undefined) =>
        v ? keyring.encrypt(tx, user.tid, field, v) : Promise.resolve(null);
      const [row] = await tx<{ id: string }[]>`
        insert into likeness_consents (tenant_id, subject_name, subject_email, covers, scope, given_on, evidence_note, statement_confirmed, recorded_by)
        values (${user.tid}, ${await keyring.encrypt(tx, user.tid, F.name, body.subjectName)}, ${await seal(F.email, body.subjectEmail)}, ${body.covers},
          ${await keyring.encrypt(tx, user.tid, F.scope, body.scope)}, ${body.givenOn}, ${await seal(F.evidence, body.evidenceNote)}, true, ${user.sub})
        returning id
      `;
      try {
        await tx.savepoint(async (sp) => {
          for (const i of items) {
            await sp`
              insert into likeness_consent_items (consent_id, tenant_id, provider, kind, external_id, label)
              values (${row!.id}, ${user.tid}, ${i.provider}, ${i.kind}, ${i.externalId}, ${i.label ?? ""})
            `;
          }
        });
      } catch (err) {
        if ((err as { code?: string }).code === "23505")
          throw new HttpError(
            409,
            "likeness_consent_exists",
            "one of these avatars or voices already has a given consent: revoke that one first, or record without it",
          );
        throw err;
      }
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "likeness_consent.recorded",
        target: `likeness_consent:${row!.id}`,
        details: {
          covers: body.covers,
          givenOn: body.givenOn,
          items: items.map((i) => `${i.provider}:${i.kind}:${i.externalId}`),
        },
      });
      return (await load(tx, user.tid, row!.id))[0]!;
    });
    return reply.status(201).send({ consent });
  });
}

/** Revoking a consent, which blocks its avatars and voices and hides the library videos showing them. */
function registerConsentRevoke(app: FastifyInstance, ctx: LikenessCtx) {
  const { sql, keyring, admins, own, load } = ctx;
  /** Revokes a consent: its avatars and voices are blocked at once (jobs not yet handed over fail, no new live session starts). */
  app.post("/v1/admin/likeness-consents/:id/revoke", admins, async (req) => {
    const user = await own(req, true);
    const { id } = IdParams.parse(req.params);
    const body = parseBody(RevokeLikenessConsentRequest, req.body);
    const consent = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [row] = await tx<
        { revokedAt: Date | null }[]
      >`select revoked_at from likeness_consents where id = ${id} for update`;
      if (!row) throw notFound("consent");
      if (row.revokedAt)
        throw new HttpError(409, "likeness_consent_already_revoked", "this consent is revoked already");
      await tx`
        update likeness_consents set revoked_at = now(), revoked_by = ${user.sub}, revoke_reason = ${await keyring.encrypt(tx, user.tid, F.reason, body.reason)}
        where id = ${id}
      `;
      await tx`update likeness_consent_items set active = false where consent_id = ${id}`;
      // Library videos showing them are hidden from learners until the organisation deletes or replaces them (ADR 0315).
      const hidden = await markRevokedVideos(tx);
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "likeness_consent.revoked",
        target: `likeness_consent:${id}`,
        details: { videosHidden: hidden },
      });
      return { ...(await load(tx, user.tid, id))[0]!, videosHidden: hidden };
    });
    const { videosHidden, ...view } = consent;
    return { consent: view, videosHidden };
  });
}

/** Deleting an avatar or voice at its provider, and what such deletions did. */
function registerProviderDeletions(app: FastifyInstance, ctx: LikenessCtx) {
  const { sql, admins, own } = ctx;
  /**
   * Deletes an avatar or voice of the register at its provider, with the organisation's key (ADR 0315):
   * HeyGen's own looks and voices and Mistral's saved voices go; Synthesia's and LiveAvatar's API has
   * no such deletion, which the answer says. The consent record stays (it is the proof); the item
   * itself counts as revoked once its consent is.
   */
  app.post("/v1/admin/likeness-consents/delete-at-provider", admins, async (req) => {
    const user = await own(req, true);
    const body = parseBody(DeleteLikenessAtProviderRequest, req.body);
    if (body.provider === "library")
      throw new HttpError(400, "validation_failed", "provider: a recording is deleted in the media library");
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [item] = await tx<{ label: string }[]>`
        select label from likeness_consent_items where provider = ${body.provider} and kind = ${body.kind} and external_id = ${body.externalId} limit 1`;
      if (!item) throw notFound("avatar or voice in the register");
      const provider = body.provider as ProviderDeletionProvider;
      const kind: ProviderDeletionKind = body.kind;
      const status = await queueDeletion(tx, {
        tenantId: user.tid,
        provider,
        kind,
        externalId: body.externalId,
        label: item.label,
        reason: "likeness_deleted",
        requestedBy: user.sub,
      });
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "likeness.delete_at_provider",
        target: `likeness:${provider}:${kind}:${body.externalId}`,
        details: { status },
      });
      return { atProviders: [{ provider, status }] };
    });
  });

  /** What is being, or was, deleted at the providers, with what failed (ADR 0315). */
  app.get("/v1/admin/provider-deletions", admins, async (req) => {
    const user = await own(req, false);
    return { deletions: await withTenant(sql, { tenantId: user.tid }, (tx) => deletionsOf(tx)) };
  });

  /** Tries a failed deletion again (after the key was fixed, for example). */
  app.post("/v1/admin/provider-deletions/:id/retry", admins, async (req) => {
    const user = await own(req, true);
    const { id } = IdParams.parse(req.params);
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const rows =
        await tx`update provider_deletions set status = 'queued', attempts = 0, run_after = now(), error = null, finished_at = null where id = ${id} and status = 'failed' returning id`;
      if (!rows.length) throw new HttpError(409, "not_failed", "only a failed deletion can be tried again");
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "provider_deletion.retried",
        target: `provider_deletion:${id}`,
      });
      return { deletions: await deletionsOf(tx) };
    });
  });
}
