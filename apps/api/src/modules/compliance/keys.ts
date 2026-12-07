/** The organisation's data keys: listing, rotating, its own key service, re-encryption and destroying them. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTenant, type Sql } from "../../db/client.js";
import { forbidden, HttpError, parseBody } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Keyring } from "../../crypto/keyring.js";
import { reencryptTenant } from "../../crypto/reencrypt.js";
import { forgetKnowledge } from "../../knowledge/retention.js";
import type { Config } from "../../config.js";
import type { Redis } from "ioredis";
import { confirmPerson, RECENT_SIGN_IN_SECONDS, sessionAccount } from "../../auth/confirm.js";
import type { TwoStep } from "../../auth/mfa.js";
import type { Passkeys } from "../../auth/passkeys.js";
import type { Claims } from "../../auth/plugin.js";

const ExternalKeyRequest = z.object({ url: z.url(), token: z.string().min(16).max(4096) });
const DestroyRequest = z.object({
  confirm: z.literal("destroy all data keys"),
  // Confirming it's the person, not just their open session: a
  // passkey, or the password with the second step; an account with neither signed in in the last ten minutes.
  password: z.string().max(500).optional(),
  code: z.string().max(40).optional(),
  passkey: z
    .object({ challengeId: z.string().min(10).max(200), response: z.record(z.string(), z.unknown()) })
    .optional(),
});

/** The route options: administrators, key owners, and key owners in their own session. */
function keyOptions(app: FastifyInstance) {
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const owners = { preHandler: [app.authenticate, requirePermission("manageKeys")] };
  /**
   * Destroying the keys and moving them to another key service only with the administrator's own
   * session, never with a token an agent or a script holds.
   */
  const ownSession = {
    preHandler: [
      ...owners.preHandler,
      async (req: import("fastify").FastifyRequest) => {
        if (req.user.via) throw forbidden();
      },
    ],
  };
  return { admins, ownSession };
}

/** What the parts of the key routes share: the services and the route options, built once. */
type KeyContext = {
  sql: Sql;
  keyring: Keyring;
  config: Config;
  redis: Redis;
  twoStep: TwoStep;
  passkeys: Passkeys;
} & ReturnType<typeof keyOptions>;

/** Tenant key management (HLD §14.3 silo option, §18.2): rotation, bring-your-own-key, re-encryption, crypto-shredding. */
export async function keyRoutes(
  app: FastifyInstance,
  {
    sql,
    keyring,
    config,
    redis,
    twoStep,
    passkeys,
  }: { sql: Sql; keyring: Keyring; config: Config; redis: Redis; twoStep: TwoStep; passkeys: Passkeys },
) {
  const ctx: KeyContext = { sql, keyring, config, redis, twoStep, passkeys, ...keyOptions(app) };
  registerKeys(app, ctx);
  registerDestroy(app, ctx);
}

/** The keys: the list, a new platform key, a key of the organisation's own key service, and re-encryption. */
function registerKeys(app: FastifyInstance, { sql, keyring, config, admins, ownSession }: KeyContext) {
  app.get("/v1/admin/keys", admins, async (req) => {
    const keys = await withTenant(sql, { tenantId: req.user.tid }, (tx) => keyring.listKeys(tx, req.user.tid));
    return { keys };
  });

  app.post("/v1/admin/keys/rotate", admins, async (req, reply) => {
    const user = req.user;
    const key = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const row = await keyring.createKey(tx, user.tid, { provider: "platform" });
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "key.rotated",
        target: `key:${row.id}`,
        details: { provider: "platform", version: row.version },
      });
      return row;
    });
    keyring.invalidate();
    return reply
      .status(201)
      .send({ key: { id: key.id, version: key.version, provider: key.provider, status: key.status } });
  });

  /** Bring your own key: new data is protected by a key only the tenant's key service holds. */
  app.put("/v1/admin/keys/external", ownSession, async (req, reply) => {
    const body = parseBody(ExternalKeyRequest, req.body);
    const url = new URL(body.url);
    if (config.env === "production" && url.protocol !== "https:")
      throw new HttpError(400, "insecure_url", "the key service must use https");
    const user = req.user;
    const key = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const row = await keyring.createKey(tx, user.tid, { provider: "external", url: body.url, token: body.token });
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "key.external_configured",
        target: `key:${row.id}`,
        details: { url: url.origin, version: row.version },
      });
      return row;
    });
    keyring.invalidate();
    return reply.status(201).send({
      key: {
        id: key.id,
        version: key.version,
        provider: key.provider,
        status: key.status,
        externalUrl: key.externalUrl,
      },
    });
  });

  app.post("/v1/admin/keys/reencrypt", admins, async (req) => {
    const user = req.user;
    const rewritten = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const counts = await reencryptTenant(tx, keyring, user.tid);
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "key.reencrypted",
        details: { rewritten: counts },
      });
      return counts;
    });
    return { rewritten };
  });
}

/** Destroying every data key, after the person confirms it is them (with a passkey, if they choose one). */
function registerDestroy(app: FastifyInstance, { sql, keyring, redis, twoStep, passkeys, ownSession }: KeyContext) {
  /** Options for confirming with one of the account's passkeys before the keys are destroyed. */
  app.post("/v1/admin/keys/passkey-options", ownSession, async (req) => {
    const account = await sessionAccount(sql, req.user);
    if (!account) throw new HttpError(409, "no_account", "this sign-in is managed by your learning platform");
    return passkeys.confirmOptions(account.id);
  });

  /**
   * Crypto-shredding (tenant offboarding): every encrypted value becomes permanently unreadable. The
   * open session alone is not enough: the person confirms it's them first, as for an access token.
   */
  app.delete("/v1/admin/keys", ownSession, async (req) => {
    const body = parseBody(DestroyRequest, req.body);
    const user = req.user;
    const iat = (user as Claims & { iat?: number }).iat;
    const account = await sessionAccount(sql, user);
    if (account)
      await confirmPerson({ redis, twoStep, passkeys }, account, body, iat, "destroy the organisation's data keys");
    else if (Date.now() / 1000 - (iat ?? 0) > RECENT_SIGN_IN_SECONDS)
      throw new HttpError(
        409,
        "sign_in_again",
        "sign in again (in the last ten minutes) to destroy the organisation's data keys",
      );
    const destroyed = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const n = await keyring.destroyAll(tx, user.tid);
      await forgetKnowledge(tx);
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "key.destroyed_all", details: { keys: n } });
      return n;
    });
    keyring.invalidate();
    return { destroyed };
  });
}
