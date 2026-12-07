/**
 * Dynamic client registration (RFC 7591) and the consent page's look at a registered client: where an agent
 * becomes a client, and how the person sees who asks.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { OAUTH_SCOPES, type OAuthClientView } from "@academy/contracts";
import { limit } from "../../../auth/ratelimit.js";
import { notFound } from "../../../errors.js";
import { reservedClientName } from "../client-names.js";
import { grantable, oauthError, scopeString } from "./common.js";
import type { OAuthContext } from "./context.js";

/** https, or http only to this computer (desktop and command-line agents listen there). */
function allowedRedirect(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

const RegisterRequest = z.object({
  redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
  client_name: z.string().trim().min(1).max(120).optional(),
  token_endpoint_auth_method: z.string().optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
});

/** POST /v1/oauth/register, then GET /v1/oauth/clients/:id. */
export function registerClients(app: FastifyInstance, { sql, redis, client }: OAuthContext) {
  app.post("/v1/oauth/register", async (req, reply) => {
    await limit(redis, `oauth-register:${req.ip}`, 20, 3600);
    const parsed = RegisterRequest.safeParse(req.body);
    if (!parsed.success) return oauthError(reply, 400, "invalid_client_metadata", "redirect_uris are required");
    const body = parsed.data;
    if (!body.redirect_uris.every(allowedRedirect))
      return oauthError(reply, 400, "invalid_redirect_uri", "redirect URIs must use https, or http to localhost");
    if (body.client_name && reservedClientName(body.client_name))
      return oauthError(
        reply,
        400,
        "invalid_client_metadata",
        "this client name is reserved for the platform's own app; choose another",
      );
    if (body.token_endpoint_auth_method && body.token_endpoint_auth_method !== "none")
      return oauthError(
        reply,
        400,
        "invalid_client_metadata",
        "only public clients (token_endpoint_auth_method none) are supported",
      );
    const [client] = await sql<{ id: string; createdAt: Date }[]>`
      insert into oauth_clients (name, redirect_uris) values (${body.client_name ?? "AI agent"}, ${body.redirect_uris}) returning id, created_at
    `;
    return reply
      .status(201)
      .header("cache-control", "no-store")
      .send({
        client_id: client!.id,
        client_id_issued_at: Math.floor(client!.createdAt.getTime() / 1000),
        client_name: body.client_name ?? "AI agent",
        redirect_uris: body.redirect_uris,
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        scope: scopeString(OAUTH_SCOPES),
      });
  });

  /** For the consent page, which is signed in (ADR 0337): who asks, and where the answer goes. */
  app.get(
    "/v1/oauth/clients/:id",
    { preHandler: [app.authenticateAccount] },
    async (req): Promise<{ client: OAuthClientView }> => {
      const { id } = req.params as { id: string };
      const { scope } = (req.query ?? {}) as { scope?: string };
      const c = await client(id);
      // The learning app is never asked for on the consent page: it pairs (ADR 0387).
      if (!c || c.firstParty) throw notFound("client");
      const hosts = [...new Set(c.redirectUris.map((u) => new URL(u).host))];
      return {
        client: {
          id: c.id,
          name: c.name,
          redirectHosts: hosts,
          scopes: grantable(c.scopes, scope),
          firstParty: c.firstParty,
        },
      };
    },
  );
}
