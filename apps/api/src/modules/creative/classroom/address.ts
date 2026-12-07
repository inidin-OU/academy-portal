/**
 * The postal address in a person's profile: sealed at rest, read by the trainers of their class to send
 * a kit, and every such read listed for the person.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { PostalAddress } from "@academy/contracts";
import { accountIdOf } from "../../../auth/accounts.js";
import type { Sql } from "../../../db/client.js";
import { forbidden, parseBody } from "../../../errors.js";
import type { ClassroomContext } from "./shared.js";

async function me(sql: Sql, req: FastifyRequest) {
  const accountId = await accountIdOf(sql, req.user);
  if (!accountId) throw forbidden();
  return accountId;
}

export function registerAddress(app: FastifyInstance, { sql, seal, unseal }: ClassroomContext) {
  app.get("/v1/me/address", { preHandler: [app.authenticateAccount] }, async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const accountId = await me(sql, req);
    const [row] = await sql<
      { sealed: string; updatedAt: Date }[]
    >`select sealed, updated_at from account_addresses where account_id = ${accountId}`;
    return { address: row ? unseal(row.sealed) : null, updatedAt: row?.updatedAt.toISOString() ?? null };
  });
  app.put("/v1/me/address", { preHandler: [app.authenticateAccount] }, async (req) => {
    const accountId = await me(sql, req);
    const address = parseBody(PostalAddress, req.body);
    await sql`insert into account_addresses (account_id, sealed) values (${accountId}, ${seal(address)})
      on conflict (account_id) do update set sealed = excluded.sealed, updated_at = now()`;
    return { address };
  });
  app.delete("/v1/me/address", { preHandler: [app.authenticateAccount] }, async (req) => {
    const accountId = await me(sql, req);
    await sql`delete from account_addresses where account_id = ${accountId}`;
    return { ok: true };
  });
  /** Who read my address, and when. */
  app.get("/v1/me/address/reads", { preHandler: [app.authenticateAccount] }, async (req) => {
    const accountId = await me(sql, req);
    const rows = await sql<{ at: Date; purpose: string; organisation: string | null; reader: string | null }[]>`
      select r.created_at as at, r.purpose, t.name as organisation, u.name as reader
      from account_address_reads r left join tenants t on t.id = r.tenant_id left join users u on u.id = r.reader_user_id
      where r.account_id = ${accountId} order by r.created_at desc limit 100`;
    return { reads: rows.map((r) => ({ ...r, at: r.at.toISOString() })) };
  });
}
