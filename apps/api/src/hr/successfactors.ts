import { createPrivateKey, randomUUID } from "node:crypto";
import { SignedXml } from "xml-crypto";
import type { HrFieldMappings, HrSourceField } from "@academy/contracts";
import { HttpError } from "../errors.js";
import { ProviderError, providerCall } from "../integrations/http.js";
import { checkPeople, finishPerson, incomplete, text } from "./common.js";
import type { HrPerson, HrSource } from "./source.js";

const NAME = "SAP SuccessFactors";
const AUDIENCE = "www.successfactors.com";
/** Read for everyone from the User entity; Employee Central keeps these in step with the job. */
const SELECT = [
  "userId",
  "empId",
  "email",
  "firstName",
  "lastName",
  "displayName",
  "status",
  "title",
  "department",
  "location",
  "hireDate",
  "manager/userId",
];
/** Active and inactive users (internal and external); pending ones are not there yet. */
const STATUSES = { t: true, T: true, f: false, F: false } as const;
const MAX_PAGES = 1000;

const xmlText = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The SAML 2.0 bearer assertion SuccessFactors exchanges for a token (ADR 0070): issued by the
 * OAuth client, for the technical user, to the token address, ten minutes valid, signed with the
 * private key whose certificate is registered under Manage OAuth2 Client Applications.
 */
export function successFactorsAssertion(input: {
  clientId: string;
  userId: string;
  tokenUrl: string;
  privateKey: string;
  now?: Date;
}): string {
  const now = input.now ?? new Date();
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const id = `_${randomUUID()}`;
  const xml =
    `<saml2:Assertion xmlns:saml2="urn:oasis:names:tc:SAML:2.0:assertion" ID="${id}" IssueInstant="${at(0)}" Version="2.0">` +
    `<saml2:Issuer>${xmlText(input.clientId)}</saml2:Issuer>` +
    `<saml2:Subject><saml2:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:unspecified">${xmlText(input.userId)}</saml2:NameID>` +
    `<saml2:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml2:SubjectConfirmationData NotOnOrAfter="${at(10)}" Recipient="${xmlText(input.tokenUrl)}"/></saml2:SubjectConfirmation></saml2:Subject>` +
    `<saml2:Conditions NotBefore="${at(-1)}" NotOnOrAfter="${at(10)}"><saml2:AudienceRestriction><saml2:Audience>${AUDIENCE}</saml2:Audience></saml2:AudienceRestriction></saml2:Conditions>` +
    `<saml2:AuthnStatement AuthnInstant="${at(0)}" SessionIndex="${id}"><saml2:AuthnContext><saml2:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml2:AuthnContextClassRef></saml2:AuthnContext></saml2:AuthnStatement>` +
    `<saml2:AttributeStatement><saml2:Attribute Name="api_key"><saml2:AttributeValue>${xmlText(input.clientId)}</saml2:AttributeValue></saml2:Attribute></saml2:AttributeStatement>` +
    `</saml2:Assertion>`;
  let key: string;
  try {
    key = createPrivateKey(input.privateKey).export({ type: "pkcs8", format: "pem" }).toString();
  } catch {
    throw new HttpError(
      400,
      "integration_key_invalid",
      "The private key is not a valid unencrypted RSA key in PEM form.",
    );
  }
  const sig = new SignedXml({
    privateKey: key,
    signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
  });
  sig.addReference({
    xpath: "/*",
    digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
    transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/2001/10/xml-exc-c14n#"],
  });
  sig.computeSignature(xml, { location: { reference: "/*/*[local-name()='Issuer']", action: "after" } });
  return Buffer.from(sig.getSignedXml()).toString("base64");
}

