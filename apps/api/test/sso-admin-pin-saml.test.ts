/**
 * Pinning tests for SAML connections in modules/sso/routes.ts: OpenID Connect credentials refused on a change,
 * activation refused for expired metadata (after the test, before the proven domain), and company sign-in only
 * switched on through the lock-out guard, signing staff out after the change was stored.
 */
import { randomUUID } from "node:crypto";
import { generate } from "selfsigned";
import { beforeAll, expect, it } from "vitest";
import type { SsoConnectionView } from "@academy/contracts";
import { NO_WAY_IN, outcome, refused, ssoPinKit, type Owner } from "./sso-admin-pin-kit.js";

const k = ssoPinKit();
const base = "/v1/admin/sso/connections";
const MD = "urn:oasis:names:tc:SAML:2.0:metadata";
const DS = "http://www.w3.org/2000/09/xmldsig#";
const P = "urn:oasis:names:tc:SAML:2.0:protocol";
let idpCert = "";
beforeAll(async () => {
  idpCert = (await generate(undefined, { keySize: 2048, algorithm: "sha256" })).cert;
}, 60_000);

/** An identity provider's metadata with one signing certificate and an HTTPS Redirect endpoint. */
const metadata = (issuer: string) =>
  `<EntityDescriptor xmlns="${MD}" entityID="${issuer}"><IDPSSODescriptor protocolSupportEnumeration="${P}">` +
  `<KeyDescriptor use="signing"><KeyInfo xmlns="${DS}"><X509Data><X509Certificate>` +
  idpCert.replace(/-----[^-]+-----|\s/g, "") +
  `</X509Certificate></X509Data></KeyInfo></KeyDescriptor>` +
  `<SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" ` +
  `Location="https://idp.example.test/sso"/></IDPSSODescriptor></EntityDescriptor>`;

/** A SAML connection made through the API. */
async function samlConnection(owner: Owner, enforce: boolean) {
  const res = await k.call("POST", base, owner.token, {
    provider: "saml",
    name: "SAML company",
    samlMetadata: metadata(`https://idp.example.test/${randomUUID()}`),
    enforce,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().connection as SsoConnectionView;
}

it("refuses every OpenID Connect credential on a SAML connection, changing nothing", async () => {
  const owner = await k.owner();
  const c = await samlConnection(owner, false);
  const before = await k.audits(owner.user.tenantId);
  const managed = refused(
    400,
    "saml_settings_invalid",
    "SAML credentials are managed through metadata and signing-key rotation",
  );
  const bodies = [
    { clientId: "c" },
    { clientSecret: "s" },
    { issuer: "https://idp.example.test/other" },
    { directoryId: randomUUID() },
    { secretExpiresAt: "2027-06-30" },
    { secretExpiresAt: null },
    { name: "Renamed", clientId: "c" },
  ];
  for (const body of bodies)
    expect(outcome(await k.call("PATCH", `${base}/${c.id}`, owner.token, body)), JSON.stringify(body)).toEqual(managed);
  const listed = (await k.call("GET", "/v1/admin/sso", owner.token)).json().connections as SsoConnectionView[];
  expect(listed.map((x) => x.name)).toEqual(["SAML company"]);
  expect(await k.audits(owner.user.tenantId)).toEqual(before);
}, 60_000);

it("refuses activation for expired metadata after the test and before the proven domain", async () => {
  const owner = await k.owner();
  const c = await samlConnection(owner, false);
  const activate = async () => outcome(await k.call("POST", `${base}/${c.id}/activate`, owner.token));
  const before = await k.audits(owner.user.tenantId);
  // Expired metadata on an untested connection: the missing test comes first.
  await k.ctx().services.sql`update sso_connections
    set saml_config = jsonb_set(saml_config, '{metadataValidUntil}', to_jsonb('2000-01-01T00:00:00.000Z'::text))
    where id = ${c.id}`;
  expect(await activate()).toEqual(
    refused(409, "not_tested", "sign in once with Test before switching the connection on"),
  );
  await k.ctx().services.sql`update sso_connections set tested_at = now() where id = ${c.id}`;
  expect(await activate()).toEqual(
    refused(409, "saml_metadata_invalid", "renew expired SAML metadata or certificates and test again"),
  );
  await k.ctx().services.sql`update sso_connections
    set saml_config = jsonb_set(saml_config, '{metadataValidUntil}', 'null'::jsonb) where id = ${c.id}`;
  expect(await activate()).toEqual(
    refused(409, "no_proven_domain", "prove at least one email domain before switching the connection on"),
  );
  expect((await k.switches(c.id))!.active).toBe(false);
  expect(await k.audits(owner.user.tenantId)).toEqual(before);
}, 60_000);

it("switches company sign-in only on through the lock-out guard and signs staff out afterwards", async () => {
  const owner = await k.owner();
  const domain = `${owner.slug}.test`;
  const staff = await k.invite(owner, `staff@${domain}`);
  const c = await samlConnection(owner, false);
  await k.prove(owner.token, c.id, domain);
  await k.switchOn(owner.token, c.id);
  const before = await k.audits(owner.user.tenantId);
  const enforce = () => k.call("PATCH", `${base}/${c.id}`, owner.token, { enforce: true });

  // The only administrator has an address in the domain, no company identity and no test of their own.
  expect(outcome(await enforce())).toEqual(refused(409, "no_administrator_left", NO_WAY_IN));
  expect(await k.switches(c.id)).toMatchObject({ active: true, enforce: false });
  expect(await k.audits(owner.user.tenantId)).toEqual(before);
  expect(await k.revoked([staff, owner.user.id])).toEqual([false, false]);

  await k.markTested(owner.user.tenantId, c.id, { ok: true, email: `owner@${domain}` });
  const res = await enforce();
  expect(res.statusCode, res.body).toBe(200);
  expect(res.json().connection).toMatchObject({ active: true, enforce: true });
  expect(await k.revoked([staff, owner.user.id])).toEqual([true, false]);
  expect((await k.audits(owner.user.tenantId)).slice(before.length)).toEqual([
    {
      action: "sso.connection_changed",
      target: `sso:${c.id}`,
      actorId: owner.user.id,
      details: { fields: ["enforce"], retest: false },
    },
  ]);
}, 60_000);
