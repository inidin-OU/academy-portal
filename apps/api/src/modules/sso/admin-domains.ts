/**
 * The email domains a sign-in connection signs in: adding one, proving it with a DNS TXT record (which claims it
 * for this organisation across cells) and removing it.
 */
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AddSsoDomainRequest, EmailDomain } from "@academy/contracts";
import { domainTaken } from "../../cells/domains.js";
import { isUniqueViolation, withTenant } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import type { TxtResolver } from "../../services.js";
import { txtName, txtValue, type DomainRow } from "./repo.js";
import { IdParams, type SsoAdminContext } from "./admin-context.js";

const DomainParams = z.object({ id: z.uuid(), domain: EmailDomain });
const MAX_DOMAINS = 50;

/** Registers the route that adds a domain to prove, at most fifty per connection. */
function registerDomainAdd(app: FastifyInstance, ctx: SsoAdminContext) {
  const { sql, admins, requireEnabled, view, row } = ctx;
  app.post("/v1/admin/sso/connections/:id/domains", admins, async (req, reply) => {
    await requireEnabled();
    const { id } = IdParams.parse(req.params);
    const { domain } = parseBody(AddSsoDomainRequest, req.body);
    const user = req.user;
    try {
      const connection = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
        await row(tx, id);
        const [held] = await tx<
          { count: number }[]
        >`select count(*)::int as count from sso_domains where connection_id = ${id}`;
        if (held!.count >= MAX_DOMAINS)
          throw new HttpError(409, "too_many_domains", `a connection holds at most ${MAX_DOMAINS} domains`);
        await tx`
          insert into sso_domains (tenant_id, connection_id, domain, token)
          values (${user.tid}, ${id}, ${domain}, ${randomBytes(16).toString("hex")})
        `;
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "sso.domain_added",
          target: `sso:${id}`,
          details: { domain },
        });
        return view(tx, id);
      });
      return reply.status(201).send({ connection });
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "domain_exists", "this domain is already on the connection");
      throw err;
    }
  });
}

/**
 * Registers the route that proves a domain: the DNS record first, then the claim across cells, then the lock-out
 * guard and the change in one transaction. Staff are signed out after the commit when the connection is on with
 * "company sign-in only".
 */
function registerDomainVerify(app: FastifyInstance, ctx: SsoAdminContext) {
  const { sql, directory, domains, dns, admins, requireEnabled, signOutStaff, view, assertAdministratorKeepsAWayIn } =
    ctx;
  app.post("/v1/admin/sso/connections/:id/domains/:domain/verify", admins, async (req) => {
    await requireEnabled();
    const { id, domain } = DomainParams.parse(req.params);
    const user = req.user;
    const pending = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [d] = await tx<DomainRow[]>`select * from sso_domains where connection_id = ${id} and domain = ${domain}`;
      if (!d) throw notFound("domain");
      return d;
    });
    if (!pending.verifiedAt) {
      if (!(await hasRecord(dns, txtName(domain), txtValue(pending.token)))) {
        throw new HttpError(
          422,
          "dns_record_missing",
          `no TXT record ${txtName(domain)} with the expected value was found (DNS changes can take a while)`,
        );
      }
    }
    const entry = { domain, tenantId: user.tid, connectionId: id, cellId: directory.self.id };
    let changed;
    try {
      changed = await domains.withClaim(entry, sql, async (tx) => {
        const on = await ctx.row(tx, id);
        const [current] = await tx<DomainRow[]>`select * from sso_domains where id = ${pending.id} for update`;
        if (!current || current.token !== pending.token) throw notFound("domain proof");
        if (current.verifiedAt) return false;
        if (on.active && on.enforce) await assertAdministratorKeepsAWayIn(tx, user.tid, id, user, domain);
        await tx`update sso_domains set verified_at = now() where id = ${pending.id}`;
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "sso.domain_verified",
          target: `sso:${id}`,
          details: { domain },
        });
        return true;
      });
    } catch (err) {
      if (
        isUniqueViolation(err) &&
        (err as { constraint_name?: string }).constraint_name === "sso_domains_verified_idx"
      )
        throw domainTaken();
      throw err;
    }
    const connection = await withTenant(sql, { tenantId: user.tid }, (tx) => view(tx, id));
    if (changed && connection.active && connection.enforce) await signOutStaff(user.tid, id, user.sub);
    return { connection };
  });
}

/** Administrators can remove domains while company sign-in is off. A proven domain is released after commit. */
function registerDomainRemoval(app: FastifyInstance, ctx: SsoAdminContext) {
  const { sql, domains, admins, view, row } = ctx;
  app.delete("/v1/admin/sso/connections/:id/domains/:domain", admins, async (req) => {
    const { id, domain } = DomainParams.parse(req.params);
    const user = req.user;
    const { removed, connection } = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const c = await row(tx, id);
      const [d] = await tx<
        DomainRow[]
      >`delete from sso_domains where connection_id = ${id} and domain = ${domain} returning *`;
      if (!d) throw notFound("domain");
      // Without a proven domain nobody can sign in through the connection any more.
      const [left] =
        await tx`select 1 from sso_domains where connection_id = ${id} and verified_at is not null limit 1`;
      if (!left && c.active) await tx`update sso_connections set active = false, updated_at = now() where id = ${id}`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "sso.domain_removed",
        target: `sso:${id}`,
        details: { domain },
      });
      return { removed: d, connection: await view(tx, id) };
    });
    if (removed.verifiedAt) await domains.release(domain, user.tid, id);
    return { connection };
  });
}

/** Registers the domain routes in this order: add, prove, remove. */
export function registerDomainRoutes(app: FastifyInstance, ctx: SsoAdminContext) {
  registerDomainAdd(app, ctx);
  registerDomainVerify(app, ctx);
  registerDomainRemoval(app, ctx);
}

/** Whether the TXT records at `name` include `value` (a missing name counts as no record). */
async function hasRecord(dns: TxtResolver, name: string, value: string): Promise<boolean> {
  try {
    return (await dns.resolveTxt(name)).some((chunks) => chunks.join("") === value);
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "ENOTFOUND" || code === "ENODATA" || code === "ESERVFAIL" || code === "ETIMEOUT") return false;
    throw err;
  }
}
