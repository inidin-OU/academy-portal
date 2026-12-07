/**
 * The authorization endpoint: the agent's request checked and handed to the consent page, and the person's
 * answer turned into a one-time code. Kept apart because it is where a person grants access.
 */
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { AuthorizeRequest } from "@academy/contracts";
import { refuseLmsGuest } from "../../../auth/lms-guests.js";
import { audit } from "../../../compliance/audit.js";
import { withTenant } from "../../../db/client.js";
import { HttpError, parseBody } from "../../../errors.js";
import { refuseAgentsOff } from "../agent-rule.js";
import { ownerOf } from "../pairing.js";
import { hashToken } from "../tokens.js";
import { b64url, CODE_SECONDS, grantable, redirectOk } from "./common.js";
import type { OAuthContext } from "./context.js";

/** GET /v1/oauth/authorize (the agent), then POST /v1/oauth/authorize (the consent page). */
export function registerAuthorize(app: FastifyInstance, { sql, config, issuer, client }: OAuthContext) {
  /**
   * The agent sends the person here. Checks what can be checked without them, then hands over to
   * the consent page in the web app with the same parameters. Errors that can't go back to the
   * agent (unknown client, foreign redirect) are shown instead of redirecting anywhere, and so are
   * an agent's malformed requests: only the platform's own app gets its errors at its redirect.
   */
  app.get("/v1/oauth/authorize", async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    const c = q.client_id ? await client(q.client_id) : undefined;
    if (c?.firstParty) {
      return reply
        .status(400)
        .header("cache-control", "no-store")
        .type("text/plain; charset=utf-8")
        .send("The learning app connects only by pairing: in the portal, My account → My devices → Connect a device.");
    }
    if (!c || !q.redirect_uri || !redirectOk(c, q.redirect_uri)) {
      return reply
        .status(400)
        .type("text/plain; charset=utf-8")
        .send("Unknown client or redirect URI. Remove the connection in your AI agent and add it again.");
    }
    const back = (error: string) => {
      // Only the platform's own app has redirect addresses the platform set (and verified app links).
      // An agent registers any https address itself, so before the person was asked its errors are shown
      // here, not sent there (RFC 9700 §4.11.2: no open redirect through the authorization endpoint).
      if (!c.firstParty) {
        return reply
          .status(400)
          .header("cache-control", "no-store")
          .type("text/plain; charset=utf-8")
          .send(
            `This sign-in request can't be used (${error}). Remove the connection in your AI agent and add it again.`,
          );
      }
      const u = new URL(q.redirect_uri!);
      u.searchParams.set("error", error);
      if (q.state) u.searchParams.set("state", q.state);
      u.searchParams.set("iss", issuer);
      return reply.redirect(u.toString());
    };
    if (q.response_type !== "code") return back("unsupported_response_type");
    if (!q.code_challenge || q.code_challenge_method !== "S256") return back("invalid_request");
    if (!grantable(c.scopes, q.scope).length) return back("invalid_scope");
    const consent = new URL(`${config.webUrl}/oauth/consent`);
    for (const k of ["client_id", "redirect_uri", "state", "code_challenge", "scope", "resource"])
      if (q[k]) consent.searchParams.set(k, q[k]!);
    return reply.redirect(consent.toString());
  });

  /** The person agreed on the consent page (signed in): a one-time code for the agent. */
  app.post("/v1/oauth/authorize", { preHandler: [app.authenticateAccount] }, async (req) => {
    const body = parseBody(AuthorizeRequest, req.body);
    const user = req.user;
    const owner = ownerOf(user);
    if (!owner) throw new HttpError(403, "no_organisation", "switch to an organisation first");
    if (body.allow) await refuseLmsGuest(sql, user, "connect an agent").then(() => refuseAgentsOff(sql, user));
    const c = await client(body.clientId);
    if (!c || !redirectOk(c, body.redirectUri))
      throw new HttpError(400, "invalid_client", "unknown client or redirect URI");
    const back = new URL(body.redirectUri);
    if (body.state) back.searchParams.set("state", body.state);
    back.searchParams.set("iss", issuer);
    if (!body.allow) {
      back.searchParams.set("error", "access_denied");
      return { redirect: back.toString() };
    }
    const scopes = grantable(c.scopes, body.scope);
    if (!scopes.length) {
      back.searchParams.set("error", "invalid_scope");
      return { redirect: back.toString() };
    }
    const code = b64url(randomBytes(32));
    if (owner.kind === "account") {
      // Only an account of no organisation connects as itself; an organisation's account connects in it.
      const [inserted] = await sql<{ codeHash: string }[]>`
        insert into oauth_codes (code_hash, account_id, client_id, redirect_uri, code_challenge, expires_at, scopes)
        select ${hashToken(code)}, a.id, ${c.id}, ${body.redirectUri}, ${body.codeChallenge}, now() + make_interval(secs => ${CODE_SECONDS}), ${scopes}
        from accounts a where a.id = ${owner.accountId} and a.tenant_id is null
        returning code_hash
      `;
      if (!inserted) throw new HttpError(403, "no_organisation", "switch to an organisation first");
    } else {
      await withTenant(sql, { tenantId: owner.tenantId }, async (tx) => {
        await tx`
          insert into oauth_codes (code_hash, tenant_id, user_id, client_id, redirect_uri, code_challenge, expires_at, scopes)
          values (${hashToken(code)}, ${owner.tenantId}, ${owner.userId}, ${c.id}, ${body.redirectUri}, ${body.codeChallenge}, now() + make_interval(secs => ${CODE_SECONDS}), ${scopes})
        `;
        await audit(tx, {
          tenantId: owner.tenantId,
          actorId: owner.userId,
          action: "oauth.authorized",
          target: `oauth_client:${c.id}`,
          details: { name: c.name, scopes },
        });
      });
    }
    back.searchParams.set("code", code);
    return { redirect: back.toString() };
  });
}
