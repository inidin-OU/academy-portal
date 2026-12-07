/**
 * Pinning tests for the lock-out guard of modules/sso/routes.ts (assertAdministratorKeepsAWayIn, no_administrator_left)
 * on every path that turns company sign-in only on for an OpenID Connect connection: a change, activation, and
 * proving a domain (with that domain counted in); and for who is signed out, only once the change was stored.
 */
import { expect, it } from "vitest";
import { NO_WAY_IN, domainName, outcome, refused, ssoPinKit } from "./sso-admin-pin-kit.js";

const k = ssoPinKit();
const base = "/v1/admin/sso/connections";
const noWayIn = refused(409, "no_administrator_left", NO_WAY_IN);
const entry = (action: string, id: string, actorId: string, details: Record<string, unknown> = {}) => ({
  action,
  target: `sso:${id}`,
  actorId,
  details,
});

it("turns company sign-in only on by a change only with the acting administrator's own test", async () => {
  const owner = await k.owner();
  const tid = owner.user.tenantId;
  const own = `${owner.slug}.test`;
  const [pending, outside] = [domainName("pending"), domainName("out")];
  const staff = await k.invite(owner, `staff@${own}`);
  const admin = await k.invite(owner, `admin@${own}`, ["org_admin"]);
  const waiting = await k.invite(owner, `wait@${pending}`);
  const outsider = await k.invite(owner, `someone@${outside}`);
  // Administrators outside the domain who don't count: suspended, or from outside the organisation.
  const suspended = await k.invite(owner, `away@${outside}`, ["org_admin"]);
  const external = await k.invite(owner, `guest@${outside}`, ["org_admin"]);
  await k.ctx().services.sql`update users set suspended_at = now() where id = ${suspended}`;
  await k.ctx().services.sql`update users set external = true where id = ${external}`;
  const c = await k.connect(owner.token, { enforce: false });
  await k.prove(owner.token, c.id, own);
  await k.addDomain(owner.token, c.id, pending);
  await k.switchOn(owner.token, c.id);
  const everyone = [staff, admin, waiting, outsider, suspended, external, owner.user.id];
  const before = await k.audits(tid);
  const enforce = async () => outcome(await k.call("PATCH", `${base}/${c.id}`, owner.token, { enforce: true }));

  expect(await enforce()).toEqual(noWayIn);
  // A failed test of their own, or another administrator's test, keeps nobody a way in.
  await k.markTested(tid, c.id, { ok: false, email: `owner@${own}` });
  expect(await enforce()).toEqual(noWayIn);
  await k.markTested(tid, c.id, { ok: true, email: `admin@${own}` });
  expect(await enforce()).toEqual(noWayIn);
  expect(await k.switches(c.id)).toMatchObject({ active: true, enforce: false });
  expect(await k.audits(tid)).toEqual(before);
  expect(await k.revoked(everyone)).toEqual([false, false, false, false, false, false, false]);

  // Their own test counts, whatever the case of the address.
  await k.markTested(tid, c.id, { ok: true, email: `OWNER@${own.toUpperCase()}` });
  const on = await enforce();
  expect(on.status).toBe(200);
  // Everyone with an address in a proven domain is signed out, administrators too; the acting one is kept.
  expect(await k.revoked(everyone)).toEqual([true, true, false, false, false, false, false]);
  expect((await k.audits(tid)).slice(before.length)).toEqual([
    entry("sso.connection_changed", c.id, owner.user.id, { fields: ["enforce"], retest: false }),
  ]);
});

it("lets a change that needs a new test turn it on without the guard; activation then runs it", async () => {
  const owner = await k.owner();
  const tid = owner.user.tenantId;
  const own = `${owner.slug}.test`;
  const staff = await k.invite(owner, `staff@${own}`);
  const c = await k.connect(owner.token, { enforce: false });
  await k.prove(owner.token, c.id, own);
  await k.switchOn(owner.token, c.id);
  const start = (await k.audits(tid)).length;

  const changed = await k.call("PATCH", `${base}/${c.id}`, owner.token, {
    clientSecret: "another-secret-4321",
    enforce: true,
  });
  expect(changed.statusCode, changed.body).toBe(200);
  expect(changed.json().connection).toMatchObject({ active: false, enforce: true, testedAt: null });
  expect(await k.revoked([staff, owner.user.id])).toEqual([false, false]);

  await k.ctx().services.sql`update sso_connections set tested_at = now() where id = ${c.id}`;
  const activate = async () => outcome(await k.call("POST", `${base}/${c.id}/activate`, owner.token));
  expect(await activate()).toEqual(noWayIn);
  expect((await k.switches(c.id))!.active).toBe(false);
  expect(await k.revoked([staff, owner.user.id])).toEqual([false, false]);

  await k.markTested(tid, c.id, { ok: true, email: `owner@${own}` });
  expect((await activate()).status).toBe(200);
  expect(await k.revoked([staff, owner.user.id])).toEqual([true, false]);
  expect((await k.audits(tid)).slice(start)).toEqual([
    entry("sso.connection_changed", c.id, owner.user.id, { fields: ["enforce", "secret"], retest: true }),
    entry("sso.connection_activated", c.id, owner.user.id),
  ]);
});

it("counts the domain being proven in when the connection already applies company sign-in only", async () => {
  const owner = await k.owner();
  const tid = owner.user.tenantId;
  const [first, own] = [domainName(), `${owner.slug}.test`];
  const early = await k.invite(owner, `early@${first}`);
  const staff = await k.invite(owner, `staff@${own}`);
  const c = await k.connect(owner.token);
  await k.prove(owner.token, c.id, first);
  // Switching on with company sign-in only signs the proven domain's people out, after the guard let it.
  await k.switchOn(owner.token, c.id);
  expect(await k.revoked([early, staff, owner.user.id])).toEqual([true, false, false]);

  k.publish(await k.addDomain(owner.token, c.id, own));
  const start = (await k.audits(tid)).length;
  const verify = async () => outcome(await k.call("POST", `${base}/${c.id}/domains/${own}/verify`, owner.token));
  expect(await verify()).toEqual(noWayIn);
  // By name: firm-… before org-….
  expect((await k.domainRows(c.id)).map((d) => [d.domain, d.verified])).toEqual([
    [first, true],
    [own, false],
  ]);
  expect((await k.audits(tid)).length).toBe(start);
  expect(await k.revoked([staff, owner.user.id])).toEqual([false, false]);
  expect(await k.claim(own)).toBeUndefined();

  await k.markTested(tid, c.id, { ok: true, email: `owner@${own}` });
  expect((await verify()).status).toBe(200);
  expect(await k.revoked([staff, owner.user.id])).toEqual([true, false]);
  expect((await k.audits(tid)).slice(start)).toEqual([
    entry("sso.domain_verified", c.id, owner.user.id, { domain: own }),
  ]);
});
