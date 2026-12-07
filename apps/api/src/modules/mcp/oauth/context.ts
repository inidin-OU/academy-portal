/**
 * What every OAuth route group shares: the registrar's dependencies, the issuer's addresses and the helpers that
 * need the database or Redis. Built once per registration, then handed to each group.
 */
import type { FastifyRequest, FastifyReply } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { OAuthScope } from "@academy/contracts";
import { DpopError, verifyProof } from "../../../auth/dpop.js";
import type { Config } from "../../../config.js";
import { ownApiUrls } from "../../../config-host-move.js";
import type { Sql } from "../../../db/client.js";
import type { Mailer } from "../../../mail/mailer.js";
import { disconnector, tokenIssuer } from "./connections.js";

/** What the OAuth routes take from the app. */
export type OAuthDeps = { sql: Sql; redis: Redis; config: Config; mailer: Mailer; siteName: string };

/** A registered client as the routes read it. */
export type ClientRow = { id: string; name: string; redirectUris: string[]; scopes: OAuthScope[]; firstParty: boolean };

function clientLookup(sql: Sql) {
  return async (id: string) => {
    if (!z.uuid().safeParse(id).success) return undefined;
    const [row] = await sql<ClientRow[]>`
      select id, name, redirect_uris, scopes, first_party from oauth_clients where id = ${id}
    `;
    return row;
  };
}

function proofChecker(redis: Redis, config: Config) {
  /** The proof at the token endpoint (no access token yet); null when it is missing or bad. */
  return async (req: { headers: Record<string, string | string[] | undefined> }, jkt?: string) => {
    try {
      return await verifyProof(redis, {
        proof: req.headers.dpop,
        method: "POST",
        url: ownApiUrls(config, "/v1/oauth/token"),
        ...(jkt ? { jkt } : {}),
      });
    } catch (err) {
      if (err instanceof DpopError) return null;
      throw err;
    }
  };
}

/**
 * The deps plus what one registration builds once: the issuer and MCP addresses, the client lookup, token issuing,
 * disconnecting and the DPoP proof check.
 */
export type OAuthContext = OAuthDeps & {
  issuer: string;
  mcpUrl: string;
  client: ReturnType<typeof clientLookup>;
  issue: ReturnType<typeof tokenIssuer>;
  disconnect: ReturnType<typeof disconnector>;
  tokenProof: ReturnType<typeof proofChecker>;
};

/** The shared context of one registration of the OAuth routes. */
export function oauthContext(deps: OAuthDeps): OAuthContext {
  const { sql, redis, config } = deps;
  const issuer = config.cell.apiUrl;
  const mcpUrl = `${issuer}/v1/mcp`;
  return {
    ...deps,
    issuer,
    mcpUrl,
    client: clientLookup(sql),
    issue: tokenIssuer(sql, config),
    disconnect: disconnector(sql),
    tokenProof: proofChecker(redis, config),
  };
}

/** One request to the token endpoint, after its client is known: what each grant works on. */
export type TokenRequest = {
  req: FastifyRequest;
  reply: FastifyReply;
  c: ClientRow;
  b: Record<string, string | undefined>;
};
