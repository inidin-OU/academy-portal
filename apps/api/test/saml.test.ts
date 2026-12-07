import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID, verify, X509Certificate } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { DOMParser } from "@xmldom/xmldom";
import { SignedXml } from "xml-crypto";
import { encrypt } from "xml-encryption";
import { generate } from "selfsigned";
import { decodeJwt } from "jose";
import type { SsoConnectionView } from "@academy/contracts";
import { importSamlMetadata } from "../src/auth/saml.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

const A = "urn:oasis:names:tc:SAML:2.0:assertion",
  P = "urn:oasis:names:tc:SAML:2.0:protocol";
const DS = "http://www.w3.org/2000/09/xmldsig#",
  MD = "urn:oasis:names:tc:SAML:2.0:metadata";
const RSA = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256";
const parse = (s: string) => new DOMParser().parseFromString(s, "application/xml");
const escape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const pemBody = (s: string) => s.replace(/-----[^-]+-----|\s/g, "");
let ctx: TestContext, primary: Awaited<ReturnType<typeof generate>>, rollover: typeof primary;
const txt = new Map<string, string[][]>();
beforeAll(async () => {
  [primary, rollover] = await Promise.all([
    generate(undefined, { keySize: 2048, algorithm: "sha256" }),
    generate(undefined, { keySize: 2048, algorithm: "sha256" }),
  ]);
  ctx = await createTestApp();
  ctx.services.dns.resolveTxt = async (name) => txt.get(name) ?? [];
}, 30000);
afterAll(async () => {
  await ctx?.close();
});
const api = (method: "GET" | "POST" | "PATCH", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const path = (url: string) => new URL(url).pathname + new URL(url).search;
const metadata = (issuer: string, certs = [primary.cert]) =>
  `<EntityDescriptor xmlns="${MD}" entityID="${escape(issuer)}"><IDPSSODescriptor protocolSupportEnumeration="${P}">${certs.map((cert) => `<KeyDescriptor use="signing"><KeyInfo xmlns="${DS}"><X509Data><X509Certificate>${pemBody(cert)}</X509Certificate></X509Data></KeyInfo></KeyDescriptor>`).join("")}<SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="https://idp.example/sso"/></IDPSSODescriptor></EntityDescriptor>`;
async function fixture() {
  const owner = await signup(ctx.app),
    issuer = "https://idp.example/" + randomUUID(),
    domain = owner.slug + ".test";
  const created = await api("POST", "/v1/admin/sso/connections", owner.token, {
    provider: "saml",
    name: "SAML company",
    samlMetadata: metadata(issuer),
    enforce: false,
  });
  expect(created.statusCode, created.body).toBe(201);
  const c = created.json().connection as SsoConnectionView,
    base = "/v1/admin/sso/connections/" + c.id;
  const added = await api("POST", base + "/domains", owner.token, { domain });
  expect(added.statusCode).toBe(201);
  const record = added.json().connection.domains[0].record;
  txt.set(record.name, [[record.value]]);
  expect((await api("POST", base + "/domains/" + domain + "/verify", owner.token)).statusCode).toBe(200);
  const published = await ctx.app.inject({ method: "GET", url: path(c.saml!.metadataUrl) });
  expect(published.statusCode, published.body).toBe(200);
  expect(published.headers["cache-control"]).toBe("no-store");
  const pubCert =
    "-----BEGIN CERTIFICATE-----\n" +
    parse(published.body).getElementsByTagNameNS(DS, "X509Certificate")[0]!.textContent!.replace(/\s/g, "") +
    "\n-----END CERTIFICATE-----";
  return { owner, issuer, domain, c, base, pubCert, email: "learner@" + domain };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
async function begin(f: Fixture, test = false) {
  let url = "/v1/auth/saml/" + f.c.id + "/start";
  if (test) {
    const ticket = await api("POST", f.base + "/test", f.owner.token);
    expect(ticket.statusCode, ticket.body).toBe(200);
    url = path(ticket.json().url);
  }
  const started = await ctx.app.inject({ method: "GET", url });
  expect(started.statusCode, started.body).toBe(302);
  const location = new URL(started.headers.location!),
    query = location.searchParams;
  expect(location.origin).toBe("https://idp.example");
  const xml = inflateRawSync(Buffer.from(query.get("SAMLRequest")!, "base64")).toString();
  const request = parse(xml).documentElement!;
  const signed = ["SAMLRequest", "RelayState", "SigAlg"]
    .map((k) => k + "=" + encodeURIComponent(query.get(k)!))
    .join("&");
  expect(query.get("SigAlg")).toBe(RSA);
  expect(
    verify(
      "RSA-SHA256",
      Buffer.from(signed),
      new X509Certificate(f.pubCert).publicKey,
      Buffer.from(query.get("Signature")!, "base64"),
    ),
  ).toBe(true);
  const cookies = started.headers["set-cookie"];
  const setCookie = Array.isArray(cookies) ? cookies[0]! : cookies!;
  expect(setCookie).toContain("HttpOnly; Secure; SameSite=None");
  return {
    requestId: request.getAttribute("ID")!,
    relay: query.get("RelayState")!,
    cookie: setCookie.split(";")[0]!,
    acs: f.c.saml!.acsUrl,
  };
}
type Flow = Awaited<ReturnType<typeof begin>>;
interface Options {
  email?: string;
  subject?: string;
  assertionId?: string;
  issuer?: string;
  audience?: string;
  recipient?: string;
  requestId?: string;
  destination?: string;
  responseTo?: string;
  expired?: boolean;
  future?: boolean;
  noExpiry?: boolean;
  transient?: boolean;
  duplicateEmail?: boolean;
  nestedEmail?: boolean;
  unsigned?: boolean;
  tamper?: boolean;
  duplicate?: boolean;
  wrongKey?: boolean;
  encrypted?: boolean;
  noAuthn?: boolean;
  sha1?: boolean;
}
async function response(f: Fixture, flow: Flow, o: Options = {}) {
  const now = new Date().toISOString(),
    expires = new Date(Date.now() + (o.expired ? -600000 : 300000)).toISOString();
  const email = escape(o.email ?? f.email);
  const emailXml = `<Attribute Name="email"><AttributeValue>${o.nestedEmail ? "<b>" + email + "</b>" : email}</AttributeValue></Attribute>`;
  let assertion = `<Assertion xmlns="${A}" ID="${o.assertionId ?? "_" + randomUUID()}" Version="2.0" IssueInstant="${o.future ? new Date(Date.now() + 600000).toISOString() : now}"><Issuer>${escape(o.issuer ?? f.issuer)}</Issuer><Subject><NameID Format="urn:oasis:names:tc:SAML:2.0:nameid-format:${o.transient ? "transient" : "persistent"}">${escape(o.subject ?? "stable-person")}</NameID><SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><SubjectConfirmationData Recipient="${escape(o.recipient ?? flow.acs)}" InResponseTo="${escape(o.requestId ?? flow.requestId)}" NotOnOrAfter="${expires}"/></SubjectConfirmation></Subject><Conditions NotBefore="${new Date(Date.now() - 30000).toISOString()}" ${o.noExpiry ? "" : 'NotOnOrAfter="' + expires + '"'}><AudienceRestriction><Audience>${escape(o.audience ?? f.c.clientId)}</Audience></AudienceRestriction></Conditions>${o.noAuthn ? "" : '<AuthnStatement AuthnInstant="' + now + '"><AuthnContext><AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</AuthnContextClassRef></AuthnContext></AuthnStatement>'}<AttributeStatement>${emailXml}${o.duplicateEmail ? emailXml : ""}<Attribute Name="displayName"><AttributeValue>SAML learner</AttributeValue></Attribute></AttributeStatement></Assertion>`;
  if (!o.unsigned) {
    const keys = o.wrongKey ? rollover : primary;
    const signer = new SignedXml({
      privateKey: keys.private,
      publicCert: keys.cert,
      signatureAlgorithm: o.sha1 ? DS + "rsa-sha1" : RSA,
      canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
    });
    signer.addReference({
      xpath: "//*[local-name()='Assertion']",
      transforms: [DS + "enveloped-signature", "http://www.w3.org/2001/10/xml-exc-c14n#"],
      digestAlgorithm: o.sha1 ? DS + "sha1" : "http://www.w3.org/2001/04/xmlenc#sha256",
    });
    signer.computeSignature(assertion, { location: { reference: "//*[local-name()='Issuer']", action: "after" } });
    assertion = signer.getSignedXml();
  }
  if (o.tamper) assertion = assertion.replace("SAML learner", "Forged learner");
  if (o.encrypted) {
    const encrypted = await new Promise<string>((resolve, reject) =>
      encrypt(
        assertion,
        {
          rsa_pub: new X509Certificate(f.pubCert).publicKey.export({ type: "spki", format: "pem" }) as string,
          pem: f.pubCert,
          encryptionAlgorithm: "http://www.w3.org/2001/04/xmlenc#aes256-cbc",
          keyEncryptionAlgorithm: "http://www.w3.org/2001/04/xmlenc#rsa-oaep-mgf1p",
        },
        (err, value) => (err ? reject(err) : resolve(value!)),
      ),
    );
    assertion = `<EncryptedAssertion xmlns="${A}">${encrypted}</EncryptedAssertion>`;
  }
  return Buffer.from(
    `<Response xmlns="${P}" ID="_${randomUUID()}" Version="2.0" IssueInstant="${now}" Destination="${escape(o.destination ?? flow.acs)}" InResponseTo="${escape(o.responseTo ?? flow.requestId)}"><Issuer xmlns="${A}">${escape(f.issuer)}</Issuer><Status><StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></Status>${assertion}${o.duplicate ? assertion : ""}</Response>`,
  ).toString("base64");
}
async function finish(f: Fixture, flow: Flow, saml: string, cookie = flow.cookie, id = f.c.id) {
  return ctx.app.inject({
    method: "POST",
    url: "/v1/auth/saml/" + id + "/acs",
    headers: { "content-type": "application/x-www-form-urlencoded", cookie, origin: "https://idp.example" },
    payload: new URLSearchParams({ SAMLResponse: saml, RelayState: flow.relay }).toString(),
  });
}
function tokenOf(res: { headers: { location?: string } }) {
  return new URLSearchParams(new URL(res.headers.location!).hash.slice(1)).get("token");
}
async function activate(f: Fixture) {
  const flow = await begin(f, true);
  const done = await finish(f, flow, await response(f, flow));
  expect(done.headers.location).toContain("sso_test=");
  const result = await api("GET", f.base + "/test", f.owner.token);
  expect(result.json().result, result.body).toMatchObject({ ok: true, domainProven: true, email: f.email });
  const on = await api("POST", f.base + "/activate", f.owner.token);
  expect(on.statusCode, on.body).toBe(200);
  expect(on.json().connection.active).toBe(true);
}
describe("SAML Web SSO", () => {
  it("imports metadata, publishes only public keys, tests without provisioning, and requires test plus domain", async () => {
    const f = await fixture();
    expect(f.c).toMatchObject({
      provider: "saml",
      active: false,
      testedAt: null,
      secretHint: "",
      secretExpiresAt: null,
    });
    expect((await api("POST", f.base + "/activate", f.owner.token)).json().error).toBe("not_tested");
    const [stored] = await ctx.services.sql<
      { clientSecret: string }[]
    >`select client_secret from sso_connections where id = ${f.c.id}`;
    expect(stored!.clientSecret).not.toContain("PRIVATE KEY");
    expect(JSON.stringify(f.c)).not.toContain("PRIVATE KEY");
    await activate(f);
    expect(await ctx.services.sql`select id from users where email = ${f.email}`).toHaveLength(0);
    expect(await ctx.services.sql`select id from accounts where email = ${f.email}`).toHaveLength(0);
    const discover = await ctx.app.inject({
      method: "GET",
      url: "/v1/auth/sso/discover?" + new URLSearchParams({ email: f.email }),
    });
    expect(discover.statusCode).toBe(200);
    const redirect = await ctx.app.inject({ method: "GET", url: path(discover.json().startUrl) });
    expect(redirect.headers.location).toContain("/auth/saml/" + f.c.id + "/start");
  });
  it("signs requests, accepts signed assertions, preserves stable identity and separates platform accounts", async () => {
    const f = await fixture();
    await activate(f);
    await ctx.services.sql`insert into accounts (email,name,email_verified_at) values (${f.email},'Platform',now())`;
    const first = await begin(f),
      signed = await response(f, first);
    const result = await finish(f, first, signed);
    expect(result.statusCode).toBe(303);
    const token = tokenOf(result);
    expect(token, result.headers.location).toBeTruthy();
    const claims = decodeJwt(token!);
    expect(claims).toMatchObject({ tid: f.owner.user.tenantId, sso: f.owner.user.tenantId });
    const second = await begin(f);
    const again = await finish(f, second, await response(f, second, { email: "renamed@" + f.domain }));
    expect(decodeJwt(tokenOf(again)!).sub).toBe(claims.sub);
    expect(await ctx.services.sql`select id from accounts where email = ${f.email}`).toHaveLength(2);
    const people = await api("GET", "/v1/users", f.owner.token);
    const [origin] = await ctx.services
      .sql`select c.provider from user_identities i join sso_connections c on c.id=i.connection_id join accounts a on a.id=i.account_id where a.tenant_id=${f.owner.user.tenantId}`;
    expect(origin!.provider).toBe("saml");
    expect(people.statusCode).toBe(200);
    expect(people.json().users).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: claims.sub, source: "saml" })]),
    );
  });
  it("rejects missing browser binding without consuming the valid flow, then rejects replay", async () => {
    const f = await fixture();
    await activate(f);
    const flow = await begin(f),
      signed = await response(f, flow);
    expect(tokenOf(await finish(f, flow, signed, ""))).toBeNull();
    expect(tokenOf(await finish(f, flow, signed, flow.cookie + "wrong"))).toBeNull();
    expect(tokenOf(await finish(f, flow, signed))).toBeTruthy();
    expect(tokenOf(await finish(f, flow, signed))).toBeNull();
  });
  it("preserves opaque NameIDs exactly and refuses a foreign NameID namespace", async () => {
    const f = await fixture();
    await activate(f);
    const first = await begin(f);
    const original = tokenOf(await finish(f, first, await response(f, first, { subject: "person" })));
    expect(original).toBeTruthy();
    const second = await begin(f);
    const separate = tokenOf(
      await finish(f, second, await response(f, second, { subject: " person ", email: "different@" + f.domain })),
    );
    expect(separate).toBeTruthy();
    expect(decodeJwt(separate!).sub).not.toBe(decodeJwt(original!).sub);
    const third = await begin(f);
    const again = tokenOf(await finish(f, third, await response(f, third, { subject: "person" })));
    expect(decodeJwt(again!).sub).toBe(decodeJwt(original!).sub);
    // Re-sign a valid assertion with a conflicting namespace: it must not alias an existing identity.
    for (const attribute of ['NameQualifier="https://foreign.example"', 'SPNameQualifier="https://foreign.example"']) {
      const flow = await begin(f);
      const raw = Buffer.from(await response(f, flow, { unsigned: true, subject: "person" }), "base64")
        .toString()
        .replace("<NameID ", "<NameID " + attribute + " ");
      const signer = new SignedXml({
        privateKey: primary.private,
        publicCert: primary.cert,
        signatureAlgorithm: RSA,
        canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
      });
      signer.addReference({
        xpath: "//*[local-name()='Assertion']",
        transforms: [DS + "enveloped-signature", "http://www.w3.org/2001/10/xml-exc-c14n#"],
        digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
      });
      signer.computeSignature(raw, {
        location: { reference: "//*[local-name()='Assertion']/*[local-name()='Issuer']", action: "after" },
      });
      expect(tokenOf(await finish(f, flow, Buffer.from(signer.getSignedXml()).toString("base64")))).toBeNull();
    }
  });
  it("issues only one session for concurrent duplicate callbacks", async () => {
    const f = await fixture();
    await activate(f);
    const flow = await begin(f),
      signed = await response(f, flow);
    const results = await Promise.all([finish(f, flow, signed), finish(f, flow, signed)]);
    expect(results.map(tokenOf).filter(Boolean)).toHaveLength(1);
  });
  it("rejects reused assertion IDs across fresh requests and unsolicited responses", async () => {
    const f = await fixture();
    await activate(f);
    const assertionId = "_" + randomUUID(),
      first = await begin(f);
    expect(tokenOf(await finish(f, first, await response(f, first, { assertionId })))).toBeTruthy();
    const second = await begin(f);
    expect(tokenOf(await finish(f, second, await response(f, second, { assertionId })))).toBeNull();
    const unsolicited = { ...second, relay: "f".repeat(48) };
    expect(tokenOf(await finish(f, unsolicited, await response(f, unsolicited)))).toBeNull();
  });
  it("rejects unsigned, altered, weakly signed and misbound identity assertions without provisioning", async () => {
    const f = await fixture();
    await activate(f);
    const cases: Options[] = [
      { unsigned: true },
      { tamper: true },
      { wrongKey: true },
      { sha1: true },
      { issuer: "https://wrong.example" },
      { audience: "https://wrong.example" },
      { recipient: "https://wrong.example" },
      { requestId: "_wrong" },
      { destination: "https://wrong.example" },
      { responseTo: "_wrong" },
      { expired: true },
      { future: true },
      { noExpiry: true },
      { transient: true },
      { duplicateEmail: true },
      { nestedEmail: true },
      { duplicate: true },
      { noAuthn: true },
      { encrypted: true, sha1: true },
      { encrypted: true, unsigned: true },
      { encrypted: true, tamper: true },
    ];
    for (const bad of cases) {
      const flow = await begin(f);
      const result = await finish(f, flow, await response(f, flow, bad));
      expect(tokenOf(result), JSON.stringify(bad)).toBeNull();
    }
    const failedStatus = await begin(f);
    const failedResponse = Buffer.from(
      Buffer.from(await response(f, failedStatus), "base64")
        .toString()
        .replace("urn:oasis:names:tc:SAML:2.0:status:Success", "urn:oasis:names:tc:SAML:2.0:status:Responder"),
    ).toString("base64");
    expect(tokenOf(await finish(f, failedStatus, failedResponse))).toBeNull();
    expect(await ctx.services.sql`select id from accounts where email = ${f.email}`).toHaveLength(0);
  }, 30000);
  it("accepts an encrypted signed assertion using the published SP certificate", async () => {
    const f = await fixture();
    await activate(f);
    const flow = await begin(f);
    const result = await finish(f, flow, await response(f, flow, { encrypted: true }));
    expect(tokenOf(result), result.headers.location).toBeTruthy();
  });
  it("rejects foreign tenant callbacks and domains and checks current administrator rights", async () => {
    const f = await fixture(),
      other = await fixture();
    await activate(f);
    const flow = await begin(f),
      signed = await response(f, flow);
    expect(tokenOf(await finish(f, flow, signed, flow.cookie, other.c.id))).toBeNull();
    expect(tokenOf(await finish(f, flow, signed))).toBeTruthy();
    const denied = await begin(f);
    expect(tokenOf(await finish(f, denied, await response(f, denied, { email: "outsider@example.com" })))).toBeNull();
    expect((await api("PATCH", f.base, other.owner.token, { name: "attack" })).statusCode).toBe(404);
    const pendingTest = await begin(other, true);
    await addUser(ctx.app, other.owner, "global_admin");
    await ctx.services.sql`update users set roles = array['student'] where id = ${other.owner.user.id}`;
    await finish(other, pendingTest, await response(other, pendingTest));
    expect((await api("GET", other.base + "/test", other.owner.token)).statusCode).toBe(403);
    expect((await api("POST", other.base + "/activate", other.owner.token)).statusCode).toBe(403);
    const [stored] = await ctx.services.sql`select tested_at from sso_connections where id = ${other.c.id}`;
    expect(stored!.testedAt).toBeNull();
  });
  it("invalidates pending flows on configuration changes and deactivation, and retains issuer binding", async () => {
    const f = await fixture();
    await activate(f);
    const flow = await begin(f),
      signed = await response(f, flow);
    const changed = await api("PATCH", f.base, f.owner.token, {
      samlMetadata: metadata(f.issuer, [primary.cert, rollover.cert]),
    });
    expect(changed.json().connection).toMatchObject({ active: false, testedAt: null });
    expect(changed.json().connection.saml.signingCertificates).toHaveLength(2);
    expect(tokenOf(await finish(f, flow, signed))).toBeNull();
    expect(
      (await api("PATCH", f.base, f.owner.token, { samlMetadata: metadata("https://different.example") })).json().error,
    ).toBe("saml_issuer_changed");
    await activate(f);
    const next = await begin(f);
    expect(tokenOf(await finish(f, next, await response(f, next, { wrongKey: true })))).toBeTruthy();
    const stopped = await begin(f);
    await api("POST", f.base + "/deactivate", f.owner.token);
    expect(tokenOf(await finish(f, stopped, await response(f, stopped)))).toBeNull();
  });
  it("does not provision uninvited users when auto-join is off, or sign in suspended users", async () => {
    const f = await fixture();
    await api("PATCH", f.base, f.owner.token, { autoJoin: false });
    await activate(f);
    const flow = await begin(f);
    const blocked = await finish(f, flow, await response(f, flow));
    expect(blocked.headers.location).toContain("sso_not_invited");
    expect(await ctx.services.sql`select id from accounts where email = ${f.email}`).toHaveLength(0);
    const member = await addUser(ctx.app, f.owner, "student");
    const invited = await begin(f);
    expect(tokenOf(await finish(f, invited, await response(f, invited, { email: member.user.email })))).toBeTruthy();
    await ctx.services.sql`update users set suspended_at=now() where id=${member.user.id}`;
    const suspended = await begin(f);
    expect(tokenOf(await finish(f, suspended, await response(f, suspended, { email: member.user.email })))).toBeNull();
  });
  it("rotates sealed SP keys and requires a fresh test", async () => {
    const f = await fixture();
    await activate(f);
    const before = f.pubCert,
      pending = await begin(f);
    const rotated = await api("PATCH", f.base, f.owner.token, { rotateSamlKey: true });
    expect(rotated.statusCode, rotated.body).toBe(200);
    expect(rotated.json().connection).toMatchObject({ active: false, testedAt: null });
    expect(tokenOf(await finish(f, pending, await response(f, pending)))).toBeNull();
    const published = await ctx.app.inject({ method: "GET", url: path(f.c.saml!.metadataUrl) });
    f.pubCert =
      "-----BEGIN CERTIFICATE-----\n" +
      parse(published.body).getElementsByTagNameNS(DS, "X509Certificate")[0]!.textContent!.replace(/\s/g, "") +
      "\n-----END CERTIFICATE-----";
    expect(new X509Certificate(f.pubCert).fingerprint256).not.toBe(new X509Certificate(before).fingerprint256);
    await activate(f);
    const flow = await begin(f);
    expect(tokenOf(await finish(f, flow, await response(f, flow, { encrypted: true })))).toBeTruthy();
  });
  it("rejects hostile or unsupported metadata without fetching network resources", () => {
    const good = metadata("https://idp.example");
    expect(importSamlMetadata(good).certificates).toHaveLength(1);
    for (const bad of [
      '<!DOCTYPE EntityDescriptor [<!ENTITY attack SYSTEM "file:///etc/passwd">]>' + good,
      good.replace("https://idp.example/sso", "http://idp.example/sso"),
      good.replace("https://idp.example/sso", "https://user:password@idp.example/sso"),
      good.replace("https://idp.example/sso", "https://idp.example/sso?SAMLRequest=bad"),
      good.replace("<EntityDescriptor ", '<EntityDescriptor validUntil="2000-01-01T00:00:00Z" '),
      '<EntitiesDescriptor xmlns="' + MD + '">' + good + "</EntitiesDescriptor>",
      good.replace(pemBody(primary.cert), "invalid"),
    ])
      expect(() => importSamlMetadata(bad)).toThrow();
  });
  it("exposes management through MCP only to administrators using the same API", async () => {
    const f = await fixture(),
      learner = await addUser(ctx.app, f.owner, "student");
    async function rpc(token: string, method: string, params: object) {
      return ctx.app.inject({
        method: "POST",
        url: "/v1/mcp",
        headers: { ...bearer(token), accept: "application/json, text/event-stream" },
        payload: { jsonrpc: "2.0", id: 1, method, params },
      });
    }
    const adminToken = (await api("POST", "/v1/me/tokens", f.owner.token, { name: "SAML setup" })).json().secret;
    const learnerToken = (await api("POST", "/v1/me/tokens", learner.token, { name: "SAML denied" })).json().secret;
    const listed = await rpc(adminToken, "tools/list", {});
    expect(listed.json().result.tools.map((t: { name: string }) => t.name)).toContain("create_saml_connection");
    const hidden = await rpc(learnerToken, "tools/list", {});
    expect(hidden.json().result.tools.map((t: { name: string }) => t.name)).not.toContain("create_saml_connection");
    const read = await rpc(adminToken, "tools/call", { name: "company_sign_in", arguments: {} });
    expect(read.json().result.isError).not.toBe(true);
    expect(read.body).toContain(f.c.id);
    expect(read.body).not.toContain("PRIVATE KEY");
    const denied = await rpc(learnerToken, "tools/call", {
      name: "activate_company_sign_in",
      arguments: { id: f.c.id },
    });
    expect(denied.json().error.code).toBe(-32602);
  });
});
