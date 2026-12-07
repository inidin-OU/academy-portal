/** The Personio source: persons with their latest employment, and the organisation's custom attributes. */
import { ProviderError, providerCall } from "../integrations/http.js";
import { EmploymentFields, type HrFieldMappings, type HrSourceField } from "@academy/contracts";
import { z } from "zod";
import { HttpError } from "../errors.js";
import type { HrPerson, HrSource } from "./source.js";

/** Personio's API address; another only for test systems. */
export const PERSONIO_URL = "https://api.personio.de";

interface Page<T> {
  _data: T[];
  _meta?: { links?: { next?: { href?: string } } };
}
interface Person {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  preferred_name?: string | null;
  status: "ACTIVE" | "INACTIVE" | "UNSPECIFIED";
  custom_attributes?: { id: string; global_id?: string; label?: string; type?: string; value?: unknown }[];
}
interface Employment {
  id: string;
  status: "ACTIVE" | "INACTIVE" | "ONBOARDING" | "LEAVE" | "UNSPECIFIED";
  employment_start_date?: string | null;
  employment_end_date?: string | null;
  supervisor?: { id?: string | null } | null;
  office?: { id?: string | null } | null;
  position?: { title?: string | null } | null;
  org_units?: { type: string; id: string }[] | null;
  termination?: { termination_date?: string | null } | null;
}

const incomplete = () =>
  new ProviderError("Personio", 502, "incomplete or inconsistent response; no people were changed");
function names(rows: { id: string; name: string }[]) {
  const result = new Map<string, string>();
  for (const row of rows) {
    if (
      !row ||
      typeof row.id !== "string" ||
      !row.id ||
      typeof row.name !== "string" ||
      !row.name.trim() ||
      result.has(row.id)
    )
      throw incomplete();
    result.set(row.id, row.name);
  }
  return result;
}

/**
 * Personio's public API v2 (https://developer.personio.de): a token from the client credentials,
 * then persons, their employments, departments and workplaces. Custom attributes are mapped
 * through stable ids selected by the organisation, never through translated labels.
 */
export class Personio implements HrSource {
  private token: { value: string; until: number } | null = null;

  constructor(
    private readonly creds: { clientId: string; clientSecret: string },
    private readonly base = PERSONIO_URL,
    private readonly mappings: HrFieldMappings = {},
  ) {}

  private async auth(): Promise<Record<string, string>> {
    if (!this.token || this.token.until < Date.now() + 60_000) {
      const body = new URLSearchParams({
        grant_type: "client_credentials",
        client_id: this.creds.clientId,
        client_secret: this.creds.clientSecret,
      });
      const res = await providerCall<{ access_token: string; expires_in?: number }>(
        "Personio",
        `${this.base}/v2/auth/token`,
        {},
        {
          method: "POST",
          raw: Buffer.from(body.toString()),
          contentType: "application/x-www-form-urlencoded",
          redirect: "error",
        },
      );
      this.token = { value: res.access_token, until: Date.now() + (res.expires_in ?? 3600) * 1000 };
    }
    return { authorization: `Bearer ${this.token.value}` };
  }

  private async get<T>(path: string): Promise<T> {
    return providerCall<T>("Personio", new URL(path, this.base).href, await this.auth(), { redirect: "error" });
  }

  /** Every page of a list, following `_meta.links.next`. */
  private async all<T>(path: string): Promise<T[]> {
    const out: T[] = [];
    const first = new URL(path, this.base);
    const visited = new Set<string>();
    let next: string | undefined = first.href;
    while (next) {
      const url = new URL(next, first);
      if (
        url.origin !== first.origin ||
        url.pathname !== first.pathname ||
        url.username ||
        url.password ||
        url.hash ||
        visited.has(url.href) ||
        visited.size >= 1000
      )
        throw incomplete();
      visited.add(url.href);
      const page: Page<T> = await this.get<Page<T>>(next);
      if (!page || !Array.isArray(page._data)) throw incomplete();
      out.push(...page._data);
      const href = page._meta?.links?.next?.href;
      if (href !== undefined && typeof href !== "string") throw incomplete();
      next = href ? new URL(href, url).href : undefined;
    }
    return out;
  }

  async check(): Promise<string> {
    const page = await this.get<Page<Person>>("/v2/persons?limit=1");
    return `Personio (${page._data.length ? "people found" : "no people yet"})`;
  }

  async fields(): Promise<HrSourceField[]> {
    const fields = new Map<string, HrSourceField>();
    for (const person of await this.all<Person>("/v2/persons?limit=50")) {
      for (const a of person.custom_attributes ?? []) {
        if (!a.id) continue;
        fields.set(a.id, {
          id: a.id,
          globalId: a.global_id || null,
          label: a.label || a.id,
          type: a.type || "UNSPECIFIED",
        });
      }
    }
    return [...fields.values()].sort((a, b) => a.label.localeCompare(b.label));
  }

  async people(): Promise<HrPerson[]> {
    const persons = await this.all<Person>("/v2/persons?limit=50");
    const departments = names(await this.all<{ id: string; name: string }>("/v2/org-units?type=department&limit=50"));
    const workplaces = names(await this.all<{ id: string; name: string }>("/v2/workplaces?limit=50"));
    const result: HrPerson[] = [];
    // A few employments at a time: one request per person.
    for (let i = 0; i < persons.length; i += 5) {
      const batch = persons.slice(i, i + 5);
      result.push(
        ...(await Promise.all(
          batch.map(async (p) =>
            this.toPerson(
              p,
              await this.all<Employment>(`/v2/persons/${encodeURIComponent(p.id)}/employments`),
              departments,
              workplaces,
            ),
          ),
        )),
      );
    }
    return result;
  }

