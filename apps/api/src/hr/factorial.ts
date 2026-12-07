import { timingSafeEqual } from "node:crypto";
import type { HrEvidenceSettings, HrFieldMappings, HrSourceField } from "@academy/contracts";
import { ProviderError, providerCall } from "../integrations/http.js";
import { checkPeople, finishPerson, incomplete, text, today } from "./common.js";
import type { HrPerson, HrSource } from "./source.js";
import type { CourseMemo, EvidenceWriter, HrEvidence } from "./evidence.js";

const NAME = "Factorial";
export const FACTORIAL_URL = "https://api.factorialhr.com";
/** Factorial versions its API per quarter and supports each for a year. */
export const FACTORIAL_VERSION = "2026-10-01";
const PAGE = 100;

interface Page<T> {
  data?: T[];
  meta?: { has_next_page?: boolean; end_cursor?: string | null };
}
interface Employee {
  id: number | string;
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  preferred_name?: string | null;
  email?: string | null;
  login_email?: string | null;
  location_id?: number | string | null;
  manager_id?: number | string | null;
  company_identifier?: string | null;
  active?: boolean;
  terminated_on?: string | null;
  seniority_calculation_date?: string | null;
}
interface Team {
  id: number | string;
  name?: string | null;
  employee_ids?: (number | string)[] | null;
  depth?: number | null;
}
interface Location {
  id: number | string;
  name?: string | null;
}
interface ContractVersion {
  employee_id: number | string;
  job_title?: string | null;
  starts_on?: string | null;
  effective_on?: string | null;
}

/**
 * Factorial's public API (https://apidoc.factorialhr.com), version 2026-10-01, with a company API
 * key (`x-api-key`). Employees (active and terminated), their teams as department (the deepest
 * team when someone is in several), workplaces as location, and the contract version in force
 * today for job title and start. Every list is read page by page with Factorial's cursor.
 */
export class Factorial implements HrSource, EvidenceWriter {
  private staff: (Employee & { access_id?: string | number | null; company_id?: string | number | null })[] | null =
    null;

  constructor(
    private readonly creds: { clientSecret: string },
    private readonly base = FACTORIAL_URL,
    private readonly mappings: HrFieldMappings = {},
  ) {}

  private path(resource: string) {
    return `${this.base}/api/${FACTORIAL_VERSION}/resources/${resource}`;
  }

  private send<T>(method: "POST" | "PUT", resource: string, body: unknown): Promise<T> {
    return providerCall<T>(
      NAME,
      this.path(resource),
      { "x-api-key": this.creds.clientSecret },
      { method, body, redirect: "error" },
    );
  }

  /**
   * ADR 0074: the course as an external training of the academy (created once), the person's
   * membership in it and its completion day; with an author chosen, the certificate in their documents.
   * The training is found again by the id kept for the course (hr_evidence_courses), never by its
   * provider's name: trainings made under an earlier product name stay in use (ADR 0500).
   */
  async writeEvidence(e: HrEvidence, s: HrEvidenceSettings, memo: CourseMemo): Promise<string> {
    let trainingId = await memo.get(e.courseId);
    if (!trainingId) {
      const created = await this.send<{ id?: unknown; data?: { id?: unknown } }>("POST", "trainings/trainings", {
        name: e.course.slice(0, 200),
        code: `academy-${e.courseId.slice(0, 8)}`,
        description: e.product,
        external: true,
        external_provider: e.product,
        year: Number(e.completedAt.slice(0, 4)),
        attachments: [],
      });
      trainingId = text(created?.id) ?? text(created?.data?.id);
      if (!trainingId) throw incomplete(NAME);
      await memo.set(e.courseId, trainingId);
    }
    const training = trainingId;
    const find = async () =>
      (
        await this.all<{ id: string | number; employee_id?: string | number | null }>(
          "trainings/training_memberships",
          { training_id: training, employee_id: e.externalId },
        )
      ).find((m) => String(m.employee_id) === e.externalId);
    let membership = await find();
    if (!membership) {
      await this.send("POST", "trainings/training_memberships/bulk_create", {
        training_id: training,
        employee_ids: [e.externalId],
      });
      membership = await find();
      if (!membership) throw incomplete(NAME);
    }
    await this.send("PUT", `trainings/training_memberships/${encodeURIComponent(String(membership.id))}`, {
      id: String(membership.id),
      training_completed_at: e.completedAt,
    });
    let document = "";
    if (s.factorialAuthorEmail) {
      const pdf = await e.pdf?.();
      if (pdf) document = `/document:${await this.uploadCertificate(e, pdf, s.factorialAuthorEmail)}`;
    }
    return `training:${training}/membership:${membership.id}${document}`;
  }

