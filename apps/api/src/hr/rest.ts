/** The HR source for any API that lists people as JSON, page by page, as the organisation describes it. */
import type { HrFieldMappings, HrRestSettings, HrSourceField } from "@academy/contracts";
import { HttpError } from "../errors.js";
import { ProviderError, providerCall } from "../integrations/http.js";
import { checkPeople, finishPerson, incomplete, text, today } from "./common.js";
import type { HrPerson, HrSource } from "./source.js";

const NAME = "REST API";
const MAX_PAGES = 2000;
const MAX_PEOPLE = 100_000;

/** The value at a dotted path (`a.b.0.c`, `$.` allowed in front); undefined when a step is missing. */
export function at(value: unknown, path: string | null): unknown {
  if (!path) return value;
  let cur = value;
  for (const step of path.replace(/^\$\./, "").split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = Array.isArray(cur)
      ? /^\d+$/.test(step)
        ? cur[Number(step)]
        : undefined
      : (cur as Record<string, unknown>)[step];
  }
  return cur;
}

/** Paths to scalar values of an item, for choosing fields; never the values themselves. */
export function paths(value: unknown, prefix = "", depth = 0, out: string[] = []): string[] {
  if (depth > 5 || out.length > 300) return out;
  if (Array.isArray(value)) {
    if (value.length) paths(value[0], `${prefix}0.`, depth + 1, out);
    return out;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (!/^[A-Za-z0-9_@-]+$/.test(k)) continue;
      if (v !== null && typeof v === "object") paths(v, `${prefix}${k}.`, depth + 1, out);
      else out.push(`${prefix}${k}`);
    }
  }
  return out;
}

const ACTIVE = new Set(["active", "aktiv", "1", "true", "yes", "employed", "onboarding", "leave"]);
const INACTIVE = new Set(["inactive", "inaktiv", "0", "false", "no", "left", "terminated", "former"]);

/** The REST source's sign-in: a key or token, or a client id and secret. */
export interface RestCredentials {
  clientId: string;
  clientSecret: string;
}

/** An address with these query parameters set. */
const withParams = (base: string, params: Record<string, string>) => {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.href;
};

/** The page size parameter, where the settings name one. */
const sizeParams = (p: HrRestSettings["pagination"]): Record<string, string> =>
  p.sizeParam ? { [p.sizeParam]: String(p.size) } : {};

/**
 * The address of the page after one with items, and the counter for it; null after the last page
 * (a short page, or no next link or cursor).
 */
function nextPage(
  s: HrRestSettings,
  page: { body: unknown; list: unknown[]; url: string; counter: number; origin: string },
): { url: string | null; counter: number } {
  const p = s.pagination;
  const size = sizeParams(p);
  let counter = page.counter;
  if (p.mode === "page" || p.mode === "offset") {
    // A short page is the last one.
    if (page.list.length < p.size) return { url: null, counter };
    counter += p.mode === "page" ? 1 : page.list.length;
    return { url: withParams(s.url, { [p.param]: String(counter), ...size }), counter };
  }
  const next = text(at(page.body, p.nextPath));
  if (!next) return { url: null, counter };
  if (p.mode === "cursor") return { url: withParams(s.url, { [p.param]: next, ...size }), counter };
  const u = new URL(next, page.url);
  // Next pages stay on the list's own server.
  if (u.origin !== page.origin || u.username || u.password) throw incomplete(NAME);
  return { url: u.href, counter };
}

/**
 * Any HR API that lists people as JSON (ADR 0062). The organisation describes it: the list's
 * address, the sign-in (none, a key in a header, a bearer token, basic, or OAuth 2.0 client
 * credentials), how pages follow (page number, offset, cursor or next address), where the list
 * and each person's id are, and the path of every field through the field mappings. Next pages
 * must stay on the list's own server.
 */
export class RestSource implements HrSource {
  private token: Promise<string> | null = null;

  constructor(
    private readonly settings: HrRestSettings,
    private readonly creds: RestCredentials,
    private readonly mappings: HrFieldMappings,
    /** Checks an address before it is called (public in production). */
    private readonly guard: (url: string) => Promise<void>,
  ) {}

