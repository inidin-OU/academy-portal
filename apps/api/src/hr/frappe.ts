// Frappe HRMS and ERPNext as an HR source: employees through the Frappe REST API, and its signed webhooks.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { HrEvidenceSettings, HrFieldMappings, HrSourceField } from "@academy/contracts";
import { providerCall } from "../integrations/http.js";
import { checkPeople, finishPerson, incomplete, text } from "./common.js";
import type { HrPerson, HrSource } from "./source.js";
import type { CourseMemo, EvidenceWriter, HrEvidence } from "./evidence.js";
import { warnIgnored } from "../logging/ignored.js";

const NAME = "Frappe HRMS";
const PAGE = 200;
const FIELDS = [
  "name",
  "first_name",
  "last_name",
  "employee_name",
  "status",
  "prefered_email",
  "company_email",
  "personal_email",
  "department",
  "designation",
  "branch",
  "date_of_joining",
  "relieving_date",
  "reports_to",
];

/**
 * Frappe HRMS (and ERPNext) through the Frappe REST API: the `Employee` doctype, read with an API
 * key and secret (`Authorization: token key:secret`), every status included so leavers are seen.
 */
export class FrappeHr implements HrSource, EvidenceWriter {
  constructor(
    private readonly creds: { clientId: string; clientSecret: string },
    private readonly base: string,
    private readonly mappings: HrFieldMappings = {},
  ) {}

  private get<T>(path: string): Promise<T> {
    return providerCall<T>(
      NAME,
      `${this.base}${path}`,
      { authorization: `token ${this.creds.clientId}:${this.creds.clientSecret}` },
      { redirect: "error" },
    );
  }

  /** Every record of a doctype, page by page. */
  private async all(doctype: string, fields: string[], filters?: unknown[]): Promise<Record<string, unknown>[]> {
    const out: Record<string, unknown>[] = [];
    for (let start = 0; ; start += PAGE) {
      const q = new URLSearchParams({
        fields: JSON.stringify(fields),
        limit_start: String(start),
        limit_page_length: String(PAGE),
        order_by: "name asc",
      });
      if (filters) q.set("filters", JSON.stringify(filters));
      const page = await this.get<{ data?: unknown }>(`/api/resource/${encodeURIComponent(doctype)}?${q}`);
      if (!Array.isArray(page?.data)) throw incomplete(NAME);
      out.push(...(page.data as Record<string, unknown>[]));
      if (page.data.length < PAGE) return out;
      if (out.length > 100_000) throw incomplete(NAME);
    }
  }

  private auth() {
    return { authorization: `token ${this.creds.clientId}:${this.creds.clientSecret}` };
  }

  /**
   * ADR 0074: a comment on the Employee record (course, day, validity) and the certificate as a
   * private file attached to it.
   */
  async writeEvidence(e: HrEvidence, _s: HrEvidenceSettings, _memo: CourseMemo): Promise<string> {
    const pdf = await e.pdf?.();
    let file = "";
    if (pdf) {
      const form = new FormData();
      form.set("doctype", "Employee");
      form.set("docname", e.externalId);
      form.set("is_private", "1");
      form.set(
        "file",
        new Blob([new Uint8Array(pdf)], { type: "application/pdf" }),
        `${e.course} ${e.completedAt}.pdf`.slice(0, 140),
      );
      const r = await providerCall<{ message?: { name?: unknown } }>(
        NAME,
        `${this.base}/api/method/upload_file`,
        this.auth(),
        { method: "POST", raw: form, redirect: "error", timeoutMs: 60_000 },
      );
      file = `/file:${text(r?.message?.name) ?? "created"}`;
    }
    const lines = [
      `Training completed: ${e.course}`,
      `Completed on ${e.completedAt}`,
      e.validUntil ? `Valid until ${e.validUntil}` : null,
      e.score !== null ? `Score ${Math.round(e.score * 100)} %` : null,
      e.certificateUrl,
      e.product,
    ].filter(Boolean);
    const escape = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const c = await providerCall<{ data?: { name?: unknown } }>(
      NAME,
      `${this.base}/api/resource/Comment`,
      this.auth(),
      {
        method: "POST",
        redirect: "error",
        body: {
          comment_type: "Comment",
          reference_doctype: "Employee",
          reference_name: e.externalId,
          content: lines.map((l) => `<p>${escape(l!)}</p>`).join(""),
        },
      },
    );
    return `comment:${text(c?.data?.name) ?? "created"}${file}`;
  }

