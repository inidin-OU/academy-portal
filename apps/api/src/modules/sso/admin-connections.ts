/**
 * The sign-in connections an organisation's administrators set up: listing, creating, changing, removing and
 * switching them on and off. Changing one has its own part, admin-connection-change.ts.
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { CreateSsoConnectionRequest, type SsoConnectionView, type SsoSetup } from "@academy/contracts";
import { isUniqueViolation, withTenant } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { currentSamlCertificates, importSamlMetadata, newSamlKey, type SamlSettings } from "../../auth/saml.js";
import { audit } from "../../compliance/audit.js";
import { connectionViews, F_SECRET, GOOGLE_ISSUER, microsoftIssuer, secretHint, type DomainRow } from "./repo.js";
import { IdParams, type SsoAdminContext } from "./admin-context.js";
import { registerConnectionChange } from "./admin-connection-change.js";

/** Administrators can inspect their connections and the platform switch even while company sign-in is off. */
function registerConnectionList(app: FastifyInstance, ctx: SsoAdminContext) {
  const { sql, admins, addresses, enabled } = ctx;
  app.get("/v1/admin/sso", admins, async (req): Promise<{ setup: SsoSetup; connections: SsoConnectionView[] }> => ({
    setup: { enabled: await enabled(), redirectUri: addresses.redirectUri },
    connections: await withTenant(sql, { tenantId: req.user.tid }, (tx) => connectionViews(tx, addresses)),
  }));
}

/** Registers the route that creates a connection; a SAML one gets its own signing key before the transaction. */
function registerConnectionCreate(app: FastifyInstance, ctx: SsoAdminContext) {
  const { sql, config, keyring, admins, addresses, requireEnabled, view } = ctx;
  app.post("/v1/admin/sso/connections", admins, async (req, reply) => {
    await requireEnabled();
    const body = parseBody(CreateSsoConnectionRequest, req.body);
    const user = req.user;
    const id = randomUUID();
    const metadata = body.provider === "saml" ? importSamlMetadata(body.samlMetadata!, config.ssoAllowHttp) : null;
    const signing = metadata ? await newSamlKey(sql) : null;
    const samlConfig: SamlSettings | null =
      metadata && signing
        ? {
            entryPoint: metadata.entryPoint,
            certificates: metadata.certificates,
            metadataValidUntil: metadata.metadataValidUntil,
            emailAttribute: body.samlEmailAttribute ?? "email",
            nameAttribute: body.samlNameAttribute ?? "displayName",
            spCertificate: signing.certificate,
          }
        : null;
    const issuer =
      metadata?.issuer ??
      (body.provider === "microsoft"
        ? microsoftIssuer(body.directoryId!)
        : body.provider === "google"
          ? GOOGLE_ISSUER
          : body.issuer!);
    const clientId = metadata ? addresses.newSaml(id).entityId : body.clientId!;
    const privateSecret = signing?.privateKey ?? body.clientSecret!;
    try {
      const connection = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
        const secret = await keyring.encrypt(tx, user.tid, F_SECRET, privateSecret);
        const [c] = await tx<{ id: string }[]>`
          insert into sso_connections (id, tenant_id, provider, name, issuer, client_id, client_secret, secret_hint, secret_expires_at,
                                       auto_join, default_roles, enforce, saml_config)
          values (${id}, ${user.tid}, ${body.provider}, ${body.name}, ${issuer}, ${clientId}, ${secret}, ${signing ? "" : secretHint(privateSecret)},
                  ${signing ? null : (body.secretExpiresAt ?? null)}, ${body.autoJoin ?? true}, ${tx.array(body.defaultRoles ?? ["student"])}, ${body.enforce ?? true},
                  ${samlConfig ? tx.json(samlConfig) : null})
          returning id
        `;
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "sso.connection_added",
          target: `sso:${c!.id}`,
          details: { provider: body.provider },
        });
        return view(tx, c!.id);
      });
      return reply.status(201).send({ connection });
    } catch (err) {
      if (isUniqueViolation(err))
        throw new HttpError(
          409,
          "connection_exists",
          "this directory or issuer is already connected to an organisation",
        );
      throw err;
    }
  });
}

/** Registers the route that removes a connection; its proven domains are released once the removal is committed. */
function registerConnectionRemoval(app: FastifyInstance, ctx: SsoAdminContext) {
  const { sql, domains, admins, row } = ctx;
  app.delete("/v1/admin/sso/connections/:id", admins, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const proven = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await row(tx, id);
      const owned = await tx<
        DomainRow[]
      >`select * from sso_domains where connection_id = ${id} and verified_at is not null`;
      await tx`delete from sso_connections where id = ${id}`;
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "sso.connection_removed", target: `sso:${id}` });
      return owned;
    });
    for (const d of proven) await domains.release(d.domain, user.tid, id);
    return reply.status(204).send();
  });
}

/**
 * Registers the route that switches a connection on: tested, with valid SAML metadata and a proven domain. With
 * "company sign-in only" the lock-out guard runs first, and staff are signed out after the commit.
 */
function registerConnectionActivate(app: FastifyInstance, ctx: SsoAdminContext) {
  const { sql, admins, requireEnabled, signOutStaff, view, row, assertAdministratorKeepsAWayIn } = ctx;
  app.post("/v1/admin/sso/connections/:id/activate", admins, async (req) => {
    await requireEnabled();
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    let activated = false;
    const connection = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const c = await row(tx, id);
      if (!c.testedAt)
        throw new HttpError(409, "not_tested", "sign in once with Test before switching the connection on");
      if (c.samlConfig) {
        try {
          currentSamlCertificates(c.samlConfig);
        } catch {
          throw new HttpError(
            409,
            "saml_metadata_invalid",
            "renew expired SAML metadata or certificates and test again",
          );
        }
      }
      const [proven] =
        await tx`select 1 from sso_domains where connection_id = ${id} and verified_at is not null limit 1`;
      if (!proven)
        throw new HttpError(
          409,
          "no_proven_domain",
          "prove at least one email domain before switching the connection on",
        );
      if (!c.active) {
        if (c.enforce) await assertAdministratorKeepsAWayIn(tx, user.tid, id, user);
        await tx`update sso_connections set active = true, updated_at = now() where id = ${id}`;
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "sso.connection_activated",
          target: `sso:${id}`,
        });
        activated = true;
      }
      return view(tx, id);
    });
    if (activated && connection.enforce) await signOutStaff(user.tid, id, user.sub);
    return { connection };
  });
}

/** Registers the route that switches a connection off; it works while the platform's switch is off too. */
function registerConnectionDeactivate(app: FastifyInstance, ctx: SsoAdminContext) {
  const { sql, admins, view, row } = ctx;
  app.post("/v1/admin/sso/connections/:id/deactivate", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const connection = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const c = await row(tx, id);
      if (c.active) {
        await tx`update sso_connections set active = false, updated_at = now() where id = ${id}`;
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "sso.connection_deactivated",
          target: `sso:${id}`,
        });
      }
      return view(tx, id);
    });
    return { connection };
  });
}

/**
 * Registers the connection routes in this order: list, create, change, remove, switch on, switch off. The order is
 * the route inventory's and the API description's.
 */
export function registerConnectionRoutes(app: FastifyInstance, ctx: SsoAdminContext) {
  registerConnectionList(app, ctx);
  registerConnectionCreate(app, ctx);
  registerConnectionChange(app, ctx);
  registerConnectionRemoval(app, ctx);
  registerConnectionActivate(app, ctx);
  registerConnectionDeactivate(app, ctx);
}