/** OData v2 writes dates as `/Date(1580515200000)/`, sometimes with a zone after the milliseconds. */
export function odataDay(v: unknown): string | null {
  const s = text(v);
  if (!s) return null;
  const ms = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(s);
  if (ms) return new Date(Number(ms[1])).toISOString().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

/**
 * SAP SuccessFactors through its OData v2 API (`/odata/v2/User`), signed in with OAuth 2.0 and a
 * SAML bearer assertion the platform signs itself. Basic authentication, which SAP is retiring,
 * is not offered.
 */
export class SuccessFactors implements HrSource {
  private token: { value: string; until: number } | null = null;

  constructor(
    /** clientId: the technical user's id; clientSecret: the OAuth client's API key; privateKey: PEM. */
    private readonly creds: { clientId: string; clientSecret: string; privateKey?: string },
    private readonly base: string,
    private readonly companyId: string,
    private readonly mappings: HrFieldMappings = {},
  ) {}

  private async auth(): Promise<Record<string, string>> {
    if (this.token && this.token.until > Date.now()) return { authorization: `Bearer ${this.token.value}` };
    if (!this.creds.privateKey)
      throw new HttpError(400, "validation_failed", "privateKey: needed for SAP SuccessFactors");
    const tokenUrl = `${this.base}/oauth/token`;
    const assertion = successFactorsAssertion({
      clientId: this.creds.clientSecret,
      userId: this.creds.clientId,
      tokenUrl,
      privateKey: this.creds.privateKey,
    });
    const form = new URLSearchParams({
      company_id: this.companyId,
      client_id: this.creds.clientSecret,
      grant_type: "urn:ietf:params:oauth:grant-type:saml2-bearer",
      assertion,
    });
    const r = await providerCall<{ access_token?: string; expires_in?: number }>(
      NAME,
      tokenUrl,
      {},
      {
        method: "POST",
        raw: Buffer.from(form.toString()),
        contentType: "application/x-www-form-urlencoded",
        redirect: "error",
      },
    );
    if (!r?.access_token) throw new ProviderError(NAME, 401, "SuccessFactors issued no access token");
    this.token = { value: r.access_token, until: Date.now() + Math.max(60, (r.expires_in ?? 3600) - 60) * 1000 };
    return { authorization: `Bearer ${r.access_token}` };
  }

  /** Follows OData's `__next` links, which must stay on the API server. */
  private async users(select: string[], top?: number): Promise<Record<string, unknown>[]> {
    const q = new URLSearchParams({
      $format: "json",
      $select: select.join(","),
      $filter: `status in ${Object.keys(STATUSES)
        .map((s) => `'${s}'`)
        .join(",")}`,
    });
    if (select.includes("manager/userId")) q.set("$expand", "manager");
    if (top) q.set("$top", String(top));
    let url: string | null = `${this.base}/odata/v2/User?${q}`;
    const out: Record<string, unknown>[] = [];
    for (let page = 0; url; page++) {
      if (page >= MAX_PAGES) throw incomplete(NAME);
      const r: { d?: { results?: unknown; __next?: unknown } } = await providerCall(NAME, url, await this.auth(), {
        redirect: "error",
        timeoutMs: 120_000,
      });
      if (!Array.isArray(r?.d?.results)) throw incomplete(NAME);
      out.push(...(r.d.results as Record<string, unknown>[]));
      const next = top ? null : text(r.d.__next);
      if (next && new URL(next, this.base).origin !== new URL(this.base).origin) throw incomplete(NAME);
      url = next ? new URL(next, this.base).toString() : null;
    }
    return out;
  }

  async check(): Promise<string> {
    await this.users(["userId"], 1);
    return `${NAME} (company ${this.companyId})`;
  }

  /** The User entity's property names from one entry, never its values. */
  async fields(): Promise<HrSourceField[]> {
    const [one] = await this.usersAll(1);
    return Object.keys(one ?? {})
      .filter((k) => !k.startsWith("__"))
      .sort()
      .map((id) => ({ id, globalId: null, label: id, type: "property" }));
  }

  private async usersAll(top: number): Promise<Record<string, unknown>[]> {
    const q = new URLSearchParams({ $format: "json", $top: String(top) });
    const r = await providerCall<{ d?: { results?: unknown } }>(
      NAME,
      `${this.base}/odata/v2/User?${q}`,
      await this.auth(),
      { redirect: "error" },
    );
    if (!Array.isArray(r?.d?.results)) throw incomplete(NAME);
    return r.d.results as Record<string, unknown>[];
  }

  async people(): Promise<HrPerson[]> {
    const extra = Object.values(this.mappings)
      .map((m) => m.key)
      .filter((k) => !SELECT.includes(k));
    const rows = await this.users([...SELECT, ...extra]);
    return checkPeople(
      NAME,
      rows.map((u) => {
        const id = text(u.userId);
        const status = text(u.status) as keyof typeof STATUSES | null;
        if (!id || !status || !(status in STATUSES)) throw incomplete(NAME);
        // null: no manager; an unexpanded link (`__deferred`) delivers nothing, so the manager stays.
        const manager =
          u.manager === null
            ? null
            : u.manager && typeof u.manager === "object" && "userId" in u.manager
              ? text((u.manager as { userId?: unknown }).userId)
              : undefined;
        const first = text(u.firstName);
        const hire = odataDay(u.hireDate);
        const person: HrPerson = {
          externalId: id,
          email: text(u.email)?.toLowerCase() ?? null,
          name: text(u.displayName),
          ...(first ? { firstName: first.slice(0, 60) } : {}),
          ...(u.lastName !== undefined ? { lastName: (text(u.lastName) ?? "").slice(0, 60) } : {}),
          active: STATUSES[status],
          endDate: null,
          fields: {
            jobTitle: text(u.title),
            department: text(u.department),
            location: text(u.location),
            employeeNumber: text(u.empId) ?? id,
            ...(hire ? { entryDate: hire } : {}),
          },
          ...(manager !== undefined ? { managerExternalId: manager } : {}),
        };
        const raw: Record<string, unknown> = {};
        for (const m of Object.values(this.mappings))
          if (m.key in u) raw[m.key] = String(u[m.key]).startsWith("/Date(") ? odataDay(u[m.key]) : u[m.key];
        return finishPerson(person, raw, this.mappings);
      }),
    );
  }
}