  async check(): Promise<string> {
    const me = await this.get<{ message?: string }>("/api/method/frappe.auth.get_logged_user");
    await this.get(`/api/resource/Employee?limit_page_length=1`);
    return `${NAME} (${me?.message ?? "connected"})`;
  }

  /** Standard and custom fields of Employee: definitions only. */
  async fields(): Promise<HrSourceField[]> {
    const doc = await this.get<{ data?: { fields?: { fieldname?: string; label?: string; fieldtype?: string }[] } }>(
      "/api/resource/DocType/Employee",
    );
    const custom = await this.all("Custom Field", ["fieldname", "label", "fieldtype"], [["dt", "=", "Employee"]]).catch(
      warnIgnored(
        "hr.frappe-custom-fields",
        "Frappe's custom fields couldn't be read: only the standard ones are offered",
        [],
      ),
    );
    const rows = [
      ...(doc?.data?.fields ?? []),
      ...custom.map((c) => ({
        fieldname: text(c.fieldname) ?? undefined,
        label: text(c.label) ?? undefined,
        fieldtype: text(c.fieldtype) ?? undefined,
      })),
    ];
    const data = ["Data", "Select", "Link", "Date", "Int", "Small Text"];
    return rows
      .filter((f) => f.fieldname && data.includes(f.fieldtype ?? ""))
      .map((f) => ({ id: f.fieldname!, globalId: null, label: f.label || f.fieldname!, type: f.fieldtype! }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  async people(): Promise<HrPerson[]> {
    const extra = Object.values(this.mappings)
      .map((m) => m.key)
      .filter((k) => !FIELDS.includes(k));
    const employees = await this.all("Employee", [...FIELDS, ...extra]);
    // Departments are named "Sales - ACME"; show their own name.
    const departments = new Map(
      (await this.all("Department", ["name", "department_name"])).map((d) => [text(d.name), text(d.department_name)]),
    );
    return checkPeople(
      NAME,
      employees.map((e) => {
        const id = text(e.name);
        if (!id) throw incomplete(NAME);
        const department = text(e.department);
        const status = text(e.status);
        if (!status) throw incomplete(NAME);
        const person: HrPerson = {
          externalId: id,
          email: (text(e.prefered_email) ?? text(e.company_email) ?? text(e.personal_email))?.toLowerCase() ?? null,
          name: text(e.employee_name),
          ...(text(e.first_name) ? { firstName: text(e.first_name)! } : {}),
          ...(e.last_name !== undefined ? { lastName: text(e.last_name) ?? "" } : {}),
          active: status === "Active",
          endDate: text(e.relieving_date)?.slice(0, 10) ?? null,
          fields: {
            jobTitle: text(e.designation),
            department: department ? (departments.get(department) ?? department) : null,
            location: text(e.branch),
            ...(text(e.date_of_joining) ? { entryDate: text(e.date_of_joining)!.slice(0, 10) } : {}),
          },
          managerExternalId: text(e.reports_to),
        };
        return finishPerson(person, e, this.mappings);
      }),
    );
  }
}

/**
 * Frappe webhooks sign the exact body: base64 HMAC-SHA256 with the webhook's secret, in
 * `X-Frappe-Webhook-Signature`. Both the current and, for a week, the previous secret count.
 */
export function verifyFrappeSignature(raw: Buffer, signature: string | undefined, secrets: string[]): boolean {
  if (!signature || signature.length > 200) return false;
  const given = Buffer.from(signature, "base64");
  return secrets.some((secret) => {
    const expected = createHmac("sha256", secret).update(raw).digest();
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}
