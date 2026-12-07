/** The start of OrangeHRM's sign-in: the address where an administrator allows access to the HR system. */
import type { FastifyInstance } from "fastify";
import { withTenant } from "../../../db/client.js";
import { notFound } from "../../../errors.js";
import { F_HR_CREDENTIALS, type HrCredentials } from "../../../hr/sync.js";
import { orangeAuthorizeUrl, pkce } from "../../../hr/orangehrm.js";
import type { HrRouteContext, Row } from "./context.js";

/** Registers the route that starts the OrangeHRM authorisation and keeps its state for the callback. */
export function registerOAuthStart(app: FastifyInstance, ctx: HrRouteContext) {
  const { deps, sql, keyring, admins, oauthRedirect } = ctx;
  /** OrangeHRM (ADR 0060): where the administrator allows access once; the state lives ten minutes. */
  app.post("/v1/admin/hr/oauth/start", admins, async (req) => {
    const row = await withTenant(
      sql,
      { tenantId: req.user.tid },
      async (tx) => (await tx<Row[]>`select * from hr_connections`)[0],
    );
    if (!row || row.kind !== "orangehrm" || !row.baseUrl) throw notFound("OrangeHRM connection");
    const creds = await withTenant(sql, { tenantId: req.user.tid }, (tx) =>
      keyring.openJson<HrCredentials>(tx, req.user.tid, F_HR_CREDENTIALS, JSON.parse(row.credentials)),
    );
    const { verifier, challenge, state } = pkce();
    await deps.redis.set(
      `hr-oauth:${state}`,
      JSON.stringify({
        tenantId: req.user.tid,
        userId: req.user.sub,
        connectionId: row.id,
        revision: row.revision,
        verifier,
      }),
      "EX",
      600,
    );
    return { url: orangeAuthorizeUrl(row.baseUrl, creds.clientId, oauthRedirect, state, challenge) };
  });
}
