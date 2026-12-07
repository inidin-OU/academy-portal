/**
 * Pinning tests for the platform's switch for company sign-in in modules/sso/routes.ts: the five routes that set
 * up or prove refuse before they read the request at all, and the six that read, switch off, remove or handle the
 * Google directory go on while it is off.
 */
import { beforeAll, expect, it } from "vitest";
import type { SsoConnectionView } from "@academy/contracts";
import {
  DISABLED,
  domainName,
  outcome,
  refused,
  serviceAccountKey,
  ssoPinKit,
  type Owner,
} from "./sso-admin-pin-kit.js";

const k = ssoPinKit();
const base = "/v1/admin/sso/connections";
const off = refused(403, "org_sign_in_disabled", DISABLED);
const invalid = (message: string | RegExp) => ({
  status: 400,
  cache: "no-store",
  body: { error: "validation_failed", message: typeof message === "string" ? message : expect.stringMatching(message) },
});
/** A request the first five routes refuse while the switch is off, whatever it holds. */
const badRequests = (active: string) =>
  [
    ["POST", base, { provider: "oidc", name: "Okta" }],
    ["PATCH", `${base}/not-a-uuid`, { name: "" }],
    ["POST", `${base}/not-a-uuid/activate`, undefined],
    ["POST", `${base}/${active}/domains`, { domain: "bad_domain" }],
    ["POST", `${base}/not-a-uuid/domains/bad_domain/verify`, undefined],
  ] as const;

let owner: Owner, google: SsoConnectionView, spare: SsoConnectionView, active: SsoConnectionView;
let googleDomain: string, activeDomain: string;
beforeAll(async () => {
  owner = await k.owner();
  const created = await k.call("POST", base, owner.token, {
    provider: "google",
    name: "Workspace",
    clientId: "g",
    clientSecret: "google-secret-1",
  });
  if (created.statusCode !== 201) throw new Error(`the Google connection was not made: ${created.body}`);
  google = created.json().connection;
  googleDomain = domainName("ws");
  k.publish(await k.addDomain(owner.token, google.id, googleDomain));
  spare = await k.connect(owner.token, { enforce: false });
  active = await k.connect(owner.token, { enforce: false });
  activeDomain = domainName();
  await k.prove(owner.token, active.id, activeDomain);
  await k.switchOn(owner.token, active.id);
}, 60_000);

it("refuses setting up and proving while the switch is off, before reading the request", async () => {
  const before = await k.audits(owner.user.tenantId);
  await k.platformOff(async () => {
    for (const [method, url, payload] of badRequests(active.id))
      expect(outcome(await k.call(method, url, owner.token, payload)), `${method} ${url}`).toEqual(off);
    // Requests that would go through otherwise.
    const good = [
      ["PATCH", `${base}/${active.id}`, { name: "Renamed" }],
      ["POST", `${base}/${active.id}/activate`, undefined],
      ["POST", `${base}/${active.id}/domains`, { domain: domainName("late") }],
      ["POST", `${base}/${google.id}/domains/${googleDomain}/verify`, undefined],
    ] as const;
    for (const [method, url, payload] of good)
      expect(outcome(await k.call(method, url, owner.token, payload)), `${method} ${url}`).toEqual(off);
  });
  expect(await k.audits(owner.user.tenantId)).toEqual(before);
  expect(await k.claim(googleDomain)).toBeUndefined();
  expect((await k.domainRows(google.id)).map((d) => d.verified)).toEqual([false]);
  expect((await k.switches(active.id))!.active).toBe(true);
});

it("reads the same requests once the switch is on again, and refuses them as invalid", async () => {
  const expected = [
    invalid(
      "issuer: required for OpenID Connect; clientId: required for OpenID Connect; " +
        "clientSecret: required for OpenID Connect",
    ),
    invalid(/^id: [^;]+$/),
    invalid(/^id: [^;]+$/),
    invalid("domain: a domain like example.com"),
    invalid(/^id: [^;]+; domain: a domain like example\.com$/),
  ];
  const got = [];
  for (const [method, url, payload] of badRequests(active.id))
    got.push(outcome(await k.call(method, url, owner.token, payload)));
  expect(got).toEqual(expected);
});

it("lists, switches off, removes and handles the directory while the switch is off", async () => {
  const before = (await k.audits(owner.user.tenantId)).length;
  await k.platformOff(async () => {
    const listed = await k.call("GET", "/v1/admin/sso", owner.token);
    expect(listed.statusCode).toBe(200);
    expect(listed.json().setup.enabled).toBe(false);
    expect((listed.json().connections as SsoConnectionView[]).map((c) => c.id)).toEqual([
      google.id,
      spare.id,
      active.id,
    ]);

    expect(outcome(await k.call("DELETE", `${base}/not-a-uuid`, owner.token))).toEqual(invalid(/^id: [^;]+$/));
    const deactivated = await k.call("POST", `${base}/${active.id}/deactivate`, owner.token);
    expect(deactivated.statusCode, deactivated.body).toBe(200);
    expect(deactivated.json().connection.active).toBe(false);

    const badKey = { key: "this is not a key file", admin: "admin@example.test" };
    expect(outcome(await k.call("PUT", `${base}/${google.id}/directory`, owner.token, badKey))).toEqual(
      refused(400, "invalid_key", "upload the service account's JSON key file"),
    );
    const key = { key: serviceAccountKey(), admin: "admin@example.test" };
    const set = await k.call("PUT", `${base}/${google.id}/directory`, owner.token, key);
    expect(set.statusCode, set.body).toBe(200);
    expect(set.json().connection.directory).toEqual({
      serviceAccount: "reader@project.example.test",
      admin: "admin@example.test",
    });
    const unset = await k.call("DELETE", `${base}/${google.id}/directory`, owner.token);
    expect(unset.statusCode, unset.body).toBe(200);
    expect(unset.json().connection.directory).toBeNull();

    const removed = await k.call("DELETE", `${base}/${google.id}/domains/${googleDomain}`, owner.token);
    expect(removed.statusCode, removed.body).toBe(200);
    expect(removed.json().connection.domains).toEqual([]);
    expect(await k.claim(activeDomain)).toBeDefined();
    const released = await k.call("DELETE", `${base}/${active.id}/domains/${activeDomain}`, owner.token);
    expect(released.statusCode, released.body).toBe(200);
    expect(await k.claim(activeDomain)).toBeUndefined();
    expect(outcome(await k.call("DELETE", `${base}/${spare.id}`, owner.token))).toEqual({
      status: 204,
      cache: "no-store",
      body: null,
    });
  });
  expect((await k.audits(owner.user.tenantId)).slice(before).map((a) => a.action)).toEqual([
    "sso.connection_deactivated",
    "sso.directory_set",
    "sso.directory_removed",
    "sso.domain_removed",
    "sso.domain_removed",
    "sso.connection_removed",
  ]);
});
