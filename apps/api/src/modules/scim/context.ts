/**
 * The context the SCIM route parts share, built once per registration: the bearer-token check that decides the
 * organisation, the issuer's roles it records, and the wrapper that turns errors into SCIM errors.
 */
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { Role } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import { contractEnded, contractEndedMessage } from "../organisation/contract-end.js";
import { ERROR, hash, ScimError, send } from "./shared.js";

export interface ScimDeps {
  sql: Sql;
  redis: Redis;
  identities: IdentityDirectory;
  cellId: string;
  apiUrl: string;
}

type ScimHandler = (tenantId: string, req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

export interface ScimContext {
  sql: Sql;
  redis: Redis;
  identities: IdentityDirectory;
  cellId: string;
  /** The SCIM base URL resources point to (`<api>/scim/v2`). */
  base: string;
  /** The roles of the person who made the request's token, recorded by the token check. */
  issuers: WeakMap<FastifyRequest, { roles: Role[] }>;
  /** Runs a SCIM handler: authenticated, in the organisation, with SCIM-shaped errors. */
  handle: (fn: ScimHandler) => (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
}

/** What every SCIM route uses: the token check, the issuer per request, the error wrapper; built once per registration. */
export function scimContext({ sql, redis, identities, cellId, apiUrl }: ScimDeps): ScimContext {
  const base = `${apiUrl}/scim/v2`;

  /**
   * The roles, today, of the person who made the request's token: a token never does more than they
   * may, so people with a privileged role (global administrator, accounting, HR) stay a global
   * administrator's, as on the direct routes (mayChangeRoles).
   */
  const issuers = new WeakMap<FastifyRequest, { roles: Role[] }>();

  /** The organisation behind the token, or a SCIM 401. */
  async function tenantOf(req: FastifyRequest): Promise<string> {
    const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
    const [row] = token
      ? await sql<{ id: string; tenantId: string; lastUsedAt: Date | null; issuerRoles: Role[] | null }[]>`
      select t.id, t.tenant_id, t.last_used_at, u.roles as issuer_roles from scim_tokens t
      left join users u on u.id = t.created_by and u.tenant_id = t.tenant_id and u.erased_at is null and u.suspended_at is null
      where t.token_hash = ${hash(token)} and t.revoked_at is null
    `
      : [];
    if (!row) throw new ScimError(401, "missing or invalid token");
    if (await contractEnded(sql, row.tenantId)) throw new ScimError(403, contractEndedMessage);
    if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000)
      await sql`update scim_tokens set last_used_at = now() where id = ${row.id}`;
    issuers.set(req, { roles: row.issuerRoles ?? [] });
    return row.tenantId;
  }

  const handle = (fn: ScimHandler) => async (req: FastifyRequest, reply: FastifyReply) => {
    try {
      return await fn(await tenantOf(req), req, reply);
    } catch (err) {
      if (err instanceof ScimError)
        return send(reply, err.status, {
          schemas: [ERROR],
          status: String(err.status),
          detail: err.message,
          ...(err.scimType ? { scimType: err.scimType } : {}),
        });
      if (err instanceof HttpError)
        return send(reply, err.statusCode, { schemas: [ERROR], status: String(err.statusCode), detail: err.message });
      if (err instanceof z.ZodError)
        return send(reply, 400, {
          schemas: [ERROR],
          status: "400",
          detail: "invalid request",
          scimType: "invalidValue",
        });
      throw err;
    }
  };

  return { sql, redis, identities, cellId, base, issuers, handle };
}
