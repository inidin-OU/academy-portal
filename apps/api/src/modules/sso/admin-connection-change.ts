/**
 * Changing a sign-in connection: a SAML connection through its metadata and signing key, an OpenID Connect one
 * through its directory, issuer, client and secret. Its own part because the two kinds check different things.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { UpdateSsoConnectionRequest, type SsoConnectionView } from "@academy/contracts";
import { isUniqueViolation, withTenant, type Tx } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { importSamlMetadata, newSamlKey, type SamlSettings } from "../../auth/saml.js";
import { audit } from "../../compliance/audit.js";
import { F_SECRET, microsoftIssuer, secretHint, type ConnectionRow } from "./repo.js";
import { IdParams, type SsoAdminContext } from "./admin-context.js";

/** One change inside the transaction: the connection row is locked, the body checked. */
type Change = {
  ctx: SsoAdminContext;
  tx: Tx;
  c: ConnectionRow;
  id: string;
  body: UpdateSsoConnectionRequest;
  user: FastifyRequest["user"];
};

/**
 * What a change leaves for after the commit: whether it switched "company sign-in only" on, and the domains a new
 * issuer has to prove again (their claims are released).
 */
type Changed = { connection: SsoConnectionView; enforced: boolean; unproven: string[] };

/** A SAML connection takes no OpenID Connect credentials. */
function refuseOidcCredentials(body: UpdateSsoConnectionRequest) {
  if (
    body.clientId !== undefined ||
    body.clientSecret !== undefined ||
    body.issuer !== undefined ||
    body.directoryId !== undefined ||
    body.secretExpiresAt !== undefined
  ) {
    throw new HttpError(
      400,
      "saml_settings_invalid",
      "SAML credentials are managed through metadata and signing-key rotation",
    );
  }
}

/** The SAML settings after the change: new metadata, attributes and signing certificate where given. */
function samlSettings(
  c: ConnectionRow,
  body: UpdateSsoConnectionRequest,
  imported: ReturnType<typeof importSamlMetadata> | null,
  signing: Awaited<ReturnType<typeof newSamlKey>> | null,
): SamlSettings {
  return {
    ...c.samlConfig!,
    ...(imported
      ? {
          entryPoint: imported.entryPoint,
          certificates: imported.certificates,
          metadataValidUntil: imported.metadataValidUntil,
        }
      : {}),
    emailAttribute: body.samlEmailAttribute ?? c.samlConfig!.emailAttribute,
    nameAttribute: body.samlNameAttribute ?? c.samlConfig!.nameAttribute,
    ...(signing ? { spCertificate: signing.certificate } : {}),
  };
}

/** Changes a SAML connection; a changed setting has to be tested again. */
async function patchSaml({ ctx, tx, c, id, body, user }: Change): Promise<Changed> {
  const { sql, config, keyring, view, assertAdministratorKeepsAWayIn } = ctx;
  refuseOidcCredentials(body);
  const imported = body.samlMetadata ? importSamlMetadata(body.samlMetadata, config.ssoAllowHttp) : null;
  if (imported && imported.issuer !== c.issuer)
    throw new HttpError(409, "saml_issuer_changed", "create a new connection for a different identity provider");
  const signing = body.rotateSamlKey ? await newSamlKey(sql) : null;
  const samlConfig = samlSettings(c, body, imported, signing);
  const retest = JSON.stringify(samlConfig) !== JSON.stringify(c.samlConfig);
  const enforced = c.active && !retest && !c.enforce && body.enforce === true;
  if (enforced) await assertAdministratorKeepsAWayIn(tx, user.tid, id, user);
  await tx`update sso_connections set name = ${body.name ?? c.name}, saml_config = ${tx.json(samlConfig)},
            client_secret = ${signing ? await keyring.encrypt(tx, user.tid, F_SECRET, signing.privateKey) : c.clientSecret},
            auto_join = ${body.autoJoin ?? c.autoJoin}, default_roles = ${tx.array(body.defaultRoles ?? c.defaultRoles)},
            enforce = ${body.enforce ?? c.enforce}, active = ${retest ? false : c.active}, tested_at = ${retest ? null : c.testedAt}, updated_at = now()
            where id = ${id}`;
  await audit(tx, {
    tenantId: user.tid,
    actorId: user.sub,
    action: "sso.connection_changed",
    target: `sso:${id}`,
    details: { fields: Object.keys(body), retest },
  });
  return { connection: await view(tx, id), enforced, unproven: [] };
}