  private toPerson(
    p: Person,
    employments: Employment[],
    departments: Map<string, string>,
    workplaces: Map<string, string>,
  ): HrPerson {
    const e = latestEmployment(p, employments);
    const name = [p.preferred_name || p.first_name, p.last_name].filter(Boolean).join(" ").trim();
    const department = knownPlace(e, departments, workplaces);
    const endDate = e?.termination?.termination_date ?? e?.employment_end_date ?? null;
    const result: HrPerson = {
      externalId: p.id,
      email: p.email?.trim().toLowerCase() || null,
      name: name || null,
      ...personNames(p),
      active: p.status === "ACTIVE",
      endDate,
      fields: employmentFields(e, department, departments, workplaces),
      managerExternalId: e ? (e.supervisor?.id ?? null) : undefined,
    };
    for (const [field, reference] of Object.entries(this.mappings)) applyAttribute(result, p, field, reference);
    return checkedPerson(result);
  }
}

/** The person's latest employment; the person's status must be known, and an active person must have one. */
function latestEmployment(p: Person, employments: Employment[]): Employment | undefined {
  const byStart = [...employments].sort((a, b) =>
    (b.employment_start_date ?? "").localeCompare(a.employment_start_date ?? ""),
  );
  const e = byStart[0];
  // Personio derives the person's status from their latest employment. Never
  // resurrect an inactive person using an older active employment.
  if (p.status !== "ACTIVE" && p.status !== "INACTIVE") throw incomplete();
  if (p.status === "ACTIVE" && !e) throw incomplete();
  return e;
}

/** The employment's department; it and the workplace must be among those Personio listed. */
function knownPlace(
  e: Employment | undefined,
  departments: Map<string, string>,
  workplaces: Map<string, string>,
): { type: string; id: string } | undefined {
  const department = e?.org_units?.find((u) => u.type === "department");
  if (department && !departments.has(department.id)) throw incomplete();
  if (e?.office?.id && !workplaces.has(e.office.id)) throw incomplete();
  return department;
}

/** The person's first and last name, where Personio gives them. */
function personNames(p: Person): { firstName?: string; lastName?: string } {
  return {
    ...(p.preferred_name || p.first_name ? { firstName: (p.preferred_name || p.first_name)!.trim() } : {}),
    ...(p.last_name !== undefined && p.last_name !== null ? { lastName: p.last_name.trim() } : {}),
  };
}

/** The fields the latest employment gives: job title, department, workplace and entry date. */
function employmentFields(
  e: Employment | undefined,
  department: { id: string } | undefined,
  departments: Map<string, string>,
  workplaces: Map<string, string>,
): HrPerson["fields"] {
  return {
    ...(e ? { jobTitle: e.position?.title?.trim() || null } : {}),
    ...(e ? { department: department ? (departments.get(department.id) ?? null) : null } : {}),
    ...(e ? { location: e.office?.id ? workplaces.get(e.office.id)! : null } : {}),
    ...(e?.employment_start_date ? { entryDate: e.employment_start_date.slice(0, 10) } : {}),
  };
}

/** One of the organisation's mapped custom attributes on the person: exactly one scalar value, or the run stops. */
function applyAttribute(
  result: HrPerson,
  p: Person,
  field: string,
  reference: NonNullable<HrFieldMappings[keyof HrFieldMappings]>,
): void {
  const attrs = (p.custom_attributes ?? []).filter((a) => a[reference.by] === reference.key);
  // Missing and explicit empty are different: a missing configured source is not a deletion.
  if (attrs.length !== 1 || typeof attrs[0]!.value !== "string")
    throw new HttpError(
      409,
      "hr_mapping_invalid",
      "A configured HR attribute is missing, ambiguous or not a scalar value.",
    );
  const value = attrs[0]!.value.trim() || null;
  if (field === "managerId") result.managerExternalId = value;
  else if (field === "endDate") result.endDate = value;
  else if (field === "email") result.email = value?.toLowerCase() ?? null;
  else if (field === "firstName") result.firstName = value ?? "";
  else if (field === "lastName") result.lastName = value ?? "";
  else if (field === "status") {
    if (value !== "ACTIVE" && value !== "INACTIVE")
      throw new HttpError(409, "hr_mapping_invalid", "Map status to ACTIVE or INACTIVE.");
    result.active = value === "ACTIVE";
  } else result.fields[field as keyof HrPerson["fields"]] = value;
}

/** The person checked as a whole: valid dates, addresses and lengths, or the run stops; the name follows its parts. */
function checkedPerson(result: HrPerson): HrPerson {
  const checked = EmploymentFields.omit({ managerId: true }).partial().safeParse(result.fields);
  const end = z.iso.date().nullable().safeParse(result.endDate);
  const identity = z
    .object({
      firstName: z.string().min(1).max(60).optional(),
      lastName: z.string().max(60).optional(),
      email: z.email().nullable(),
    })
    .safeParse(result);
  if (!checked.success || !end.success || !identity.success)
    throw new HttpError(409, "hr_mapping_invalid", "An HR field has an invalid date, address or text length.");
  if (result.firstName !== undefined || result.lastName !== undefined)
    result.name = [result.firstName, result.lastName].filter(Boolean).join(" ") || null;
  result.fields = checked.data;
  return result;
}