  /** Into the person's own documents; Factorial wants a person as author and the company. */
  private async uploadCertificate(e: HrEvidence, pdf: Uint8Array, authorEmail: string): Promise<string> {
    this.staff ??= await this.all("employees/employees", { only_active: "false" });
    const author = this.staff.find((x) =>
      [x.email, x.login_email].some((m) => m?.toLowerCase() === authorEmail.toLowerCase()),
    );
    const owner = this.staff.find((x) => String(x.id) === e.externalId);
    if (!author?.access_id || !owner?.company_id)
      throw new ProviderError(NAME, 400, "the author of certificates is not an employee in Factorial");
    const form = new FormData();
    form.set("public", "false");
    form.set("space", "employee_my_documents");
    form.set("is_pending_assignment", "false");
    form.set("request_esignature", "false");
    form.set("employee_id", e.externalId);
    form.set("author_id", String(author.access_id));
    form.set("company_id", String(owner.company_id));
    form.set("file_filename", `${e.course} ${e.completedAt}.pdf`.slice(0, 200));
    form.set("file", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), "certificate.pdf");
    const r = await providerCall<{ id?: unknown; data?: { id?: unknown } }>(
      NAME,
      this.path("documents/documents"),
      { "x-api-key": this.creds.clientSecret },
      { method: "POST", raw: form, redirect: "error", timeoutMs: 60_000 },
    );
    return text(r?.id) ?? text(r?.data?.id) ?? "created";
  }

  /** Every page of a list, following `meta.end_cursor` while `has_next_page`. */
  private async all<T>(resource: string, params: Record<string, string> = {}): Promise<T[]> {
    const out: T[] = [];
    let after: string | null = null;
    for (let pages = 0; ; pages++) {
      if (pages > 2000) throw incomplete(NAME);
      const q = new URLSearchParams({ ...params, limit: String(PAGE), ...(after ? { after_id: after } : {}) });
      const page: Page<T> = await providerCall<Page<T>>(
        NAME,
        `${this.path(resource)}?${q}`,
        { "x-api-key": this.creds.clientSecret },
        { redirect: "error" },
      );
      if (!Array.isArray(page?.data)) throw incomplete(NAME);
      out.push(...page.data);
      if (!page.meta?.has_next_page) return out;
      const next = page.meta.end_cursor;
      if (!next || next === after) throw incomplete(NAME);
      after = next;
    }
  }

  async check(): Promise<string> {
    const page = await providerCall<Page<Employee>>(
      NAME,
      `${this.path("employees/employees")}?limit=1`,
      { "x-api-key": this.creds.clientSecret },
      { redirect: "error" },
    );
    if (!Array.isArray(page?.data)) throw incomplete(NAME);
    return `${NAME} (${page.data.length ? "people found" : "no people yet"})`;
  }

  /** The employee record's own fields, for choosing extra sources: names, never values. */
  async fields(): Promise<HrSourceField[]> {
    const page = await providerCall<Page<Record<string, unknown>>>(
      NAME,
      `${this.path("employees/employees")}?limit=1`,
      { "x-api-key": this.creds.clientSecret },
      { redirect: "error" },
    );
    const first = page?.data?.[0] ?? {};
    return Object.keys(first)
      .filter((k) => first[k] === null || typeof first[k] !== "object")
      .sort()
      .map((k) => ({ id: k, globalId: null, label: k, type: "field" }));
  }

  async people(): Promise<HrPerson[]> {
    const employees = await this.all<Employee>("employees/employees", { only_active: "false" });
    const teams = await this.all<Team>("teams/teams");
    const locations = new Map(
      (await this.all<Location>("locations/locations")).map((l) => [String(l.id), text(l.name)]),
    );
    const contracts = new Map(
      (await this.all<ContractVersion>("contracts/contract_versions", { date: today() })).map((c) => [
        String(c.employee_id),
        c,
      ]),
    );
    // One department per person: the most specific team they belong to.
    const teamOf = new Map<string, { name: string; depth: number }>();
    for (const t of teams) {
      const name = text(t.name);
      if (!name) continue;
      for (const id of t.employee_ids ?? []) {
        const current = teamOf.get(String(id));
        const depth = t.depth ?? 1;
        if (!current || depth > current.depth || (depth === current.depth && name.localeCompare(current.name) < 0))
          teamOf.set(String(id), { name, depth });
      }
    }
    return checkPeople(
      NAME,
      employees.map((e) => {
        const id = text(e.id);
        if (!id || typeof e.active !== "boolean") throw incomplete(NAME);
        const contract = contracts.get(id);
        const first = text(e.preferred_name) ?? text(e.first_name);
        const start = text(contract?.starts_on) ?? text(e.seniority_calculation_date);
        const person: HrPerson = {
          externalId: id,
          email: (text(e.email) ?? text(e.login_email))?.toLowerCase() ?? null,
          name: text(e.full_name),
          ...(first ? { firstName: first.slice(0, 60) } : {}),
          ...(e.last_name !== undefined ? { lastName: (text(e.last_name) ?? "").slice(0, 60) } : {}),
          active: e.active,
          endDate: text(e.terminated_on)?.slice(0, 10) ?? null,
          fields: {
            jobTitle: text(contract?.job_title),
            department: teamOf.get(id)?.name ?? null,
            location: e.location_id != null ? (locations.get(String(e.location_id)) ?? null) : null,
            employeeNumber: text(e.company_identifier),
            ...(start ? { entryDate: start.slice(0, 10) } : {}),
          },
          managerExternalId: text(e.manager_id),
        };
        return finishPerson(person, e as unknown as Record<string, unknown>, this.mappings);
      }),
    );
  }
}

/** Factorial sends the subscription's challenge back in `x-factorial-wh-challenge` on every delivery. */
export function verifyFactorialChallenge(header: string | undefined, secrets: string[]): boolean {
  if (!header) return false;
  const given = Buffer.from(header);
  return secrets.some((s) => {
    const want = Buffer.from(s);
    return want.length === given.length && timingSafeEqual(want, given);
  });
}