/** The issuer after the change: a Microsoft directory or an OpenID Connect issuer where given. */
function oidcIssuer(c: ConnectionRow, body: UpdateSsoConnectionRequest) {
  return c.provider === "microsoft" && body.directoryId
    ? microsoftIssuer(body.directoryId)
    : c.provider === "oidc" && body.issuer
      ? body.issuer
      : c.issuer;
}

/** Writes an OpenID Connect connection's change; a new secret or expiry date starts the expiry reminder anew. */
async function storeOidc(
  { tx, c, id, body }: Change,
  { issuer, secret, retest }: { issuer: string; secret: string; retest: boolean },
) {
  await tx`
          update sso_connections set
            name = ${body.name ?? c.name}, issuer = ${issuer}, client_id = ${body.clientId ?? c.clientId},
            client_secret = ${secret}, secret_hint = ${body.clientSecret ? secretHint(body.clientSecret) : c.secretHint},
            secret_expires_at = case when ${body.secretExpiresAt !== undefined} then ${body.secretExpiresAt ?? null}::date else secret_expires_at end,
            expiry_reminded_at = ${body.clientSecret || body.secretExpiresAt !== undefined ? null : c.expiryRemindedAt},
            auto_join = ${body.autoJoin ?? c.autoJoin}, default_roles = ${tx.array(body.defaultRoles ?? c.defaultRoles)},
            enforce = ${body.enforce ?? c.enforce},
            active = ${retest ? false : c.active}, tested_at = ${retest ? null : c.testedAt}, updated_at = now()
          where id = ${id}
        `;
}

/** Changes an OpenID Connect connection (Microsoft Entra, Google Workspace or another provider). */
async function patchOidc(change: Change): Promise<Changed> {
  const { ctx, tx, c, id, body, user } = change;
  const { keyring, view, assertAdministratorKeepsAWayIn } = ctx;
  if (body.samlMetadata || body.samlEmailAttribute || body.samlNameAttribute || body.rotateSamlKey)
    throw new HttpError(400, "saml_settings_invalid", "this is not a SAML connection");
  const issuer = oidcIssuer(c, body);
  const secret = body.clientSecret ? await keyring.encrypt(tx, user.tid, F_SECRET, body.clientSecret) : c.clientSecret;
  // A different directory, issuer, client or secret has to prove itself again.
  const retest =
    issuer !== c.issuer ||
    (body.clientId !== undefined && body.clientId !== c.clientId) ||
    body.clientSecret !== undefined;
  const enforced = c.active && !retest && !c.enforce && body.enforce === true;
  if (enforced) await assertAdministratorKeepsAWayIn(tx, user.tid, id, user);
  let unproven: string[] = [];
  // A proven domain vouches for the identities one directory issues, not for any directory the
  // connection is pointed at later: a new issuer proves its domains again, with a new token,
  // so the old DNS record doesn't carry over.
  if (issuer !== c.issuer) {
    const reset = await tx<{ domain: string }[]>`
            update sso_domains set verified_at = null, token = replace(gen_random_uuid()::text, '-', '')
            where connection_id = ${id} and verified_at is not null returning domain
          `;
    unproven = reset.map((d) => d.domain);
  }
  await storeOidc(change, { issuer, secret, retest });
  await audit(tx, {
    tenantId: user.tid,
    actorId: user.sub,
    action: "sso.connection_changed",
    target: `sso:${id}`,
    details: {
      fields: Object.keys(body)
        .filter((k) => k !== "clientSecret")
        .concat(body.clientSecret ? ["secret"] : []),
      retest,
      ...(unproven.length ? { domainsToProveAgain: unproven } : {}),
    },
  });
  return { connection: await view(tx, id), enforced, unproven };
}

/**
 * Registers the route that changes a connection. After the commit, the claims of domains to prove again are
 * released and, where "company sign-in only" was switched on, staff are signed out (the acting administrator kept).
 */
export function registerConnectionChange(app: FastifyInstance, ctx: SsoAdminContext) {
  const { sql, domains, admins, requireEnabled, signOutStaff, row } = ctx;
  app.patch("/v1/admin/sso/connections/:id", admins, async (req) => {
    await requireEnabled();
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateSsoConnectionRequest, req.body);
    const user = req.user;
    try {
      const { connection, enforced, unproven } = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
        const c = await row(tx, id);
        const change: Change = { ctx, tx, c, id, body, user };
        return c.provider === "saml" ? patchSaml(change) : patchOidc(change);
      });
      for (const domain of unproven) await domains.release(domain, user.tid, id);
      if (enforced) await signOutStaff(user.tid, id, user.sub);
      return { connection };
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
