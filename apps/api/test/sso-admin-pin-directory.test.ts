/**
 * Pinning tests for the Google Workspace directory routes of modules/sso/routes.ts: the key file checked before the
 * connection is looked up, Google only, the key sealed and the administrator stored in lower case; and removal,
 * which checks neither the provider nor whether a directory was set.
 */
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { SsoConnectionView } from "@academy/contracts";
import { NOT_FOUND, outcome, refused, serviceAccountKey, ssoPinKit, type Owner } from "./sso-admin-pin-kit.js";

const k = ssoPinKit();
const base = "/v1/admin/sso/connections";
const badKey = refused(400, "invalid_key", "upload the service account's JSON key file");
const entry = (action: string, id: string, actorId: string, details: Record<string, unknown> = {}) => ({
  action,
  target: `sso:${id}`,
  actorId,
  details,
});

/** A Google connection made through the API. */
async function googleConnection(owner: Owner) {
  const res = await k.call("POST", base, owner.token, {
    provider: "google",
    name: "Workspace",
    clientId: "g",
    clientSecret: "google-secret-1",
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().connection as SsoConnectionView;
}
/** The directory columns as stored. */
async function stored(id: string) {
  const [row] = await k.ctx().services.sql<
    { directoryKey: string | null; directoryAccount: string | null; directoryAdmin: string | null }[]
  >`select directory_key, directory_account, directory_admin from sso_connections where id = ${id}`;
  return row!;
}

it("checks the key file first, then the connection, then that it is Google's", async () => {
  const owner = await k.owner();
  const microsoft = await k.connect(owner.token);
  const put = async (id: string, key: string) =>
    outcome(await k.call("PUT", `${base}/${id}/directory`, owner.token, { key, admin: "admin@example.test" }));
  const notKeys = [
    "this is not a key file",
    JSON.stringify({ client_email: "reader@project.example.test", private_key: "no key in here" }),
    JSON.stringify({ client_email: 42, private_key: "-----BEGIN PRIVATE KEY-----" }),
    JSON.stringify({ private_key: "-----BEGIN PRIVATE KEY-----" }),
  ];
  for (const key of notKeys) expect(await put(randomUUID(), key), key).toEqual(badKey);
  expect(await put(randomUUID(), serviceAccountKey())).toEqual(refused(404, "not_found", NOT_FOUND));
  expect(await put(microsoft.id, serviceAccountKey())).toEqual(
    refused(400, "not_google", "only a Google Workspace sign-in reads groups with a service account"),
  );
  expect(await stored(microsoft.id)).toEqual({ directoryKey: null, directoryAccount: null, directoryAdmin: null });
  expect(await k.audits(owner.user.tenantId)).toEqual([
    entry("sso.connection_added", microsoft.id, owner.user.id, { provider: "microsoft" }),
  ]);
});

it("seals the key, keeps the administrator in lower case and audits the service account", async () => {
  const owner = await k.owner();
  const c = await googleConnection(owner);
  const res = await k.call("PUT", `${base}/${c.id}/directory`, owner.token, {
    key: serviceAccountKey("Reader@Project.example.test"),
    admin: "Admin@Example.test",
  });
  expect({ status: res.statusCode, cache: res.headers["cache-control"] }).toEqual({ status: 200, cache: "no-store" });
  expect(res.json().connection.directory).toEqual({
    serviceAccount: "Reader@Project.example.test",
    admin: "admin@example.test",
  });
  expect(res.body).not.toContain("PRIVATE KEY");
  const row = await stored(c.id);
  expect({ account: row.directoryAccount, admin: row.directoryAdmin }).toEqual({
    account: "Reader@Project.example.test",
    admin: "admin@example.test",
  });
  expect(row.directoryKey).not.toContain("PRIVATE KEY");
  expect((await k.audits(owner.user.tenantId)).at(-1)).toEqual(
    entry("sso.directory_set", c.id, owner.user.id, { serviceAccount: "Reader@Project.example.test" }),
  );
});

it("removes the directory of any connection, set or not, and audits it each time", async () => {
  const owner = await k.owner();
  const google = await googleConnection(owner);
  const microsoft = await k.connect(owner.token);
  const set = await k.call("PUT", `${base}/${google.id}/directory`, owner.token, {
    key: serviceAccountKey(),
    admin: "admin@example.test",
  });
  expect(set.statusCode, set.body).toBe(200);
  const start = (await k.audits(owner.user.tenantId)).length;
  const removed = [];
  for (const id of [google.id, microsoft.id, google.id]) {
    const res = await k.call("DELETE", `${base}/${id}/directory`, owner.token);
    removed.push([
      res.statusCode,
      res.headers["cache-control"],
      (res.json().connection as SsoConnectionView).directory,
    ]);
  }
  expect(removed).toEqual([
    [200, "no-store", null],
    [200, "no-store", null],
    [200, "no-store", null],
  ]);
  expect(await stored(google.id)).toEqual({ directoryKey: null, directoryAccount: null, directoryAdmin: null });
  expect((await k.audits(owner.user.tenantId)).slice(start)).toEqual([
    entry("sso.directory_removed", google.id, owner.user.id),
    entry("sso.directory_removed", microsoft.id, owner.user.id),
    entry("sso.directory_removed", google.id, owner.user.id),
  ]);
  expect(outcome(await k.call("DELETE", `${base}/${randomUUID()}/directory`, owner.token))).toEqual(
    refused(404, "not_found", NOT_FOUND),
  );
});