  private async headers(): Promise<Record<string, string>> {
    const s = this.settings;
    if (s.auth === "header") return { [s.headerName!]: this.creds.clientSecret };
    if (s.auth === "bearer") return { authorization: `Bearer ${this.creds.clientSecret}` };
    if (s.auth === "basic")
      return {
        authorization: `Basic ${Buffer.from(`${this.creds.clientId}:${this.creds.clientSecret}`).toString("base64")}`,
      };
    if (s.auth === "oauth2") {
      this.token ??= (async () => {
        await this.guard(s.tokenUrl!);
        const form = new URLSearchParams({
          grant_type: "client_credentials",
          client_id: this.creds.clientId,
          client_secret: this.creds.clientSecret,
          ...(s.scope ? { scope: s.scope } : {}),
        });
        const t = await providerCall<{ access_token?: string }>(
          NAME,
          s.tokenUrl!,
          {},
          {
            method: "POST",
            redirect: "error",
            raw: Buffer.from(form.toString()),
            contentType: "application/x-www-form-urlencoded",
          },
        );
        if (!t?.access_token) throw new ProviderError(NAME, 401, "the token address gave no access token");
        return t.access_token;
      })();
      return { authorization: `Bearer ${await this.token}` };
    }
    return {};
  }

  private async get(url: string): Promise<unknown> {
    return providerCall<unknown>(NAME, url, await this.headers(), { redirect: "error" });
  }

  /** Every item, page by page, as the settings describe. */
  private async items(firstPageOnly = false): Promise<unknown[]> {
    const s = this.settings;
    const p = s.pagination;
    const origin = new URL(s.url).origin;
    const out: unknown[] = [];
    let url: string | null = s.url;
    let counter = p.mode === "page" ? p.start : 0;
    const seen = new Set<string>();
    const size = sizeParams(p);
    if (p.mode === "page" || p.mode === "offset") url = withParams(s.url, { [p.param]: String(counter), ...size });
    else if (p.sizeParam) url = withParams(s.url, size);
    for (let pages = 0; url; pages++) {
      if (pages >= MAX_PAGES || seen.has(url)) throw incomplete(NAME);
      seen.add(url);
      const body = await this.get(url);
      const list = at(body, s.itemsPath);
      if (!Array.isArray(list))
        throw new HttpError(422, "hr_rest_invalid", "The answer has no list of people at the given path.");
      out.push(...list);
      if (out.length > MAX_PEOPLE) throw incomplete(NAME);
      if (firstPageOnly || p.mode === "none" || !list.length) break;
      ({ url, counter } = nextPage(s, { body, list, url, counter, origin }));
    }
    return out;
  }

  async check(): Promise<string> {
    const first = await this.items(true);
    return `${NAME} (${first.length} on the first page)`;
  }

  /** Paths in the first person of the first page: names, never values. */
  async fields(): Promise<HrSourceField[]> {
    const [first] = await this.items(true);
    return paths(first).map((path) => ({ id: path, globalId: null, label: path, type: "path" }));
  }

  async people(): Promise<HrPerson[]> {
    const all = await this.items();
    const now = today();
    const value = (item: unknown, field: string) => {
      const path = this.mappings[field as keyof HrFieldMappings]?.key;
      return path ? text(at(item, path)) : undefined;
    };
    const people = all.map((item) => {
      const id = text(at(item, this.settings.idPath));
      if (!id) throw new HttpError(422, "hr_rest_invalid", "A person in the answer has no id at the given path.");
      const status = value(item, "status")?.toLowerCase();
      if (status && !ACTIVE.has(status) && !INACTIVE.has(status))
        throw new HttpError(409, "hr_mapping_invalid", "Map status to ACTIVE or INACTIVE.");
      const endDate = value(item, "endDate")?.slice(0, 10) ?? null;
      const first = value(item, "firstName");
      const last = value(item, "lastName");
      const mapped = (f: string) => this.mappings[f as keyof HrFieldMappings] !== undefined;
      const person: HrPerson = {
        externalId: id,
        email: value(item, "email")?.toLowerCase() ?? null,
        name: [first, last].filter(Boolean).join(" ") || null,
        ...(first ? { firstName: first } : {}),
        ...(mapped("lastName") ? { lastName: last ?? "" } : {}),
        active: status ? ACTIVE.has(status) : !endDate || endDate >= now,
        endDate,
        fields: Object.fromEntries(
          (["jobTitle", "department", "location", "employeeNumber", "entryDate"] as const)
            .filter(mapped)
            .map((f) => [f, f === "entryDate" ? (value(item, f)?.slice(0, 10) ?? null) : (value(item, f) ?? null)]),
        ),
        ...(mapped("managerId") ? { managerExternalId: value(item, "managerId") ?? null } : {}),
      };
      return finishPerson(person, {}, {});
    });
    if (!people.length) throw incomplete(NAME);
    return checkPeople(NAME, people);
  }
}
