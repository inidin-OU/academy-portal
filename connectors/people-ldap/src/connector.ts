/** Implements the source operations and field mappings declared by this connector. */
import { readFileSync } from "node:fs";
import { ConnectorError, type ConnectorPerson, type SettingValues } from "@academy/connector-protocol";
import { defineConnector, noDocuments, type Connector } from "@academy/connector-sdk";
import { Client, type Entry } from "ldapts";
import { thirdPartyTls } from "@academy/pq-tls";
import manifest from "../manifest.json" with { type: "json" };

/** Attributes read for every person; the id attribute comes from the settings. */
export const ATTRIBUTES = [
  "mail",
  "userPrincipalName",
  "givenName",
  "sn",
  "displayName",
  "title",
  "department",
  "physicalDeliveryOfficeName",
  "l",
  "employeeID",
  "employeeNumber",
  "manager",
  "userAccountControl",
  "accountExpires",
] as const;
/** Active Directory: the account is switched off. */
const ACCOUNT_DISABLED = 0x2;

const one = (v: Entry[string] | undefined): string | null => {
  const x = Array.isArray(v) ? v[0] : v;
  if (x === undefined || x === null) return null;
  const s = Buffer.isBuffer(x) ? x.toString("utf8") : String(x);
  return s.trim() || null;
};
/** A binary id (objectGUID) as its usual text, otherwise the value as it is. */
const idOf = (v: Entry[string] | undefined): string | null => {
  const x = Array.isArray(v) ? v[0] : v;
  if (Buffer.isBuffer(x) && x.length === 16) {
    const h = x.toString("hex");
    // objectGUID keeps its first three parts little-endian.
    const le = (s: string) => s.match(/../g)!.reverse().join("");
    return `${le(h.slice(0, 8))}-${le(h.slice(8, 12))}-${le(h.slice(12, 16))}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  return one(v);
};
/** AD's accountExpires: 100-ns ticks since 1601; 0 and 2^63-1 mean never. */
function expires(v: string | null): string | null {
  if (!v || v === "0" || v === "9223372036854775807") return null;
  const ms = Number(BigInt(v) / 10000n) - 11644473600000;
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString().slice(0, 10) : null;
}

/** Employment fields and their directory-specific fallbacks. */
function directoryFields(e: Entry) {
  return {
    jobTitle: one(e.title)?.slice(0, 200) ?? null,
    department: one(e.department)?.slice(0, 200) ?? null,
    location: (one(e.physicalDeliveryOfficeName) ?? one(e.l))?.slice(0, 200) ?? null,
    employeeNumber: (one(e.employeeID) ?? one(e.employeeNumber))?.slice(0, 100) ?? null,
  };
}

/**
 * Directory entries as people (ADR 0063): mail (or the user principal name) as address, title,
 * department, office or locality as location, employeeID as staff number, the manager's entry
 * resolved to its id. Directories hold no entry date, so none is delivered. In Active Directory a switched-off account counts as gone; an account
 * expiry date is the last day.
 */
export function toPeople(entries: Entry[], idAttribute: string): ConnectorPerson[] {
  const idByDn = new Map<string, string>();
  for (const e of entries) {
    const id = idOf(e[idAttribute]);
    if (id) idByDn.set(e.dn.toLowerCase(), id);
  }
  const people: ConnectorPerson[] = [];
  for (const e of entries) {
    const externalId = idByDn.get(e.dn.toLowerCase());
    if (!externalId) continue;
    const uac = Number(one(e.userAccountControl) ?? 0);
    const manager = one(e.manager);
    const first = one(e.givenName);
    const last = one(e.sn);
    people.push({
      externalId,
      email:
        (one(e.mail) ?? (one(e.userPrincipalName)?.includes("@") ? one(e.userPrincipalName) : null))?.toLowerCase() ??
        null,
      ...(first ? { firstName: first.slice(0, 60) } : {}),
      ...(last ? { lastName: last.slice(0, 60) } : {}),
      name: one(e.displayName)?.slice(0, 200) ?? null,
      active: (uac & ACCOUNT_DISABLED) === 0,
      endDate: expires(one(e.accountExpires)),
      fields: directoryFields(e),
      // A manager outside the search base (or unknown) is left as none.
      managerExternalId: manager ? (idByDn.get(manager.toLowerCase()) ?? null) : null,
    });
  }
  return people;
}

/** The directory client: ldaps:// only (no plain LDAP, ADR 0610), TLS 1.3 with the post-quantum hybrid first. */
function client(settings: SettingValues): Client {
  const url = String(settings.url ?? "");
  if (!/^ldaps:\/\//i.test(url))
    throw new ConnectorError(
      "settings_invalid",
      "the directory address starts with ldaps:// (plain ldap:// is not allowed)",
    );
  const ca = settings.caFile ? readFileSync(String(settings.caFile)) : undefined;
  return new Client({
    url,
    timeout: 30_000,
    connectTimeout: 15_000,
    tlsOptions: thirdPartyTls(ca ? { ca: [ca] } : {}),
  });
}

async function withBind<T>(settings: SettingValues, fn: (c: Client) => Promise<T>): Promise<T> {
  const c = client(settings);
  try {
    await c.bind(String(settings.bindDn ?? ""), String(settings.bindPassword ?? ""));
  } catch (err) {
    await c.unbind().catch(() => undefined);
    const message = err instanceof Error ? err.message : String(err);
    throw new ConnectorError(
      /credential|invalid|49/i.test(message) ? "source_denied" : "source_unreachable",
      `the directory refused the sign-in: ${message}`,
    );
  }
  try {
    return await fn(c);
  } finally {
    await c.unbind().catch(() => undefined);
  }
}

export const peopleLdap: Connector = defineConnector({
  manifest,
  ...noDocuments,
  async test(settings) {
    return withBind(settings, async (c) => {
      const { searchEntries } = await c.search(String(settings.baseDn), { scope: "base", attributes: ["dn"] });
      if (!searchEntries.length) throw new ConnectorError("source_not_found", "the search base was not found");
      return { account: `${String(settings.url)} (${String(settings.baseDn)})` };
    });
  },
  async people(settings, log) {
    const idAttribute = String(settings.idAttribute || "objectGUID");
    return withBind(settings, async (c) => {
      const { searchEntries } = await c.search(String(settings.baseDn), {
        scope: "sub",
        filter: String(settings.filter || "(&(objectCategory=person)(objectClass=user))"),
        attributes: [idAttribute, ...ATTRIBUTES],
        explicitBufferAttributes: [idAttribute],
        // Large directories answer in pages of 500.
        paged: { pageSize: 500 },
        sizeLimit: 0,
      });
      const people = toPeople(searchEntries, idAttribute);
      log.info(`read ${people.length} people from the directory`);
      return people;
    });
  },
});
