/**
 * The Google Workspace directory of a sign-in connection (teams from groups): setting and removing the service
 * account that reads the groups. Both work while the platform's switch for company sign-in is off.
 */
import type { FastifyInstance } from "fastify";
import { GoogleDirectoryRequest } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { F_DIRECTORY } from "./repo.js";
import { IdParams, type SsoAdminContext } from "./admin-context.js";

type ServiceAccountKey = { client_email?: unknown; private_key?: unknown; type?: unknown };

/** The uploaded JSON key file, refused unless it holds the service account's address and private key. */
function parseServiceAccountKey(file: string): ServiceAccountKey {
  let key: ServiceAccountKey;
  try {
    key = JSON.parse(file) as typeof key;
  } catch {
    throw new HttpError(400, "invalid_key", "upload the service account's JSON key file");
  }
  if (
    typeof key.client_email !== "string" ||
    typeof key.private_key !== "string" ||
    !key.private_key.includes("PRIVATE KEY")
  ) {
    throw new HttpError(400, "invalid_key", "upload the service account's JSON key file");
  }
  return key;
}

/**
 * Registers the directory routes in this order: set, remove. The key file is checked before the connection is
 * read.
 */
export function registerDirectoryRoutes(app: FastifyInstance, ctx: SsoAdminContext) {
  const { sql, keyring, admins, view, row } = ctx;
  /** A service account with domain-wide delegation and the Workspace administrator to read as; the key is sealed. */
  app.put("/v1/admin/sso/connections/:id/directory", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(GoogleDirectoryRequest, req.body);
    const key = parseServiceAccountKey(body.key);
    const user = req.user;
    const connection = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const c = await row(tx, id);
      if (c.provider !== "google")
        throw new HttpError(400, "not_google", "only a Google Workspace sign-in reads groups with a service account");
      const sealed = await keyring.encrypt(
        tx,
        user.tid,
        F_DIRECTORY,
        JSON.stringify({ client_email: key.client_email, private_key: key.private_key }),
      );
      await tx`
        update sso_connections set directory_key = ${sealed}, directory_account = ${key.client_email as string}, directory_admin = ${body.admin.toLowerCase()}, updated_at = now()
        where id = ${id}
      `;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "sso.directory_set",
        target: `sso:${id}`,
        details: { serviceAccount: key.client_email },
      });
      return view(tx, id);
    });
    return { connection };
  });

  app.delete("/v1/admin/sso/connections/:id/directory", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const connection = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await row(tx, id);
      await tx`update sso_connections set directory_key = null, directory_account = null, directory_admin = null, updated_at = now() where id = ${id}`;
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "sso.directory_removed", target: `sso:${id}` });
      return view(tx, id);
    });
    return { connection };
  });
}
