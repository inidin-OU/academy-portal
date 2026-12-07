/**
 * Pinning tests for the email domain routes of modules/sso/routes.ts: the limit of fifty, a domain added twice,
 * proving by DNS, exclusive cross-cell ownership, sign-in discovery and removing the last proven domain.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createSql } from "../src/db/client.js";
import { DomainDirectory } from "../src/cells/domains.js";
import type { SsoConnectionView } from "@academy/contracts";
import {
  DOMAIN_NOT_FOUND,
  DOMAIN_TAKEN,
  NOT_FOUND,
  domainName,
  outcome,
  refused,
  ssoPinKit,
} from "./sso-admin-pin-kit.js";

const k = ssoPinKit();
const base = "/v1/admin/sso/connections";
const domainEntry = (action: string, id: string, actorId: string, domain: string) => ({
  action,
  target: `sso:${id}`,
  actorId,
  details: { domain },
});

describe("adding domains", () => {
  it("holds at most fifty domains on a connection", async () => {
    const owner = await k.owner();
    const c = await k.connect(owner.token);
    const tag = randomBytes(4).toString("hex");
    await k.ctx().services.sql`insert into sso_domains (tenant_id, connection_id, domain, token)
      select ${owner.user.tenantId}::uuid, ${c.id}::uuid, 'bulk-' || g || '-' || ${tag}::text || '.test', md5(g::text)
      from generate_series(1, 49) g`;
    const start = (await k.audits(owner.user.tenantId)).length;
    const fiftieth = domainName("fiftieth");
    await k.addDomain(owner.token, c.id, fiftieth);
    const res = await k.call("POST", `${base}/${c.id}/domains`, owner.token, { domain: domainName("over") });
    expect(outcome(res)).toEqual(refused(409, "too_many_domains", "a connection holds at most 50 domains"));
    expect(await k.domainRows(c.id)).toHaveLength(50);
    expect((await k.audits(owner.user.tenantId)).slice(start)).toEqual([
      domainEntry("sso.domain_added", c.id, owner.user.id, fiftieth),
    ]);
  });

  it("refuses a domain the connection has, in any case", async () => {
    const owner = await k.owner();
    const c = await k.connect(owner.token);
    const domain = domainName();
    await k.addDomain(owner.token, c.id, domain);
    const start = (await k.audits(owner.user.tenantId)).length;
    const res = await k.call("POST", `${base}/${c.id}/domains`, owner.token, { domain: ` ${domain.toUpperCase()} ` });
    expect(outcome(res)).toEqual(refused(409, "domain_exists", "this domain is already on the connection"));
    expect((await k.domainRows(c.id)).map((d) => d.domain)).toEqual([domain]);
    expect(await k.audits(owner.user.tenantId)).toHaveLength(start);
  });
});

describe("proving a domain", () => {
  it("counts a missing name and three lookup failures as no record, fails on others, and joins chunks", async () => {
    const owner = await k.owner();
    const c = await k.connect(owner.token, { enforce: false });
    const domain = domainName();
    const record = await k.addDomain(owner.token, c.id, domain);
    const verify = async (name = domain) =>
      outcome(await k.call("POST", `${base}/${c.id}/domains/${name}/verify`, owner.token));
    expect(await verify(domainName("elsewhere"))).toEqual(refused(404, "not_found", DOMAIN_NOT_FOUND));

    const missing = refused(
      422,
      "dns_record_missing",
      `no TXT record _academy.${domain} with the expected value was found (DNS changes can take a while)`,
    );
    expect(await verify()).toEqual(missing);
    for (const code of ["ENODATA", "ESERVFAIL", "ETIMEOUT"]) {
      k.failDns(record.name, code);
      expect(await verify(), code).toEqual(missing);
    }
    k.failDns(record.name, "ECONNREFUSED");
    expect(await verify()).toEqual({
      status: 500,
      cache: "no-store",
      body: { error: "internal", message: "internal error" },
    });
    k.failDns(record.name, null);
    expect(await k.claim(domain)).toBeUndefined();

    // A long record comes in chunks; they are read as one value.
    k.publish(record, [record.value.slice(0, 20), record.value.slice(20)]);
    const start = (await k.audits(owner.user.tenantId)).length;
    expect((await verify()).status).toBe(200);
    // A repeat also repairs a missing directory entry left by an older second-connection attempt.
    await k.ctx().services.domains.release(domain, owner.user.tenantId, c.id);
    const again = await verify();
    expect((again.body as { connection: SsoConnectionView }).connection.domains[0]!.verifiedAt).not.toBeNull();
    expect((await k.audits(owner.user.tenantId)).slice(start)).toEqual([
      domainEntry("sso.domain_verified", c.id, owner.user.id, domain),
    ]);
    expect(await k.claim(domain)).toEqual({ tenantId: owner.user.tenantId, connectionId: c.id, cellId: k.cell() });
  });

  it("releases a separate control-plane claim if the cell rejects its commit", async () => {
    const owner = await k.owner();
    const c = await k.connect(owner.token);
    const entry = { domain: domainName(), tenantId: owner.user.tenantId, connectionId: c.id, cellId: k.cell() };
    const control = createSql(k.ctx().config.controlDatabaseUrl, { max: 1 });
    const directory = new DomainDirectory(control);
    try {
      await expect(
        directory.withClaim(entry, k.ctx().services.sql, async (tx) => {
          await tx`create temporary table late_failure (
          id int primary key, parent int references late_failure(id) deferrable initially deferred) on commit drop`;
          await tx`insert into late_failure values (1, 2)`;
        }),
      ).rejects.toMatchObject({ code: "23503" });
      expect(await directory.find(entry.domain)).toBeUndefined();
    } finally {
      await control.end();
    }
  });

  it("refuses a domain another organisation proved, and one the organisation's other connection proved", async () => {
    const owner = await k.owner();
    const tid = owner.user.tenantId;
    const [first, second] = [await k.connect(owner.token, { enforce: false }), await k.connect(owner.token)];
    const domain = domainName();
    await k.prove(owner.token, first.id, domain);
    await k.switchOn(owner.token, first.id);
    const discover = () => k.call("GET", `/v1/auth/sso/discover?${new URLSearchParams({ email: `ana@${domain}` })}`);
    expect((await discover()).json().startUrl).toContain(`/v1/auth/sso/${first.id}/start`);

    // Another organisation: the claim fails, nothing changes.
    const other = await k.owner();
    const theirs = await k.connect(other.token);
    k.publishToo(await k.addDomain(other.token, theirs.id, domain));
    const taken = refused(409, "domain_taken", DOMAIN_TAKEN);
    const tried = await k.call("POST", `${base}/${theirs.id}/domains/${domain}/verify`, other.token);
    expect(outcome(tried)).toEqual(taken);
    expect(await k.claim(domain)).toEqual({ tenantId: tid, connectionId: first.id, cellId: k.cell() });

    k.publishToo(await k.addDomain(owner.token, second.id, domain));
    const start = (await k.audits(tid)).length;
    const res = await k.call("POST", `${base}/${second.id}/domains/${domain}/verify`, owner.token);
    expect(outcome(res)).toEqual(taken);
    expect((await k.domainRows(first.id)).map((d) => d.verified)).toEqual([true]);
    expect((await k.domainRows(second.id)).map((d) => d.verified)).toEqual([false]);
    expect(await k.audits(tid)).toHaveLength(start);
    expect(await k.claim(domain)).toEqual({ tenantId: tid, connectionId: first.id, cellId: k.cell() });
    expect((await discover()).json().startUrl).toContain(`/v1/auth/sso/${first.id}/start`);
  });
});

describe("removing a domain", () => {
  it("releases proven domains and switches the connection off with the last proven one", async () => {
    const owner = await k.owner();
    const tid = owner.user.tenantId;
    const c = await k.connect(owner.token, { enforce: false });
    const [one, two, pending] = [domainName("aa"), domainName("bb"), domainName("cc")];
    await k.prove(owner.token, c.id, one);
    await k.prove(owner.token, c.id, two);
    await k.addDomain(owner.token, c.id, pending);
    await k.switchOn(owner.token, c.id);
    const start = (await k.audits(tid)).length;
    const remove = async (domain: string, id = c.id) =>
      outcome(await k.call("DELETE", `${base}/${id}/domains/${domain}`, owner.token));
    const left = async () => ({
      active: (await k.switches(c.id))!.active,
      domains: (await k.domainRows(c.id)).map((d) => d.domain),
      claims: [!!(await k.claim(one)), !!(await k.claim(two))],
    });

    expect(await remove(one, randomUUID())).toEqual(refused(404, "not_found", NOT_FOUND));
    expect(await remove(domainName("unknown"))).toEqual(refused(404, "not_found", DOMAIN_NOT_FOUND));
    expect(await left()).toEqual({ active: true, domains: [one, two, pending], claims: [true, true] });

    const views = [];
    for (const domain of [pending, one, two]) {
      const res = await remove(domain);
      expect({ status: res.status, cache: res.cache }).toEqual({ status: 200, cache: "no-store" });
      views.push(await left());
    }
    expect(views).toEqual([
      { active: true, domains: [one, two], claims: [true, true] },
      { active: true, domains: [two], claims: [false, true] },
      { active: false, domains: [], claims: [false, false] },
    ]);
    // Switching off on the way is not an entry of its own.
    expect((await k.audits(tid)).slice(start)).toEqual([
      domainEntry("sso.domain_removed", c.id, owner.user.id, pending),
      domainEntry("sso.domain_removed", c.id, owner.user.id, one),
      domainEntry("sso.domain_removed", c.id, owner.user.id, two),
    ]);
  });
});
