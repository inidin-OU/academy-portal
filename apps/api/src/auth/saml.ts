/** SAML 2.0 for company sign-in: metadata import, keys, the client, and the checks on every answer. */
import { createHash, X509Certificate } from "node:crypto";
import { DOMParser, type Element as XmlElement } from "@xmldom/xmldom";
import { SAML, ValidateInResponseTo, type CacheProvider } from "@node-saml/node-saml";
import { generate } from "selfsigned";
import { decrypt } from "xml-encryption";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { CompanyIdentity } from "./sso.js";
import { HttpError } from "../errors.js";
import type { Sql } from "../db/client.js";
import { productName } from "../operator/operator.js";

const MD = "urn:oasis:names:tc:SAML:2.0:metadata";
const DS = "http://www.w3.org/2000/09/xmldsig#";
const ASSERTION = "urn:oasis:names:tc:SAML:2.0:assertion";
const PROTOCOL = "urn:oasis:names:tc:SAML:2.0:protocol";
const REDIRECT = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect";
const BEARER = "urn:oasis:names:tc:SAML:2.0:cm:bearer";
/** How long a SAML request, its state and its replay marks live, in seconds. */
export const SAML_TTL = 600;
const SKEW = 30_000;
const MAX_AGE = 300_000;
/** A connection's SAML settings, from the identity provider's metadata and our own key. */
export type SamlSettings = {
  entryPoint: string;
  certificates: string[];
  emailAttribute: string;
  nameAttribute: string;
  spCertificate: string;
  metadataValidUntil: string | null;
};
/** Our entity id and assertion consumer address for a connection, on an API address. */
export const samlUrls = (apiUrl: string, id: string) => ({
  entityId: apiUrl + "/v1/auth/saml/" + id + "/metadata",
  acsUrl: apiUrl + "/v1/auth/saml/" + id + "/acs",
});
/** sha256 in hex. */
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const invalid = () => new Error("invalid SAML document");
function xml(text: string, max = 262144) {
  if (!text || Buffer.byteLength(text) > max || /<!DOCTYPE|<!ENTITY/i.test(text)) throw invalid();
  const doc = new DOMParser({
    onError: () => {
      throw invalid();
    },
  }).parseFromString(text, "application/xml");
  const roots = Array.from(doc.childNodes).filter((n) => n.nodeType === 1);
  if (roots.length !== 1 || !doc.documentElement) throw invalid();
  const ids = new Set<string>();
  for (const el of Array.from(doc.getElementsByTagName("*"))) {
    const id = el.getAttribute("ID");
    if (id) {
      if (ids.has(id)) throw invalid();
      ids.add(id);
    }
  }
  return doc.documentElement;
}
function children(el: XmlElement, ns: string, name: string): XmlElement[] {
  return Array.from(el.childNodes)
    .filter((n) => n.nodeType === 1)
    .map((n) => n as XmlElement)
    .filter((n) => n.namespaceURI === ns && n.localName === name);
}
function one(el: XmlElement, ns: string, name: string) {
  const found = children(el, ns, name);
  if (found.length !== 1) throw invalid();
  return found[0]!;
}
function plain(el: XmlElement, trim = true): string {
  if (Array.from(el.childNodes).some((n) => n.nodeType !== 3 && n.nodeType !== 4)) throw invalid();
  const value = el.textContent;
  if (!value?.trim() || value.length > 2000) throw invalid();
  return trim ? value.trim() : value;
}
/** A certificate's fingerprint and validity; throws unless it holds an RSA key of 2048 bits or more. */
export function certificateInfo(pem: string) {
  const cert = new X509Certificate(pem);
  if (cert.publicKey.asymmetricKeyType !== "rsa" || (cert.publicKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048)
    throw invalid();
  return {
    fingerprint: cert.fingerprint256,
    validFrom: new Date(cert.validFrom).toISOString(),
    validUntil: new Date(cert.validTo).toISOString(),
  };
}
function currentCertificate(pem: string) {
  const c = certificateInfo(pem);
  return Date.parse(c.validFrom) <= Date.now() && Date.now() < Date.parse(c.validUntil);
}
/** The metadata's one HTTP-Redirect sign-in address: HTTPS, no credentials, fragment or SAML parameters. */
function redirectEntryPoint(descriptor: XmlElement, allowHttp: boolean): string {
  const endpoints = children(descriptor, MD, "SingleSignOnService").filter(
    (e) => e.getAttribute("Binding") === REDIRECT,
  );
  if (endpoints.length !== 1) throw invalid();
  const entryPoint = endpoints[0]!.getAttribute("Location")!;
  const url = new URL(entryPoint);
  if (
    (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.hash
  )
    throw invalid();
  if (["SAMLRequest", "SAMLResponse", "RelayState", "Signature", "SigAlg"].some((k) => url.searchParams.has(k)))
    throw invalid();
  return entryPoint;
}
/** The metadata's signing certificates as PEM: RSA of 2048 bits or more, one to five, at least one current. */
function signingCertificates(descriptor: XmlElement): string[] {
  const certs = children(descriptor, MD, "KeyDescriptor")
    .filter((k) => !k.getAttribute("use") || k.getAttribute("use") === "signing")
    .flatMap((k) => Array.from(k.getElementsByTagNameNS(DS, "X509Certificate")))
    .map((el) => {
      const base64 = plain(el).replace(/\s/g, "");
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw invalid();
      const pem = "-----BEGIN CERTIFICATE-----\n" + base64 + "\n-----END CERTIFICATE-----";
      certificateInfo(pem);
      return pem;
    });
  const certificates = [...new Set(certs)];
  if (certificates.length < 1 || certificates.length > 5 || !certificates.some(currentCertificate)) throw invalid();
  return certificates;
}
/** Reads an identity provider's metadata; throws HttpError 400 saml_metadata_invalid for anything unsafe. */
export function importSamlMetadata(text: string, allowHttp = false) {
  try {
    const root = xml(text, 131072);
    if (root.namespaceURI !== MD || root.localName !== "EntityDescriptor") throw invalid();
    const issuer = root.getAttribute("entityID")?.trim();
    if (!issuer || issuer.length > 2000) throw invalid();
    const descriptor = one(root, MD, "IDPSSODescriptor");
    if (!descriptor.getAttribute("protocolSupportEnumeration")?.split(/\s+/).includes(PROTOCOL)) throw invalid();
    const entryPoint = redirectEntryPoint(descriptor, allowHttp);
    const certificates = signingCertificates(descriptor);
    const expires = root.getAttribute("validUntil");
    if (expires && (!Number.isFinite(Date.parse(expires)) || Date.parse(expires) <= Date.now())) throw invalid();
    return { issuer, entryPoint, certificates, metadataValidUntil: expires ? new Date(expires).toISOString() : null };
  } catch {
    throw new HttpError(
      400,
      "saml_metadata_invalid",
      "provide one valid SAML identity provider with an HTTPS Redirect endpoint and current RSA signing certificates",
    );
  }
}
/** A new signing key and certificate for SAML, named after the operator's product (ADR 0500); certificates made before keep their name. */
export async function newSamlKey(sql: Sql) {
  const product = (await productName(sql)).slice(0, 59);
  const keys = await generate([{ name: "commonName", value: `${product} SAML` }], {
    keyType: "rsa",
    keySize: 3072,
    algorithm: "sha256",
    notBeforeDate: new Date(Date.now() - 60_000),
    notAfterDate: new Date(Date.now() + 5 * 365 * 86400_000),
    extensions: [
      { name: "basicConstraints", cA: false },
      { name: "keyUsage", digitalSignature: true, keyEncipherment: true },
    ],
  });
  return { privateKey: keys.private, certificate: keys.cert };
}
/** Where the SAML library keeps request ids: Redis, per connection, each id usable once. */
export function samlCache(redis: Redis, connectionId: string): CacheProvider {
  const key = (id: string) => "saml:request:" + connectionId + ":" + hash(id);
  return {
    async saveAsync(id, value) {
      const saved = await redis.set(key(id), value, "EX", SAML_TTL, "NX");
      return saved ? { value, createdAt: Date.now() } : null;
    },
    getAsync: (id) => redis.get(key(id)),
    removeAsync: (id) => (id ? redis.getdel(key(id)) : Promise.resolve(null)),
    consumeAsync: (id) => redis.getdel(key(id)),
  };
}
/** The identity provider's certificates valid now; throws when none is, or ours or the metadata ran out. */
export function currentSamlCertificates(s: SamlSettings) {
  if (!currentCertificate(s.spCertificate) || (s.metadataValidUntil && Date.parse(s.metadataValidUntil) <= Date.now()))
    throw invalid();
  const certs = s.certificates.filter(currentCertificate);
  if (!certs.length) throw invalid();
  return certs;
}
/** The SAML library set up for one connection: signed requests, signed assertions, our cache. */
export function samlClient(input: {
  id: string;
  issuer: string;
  entityId: string;
  acsUrl: string;
  settings: SamlSettings;
  privateKey: string;
  redis: Redis;
  requestId?: string;
  metadataOnly?: boolean;
}) {
  const { settings: s } = input;
  const certs = input.metadataOnly ? s.certificates : currentSamlCertificates(s);
  return new SAML({
    issuer: input.entityId,
    callbackUrl: input.acsUrl,
    entryPoint: s.entryPoint,
    idpIssuer: input.issuer,
    idpCert: certs,
    privateKey: input.privateKey,
    publicCert: s.spCertificate,
    decryptionPvk: input.privateKey,
    signatureAlgorithm: "sha256",
    digestAlgorithm: "sha256",
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    validateInResponseTo: ValidateInResponseTo.always,
    requestIdExpirationPeriodMs: SAML_TTL * 1000,
    maxAssertionAgeMs: MAX_AGE,
    acceptedClockSkewMs: SKEW,
    cacheProvider: samlCache(input.redis, input.id),
    disableRequestedAuthnContext: true,
    identifierFormat: "urn:oasis:names:tc:SAML:2.0:nameid-format:persistent",
    ...(input.requestId ? { generateUniqueId: () => input.requestId! } : {}),
  });
}
function checkAlgorithms(root: XmlElement) {
  // OAEP encryption may contain a DigestMethod too; this policy applies to signatures.
  const signatures = Array.from(root.getElementsByTagNameNS(DS, "Signature"));
  for (const el of signatures.flatMap((s) => Array.from(s.getElementsByTagNameNS(DS, "SignatureMethod")))) {
    if (
      ![
        "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
        "http://www.w3.org/2001/04/xmldsig-more#rsa-sha512",
        "http://www.w3.org/2007/05/xmldsig-more#sha256-rsa-MGF1",
      ].includes(el.getAttribute("Algorithm") ?? "")
    )
      throw invalid();
  }
  for (const el of signatures.flatMap((s) => Array.from(s.getElementsByTagNameNS(DS, "DigestMethod")))) {
    if (
      !["http://www.w3.org/2001/04/xmlenc#sha256", "http://www.w3.org/2001/04/xmlenc#sha512"].includes(
        el.getAttribute("Algorithm") ?? "",
      )
    )
      throw invalid();
  }
}
function timeWindow(el: XmlElement, requireExpiry = true) {
  const from = el.getAttribute("NotBefore"),
    until = el.getAttribute("NotOnOrAfter");
  if (requireExpiry && !until) throw invalid();
  if (from && (!Number.isFinite(Date.parse(from)) || Date.parse(from) > Date.now() + SKEW)) throw invalid();
  if (until && (!Number.isFinite(Date.parse(until)) || Date.parse(until) <= Date.now() - SKEW)) throw invalid();
}
/** What an answer must match: the request, the addresses and the identity provider of this connection. */
type SamlExpected = { requestId: string; acsUrl: string; issuer: string; entityId: string; settings: SamlSettings };
/** The Response around the assertion: base64 XML, version 2.0, for this request and address, success, one assertion. */
function samlEnvelope(response: string, input: SamlExpected): XmlElement {
  if (response.length > 350000 || !/^[A-Za-z0-9+/\s]+={0,2}$/.test(response)) throw invalid();
  const raw = Buffer.from(response, "base64").toString("utf8"),
    root = xml(raw);
  if (
    root.namespaceURI !== PROTOCOL ||
    root.localName !== "Response" ||
    root.getAttribute("Version") !== "2.0" ||
    root.getAttribute("Destination") !== input.acsUrl ||
    root.getAttribute("InResponseTo") !== input.requestId
  )
    throw invalid();
  const status = one(root, PROTOCOL, "Status");
  if (one(status, PROTOCOL, "StatusCode").getAttribute("Value") !== "urn:oasis:names:tc:SAML:2.0:status:Success")
    throw invalid();
  if (children(root, ASSERTION, "Assertion").length + children(root, ASSERTION, "EncryptedAssertion").length !== 1)
    throw invalid();
  return root;
}
/** An encrypted assertion is decrypted only to check its algorithms; identity comes from the library's result. */
async function checkEncrypted(client: SAML, root: XmlElement): Promise<void> {
  const encrypted = children(root, ASSERTION, "EncryptedAssertion")[0];
  if (encrypted) {
    // Signed references omit the enveloped Signature. Check algorithms on the decrypted
    // document as well, but take identity only from the library's verified result below.
    const key = client.options.decryptionPvk;
    if (!key) throw invalid();
    const decrypted = await new Promise<string>((resolve, reject) =>
      decrypt(
        encrypted.toString(),
        { key: typeof key === "string" ? key : key.toString(), disallowDecryptionWithInsecureAlgorithm: true },
        (err, value) => (err ? reject(err) : resolve(value!)),
      ),
    );
    checkAlgorithms(xml(decrypted));
  }
}
/** The verified assertion's ID, times and issuer, and its authentication statement; returns the ID. */
function assertionId(assertion: XmlElement, input: SamlExpected): string {
  if (
    assertion.namespaceURI !== ASSERTION ||
    assertion.localName !== "Assertion" ||
    assertion.getAttribute("Version") !== "2.0"
  )
    throw invalid();
  const id = assertion.getAttribute("ID"),
    instant = Date.parse(assertion.getAttribute("IssueInstant") ?? "");
  if (
    !id ||
    id.length > 500 ||
    !Number.isFinite(instant) ||
    instant > Date.now() + SKEW ||
    instant < Date.now() - MAX_AGE - SKEW
  )
    throw invalid();
  if (plain(one(assertion, ASSERTION, "Issuer")) !== input.issuer) throw invalid();
  const authn = one(assertion, ASSERTION, "AuthnStatement");
  const authnInstant = Date.parse(authn.getAttribute("AuthnInstant") ?? "");
  if (!Number.isFinite(authnInstant) || authnInstant > Date.now() + SKEW) throw invalid();
  const sessionUntil = authn.getAttribute("SessionNotOnOrAfter");
  if (sessionUntil && (!Number.isFinite(Date.parse(sessionUntil)) || Date.parse(sessionUntil) <= Date.now() - SKEW))
    throw invalid();
  return id;
}
/** The assertion's conditions: their time window, and an audience of this service provider in every restriction. */
function checkConditions(assertion: XmlElement, input: SamlExpected): void {
  const conditions = one(assertion, ASSERTION, "Conditions");
  timeWindow(conditions);
  const audiences = children(conditions, ASSERTION, "AudienceRestriction");
  if (
    !audiences.length ||
    audiences.some((a) => !children(a, ASSERTION, "Audience").some((v) => plain(v) === input.entityId))
  )
    throw invalid();
}
/** The subject's NameID (format and qualifiers) and its bearer confirmation for this request; returns the NameID. */
function confirmedName(assertion: XmlElement, input: SamlExpected): XmlElement {
  const subject = one(assertion, ASSERTION, "Subject"),
    name = one(subject, ASSERTION, "NameID");
  const format = name.getAttribute("Format");
  if (
    format &&
    ![
      "urn:oasis:names:tc:SAML:2.0:nameid-format:persistent",
      "urn:oasis:names:tc:SAML:1.1:nameid-format:unspecified",
      "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress",
    ].includes(format)
  )
    throw invalid();
  // Qualifiers must describe this configured IdP/SP namespace, never another tenant or SP.
  if (
    (name.hasAttribute("NameQualifier") && name.getAttribute("NameQualifier") !== input.issuer) ||
    (name.hasAttribute("SPNameQualifier") && name.getAttribute("SPNameQualifier") !== input.entityId) ||
    name.hasAttribute("SPProvidedID")
  )
    throw invalid();
  const confirmation = one(subject, ASSERTION, "SubjectConfirmation"),
    data = one(confirmation, ASSERTION, "SubjectConfirmationData");
  if (
    confirmation.getAttribute("Method") !== BEARER ||
    data.getAttribute("Recipient") !== input.acsUrl ||
    data.getAttribute("InResponseTo") !== input.requestId
  )
    throw invalid();
  timeWindow(data);
  return name;
}
/** The person from the signed assertion: the NameID as it is, the address and the optional name attributes. */
function personOf(assertion: XmlElement, name: XmlElement, input: SamlExpected): CompanyIdentity {
  const attributes = children(assertion, ASSERTION, "AttributeStatement").flatMap((s) =>
    children(s, ASSERTION, "Attribute"),
  );
  const attribute = (key: string, required: boolean) => {
    const found = attributes.filter((a) => a.getAttribute("Name") === key);
    if (!required && !found.length) return null;
    if (found.length !== 1) throw invalid();
    return plain(one(found[0]!, ASSERTION, "AttributeValue"));
  };
  const email = z.email().max(320).parse(attribute(input.settings.emailAttribute, true)).toLowerCase();
  // NameID is an opaque, case-sensitive string. Trimming could merge two distinct identities.
  // The organisation's own identity provider signs the assertion, address included (as asked of OpenID providers too).
  const person: CompanyIdentity = {
    subject: plain(name, false),
    email,
    name: attribute(input.settings.nameAttribute, false)?.slice(0, 200) ?? null,
    verified: true,
  };
  return person;
}
/** Only the library's verified assertion supplies identity. Extra profile checks enforce SAML Web SSO bindings. */
export async function validateSamlResponse(
  client: SAML,
  response: string,
  input: { requestId: string; acsUrl: string; issuer: string; entityId: string; settings: SamlSettings },
) {
  const root = samlEnvelope(response, input);
  checkAlgorithms(root);
  await checkEncrypted(client, root);
  const { profile, loggedOut } = await client.validatePostResponseAsync({ SAMLResponse: response });
  if (!profile || loggedOut || !profile.getAssertionXml) throw invalid();
  const assertion = xml(profile.getAssertionXml());
  checkAlgorithms(assertion);
  const id = assertionId(assertion, input);
  checkConditions(assertion, input);
  const name = confirmedName(assertion, input);
  const person = personOf(assertion, name, input);
  return { person, assertionId: id };
}
