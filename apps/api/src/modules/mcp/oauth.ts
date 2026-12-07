/** The MCP OAuth server's entry: registers its route groups in order (see oauthRoutes below). */
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { Mailer } from "../../mail/mailer.js";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import { registerAgents } from "./oauth/agents.js";
import { registerAuthorize } from "./oauth/authorize.js";
import { oauthContext } from "./oauth/context.js";
import { registerAppLinks, registerMetadata } from "./oauth/metadata.js";
import { registerClients } from "./oauth/registration.js";
import { registerRevoke } from "./oauth/revoke.js";
import { registerToken } from "./oauth/token.js";

/**
 * OAuth 2.1 for people's own AI agents (MCP clients such as Claude or ChatGPT), as the MCP
 * authorization spec asks: metadata (RFC 8414, RFC 9728), dynamic client registration
 * (RFC 7591), authorization code with PKCE (S256 only), refresh tokens that rotate. The consent
 * page is in the web app; it signs the person in as usual and asks here for the code.
 *
 * Access tokens are ordinary access tokens tied to the agent, so the MCP endpoint checks them as
 * it checks personal ones, with the person's current role.
 *
 * The route groups live in ./oauth/ and share one context, built here once per registration.
 */
export async function oauthRoutes(
  app: FastifyInstance,
  {
    sql,
    redis,
    config,
    mailer,
    siteName,
  }: { sql: Sql; redis: Redis; config: Config; mailer: Mailer; siteName: string },
) {
  // Token requests come form-encoded.
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(String(body))));
  });

  const ctx = oauthContext({ sql, redis, config, mailer, siteName });

  registerMetadata(app, ctx);
  // ── Registration ──────────────────────────────────────────────────────────
  registerClients(app, ctx);
  // ── Authorization ─────────────────────────────────────────────────────────
  registerAuthorize(app, ctx);
  // ── The learning app's verified app links ─────────────────────────────────
  registerAppLinks(app, ctx);
  // ── Tokens ────────────────────────────────────────────────────────────────
  registerToken(app, ctx);
  registerRevoke(app, ctx);
  // ── My connected agents ───────────────────────────────────────────────────
  registerAgents(app, ctx);
}

/** What the MCP endpoint answers without a valid token: where agents learn how to sign in. */
export const resourceMetadataUrl = (config: Config) =>
  `${config.cell.apiUrl}/.well-known/oauth-protected-resource/v1/mcp`;
