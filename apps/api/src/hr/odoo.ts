import type { HrEvidenceSettings, HrFieldMappings, HrSourceField } from "@academy/contracts";
import { ProviderError, providerCall } from "../integrations/http.js";
import { checkPeople, finishPerson, incomplete, text } from "./common.js";
import type { HrPerson, HrSource } from "./source.js";
import type { CourseMemo, EvidenceWriter, HrEvidence } from "./evidence.js";

const NAME = "Odoo";
const PAGE = 500;
/** Read when the installed modules have them: the departure date is in `hr`, the contract start in `hr_contract`. */
const WANTED = [
  "name",
  "work_email",
  "job_title",
  "job_id",
  "department_id",
  "work_location_id",
  "parent_id",
  "active",
  "departure_date",
  "first_contract_date",
  "contract_date_start",
];

type Domain = unknown[];
interface Kwargs {
  fields?: string[];
  attributes?: string[];
  context?: Record<string, unknown>;
  limit?: number;
  offset?: number;
  order?: string;
}

/**
 * Odoo's `hr.employee`, for the two newest major versions. Odoo 19 answers the JSON-2 API
 * (`/json/2/<model>/<method>`, API key as bearer); Odoo 18 the JSON-RPC API (`/jsonrpc`, with login
 * and API key), which Odoo 19 still serves until its removal (Odoo 22). Archived employees count
 * as having left.
 */
export class Odoo implements HrSource, EvidenceWriter {
  private mode: Promise<"json2" | { uid: number }> | null = null;

  constructor(
    private readonly creds: { clientId: string; clientSecret: string },
    private readonly base: string,
    private readonly database: string,
    private readonly mappings: HrFieldMappings = {},
  ) {}

  private rpc<T>(service: string, method: string, args: unknown[]): Promise<T> {
    return providerCall<{ result?: T; error?: { message?: string; data?: { message?: string } } }>(
      NAME,
      `${this.base}/jsonrpc`,
      {},
      {
        method: "POST",
        redirect: "error",
        body: { jsonrpc: "2.0", method: "call", params: { service, method, args }, id: 1 },
      },
    ).then((r) => {
      if (r?.error) {
        const message = r.error.data?.message ?? r.error.message ?? "error";
        throw new ProviderError(NAME, /access|denied|authenticat/i.test(message) ? 403 : 502, message);
      }
      return r!.result as T;
    });
  }

  /** JSON-2 where the server has it, else a JSON-RPC session; decided once. */
  private connect() {
    return (this.mode ??= (async () => {
      try {
        await providerCall(NAME, `${this.base}/json/2/hr.employee/search_count`, this.bearer(), {
          method: "POST",
          redirect: "error",
          body: { domain: [] },
        });
        return "json2" as const;
      } catch (err) {
        if (!(err instanceof ProviderError) || err.status !== 404) throw err;
      }
      const uid = await this.rpc<number | false>("common", "authenticate", [
        this.database,
        this.creds.clientId,
        this.creds.clientSecret,
        {},
      ]);
      if (!uid) throw new ProviderError(NAME, 401, "login or API key not accepted");
      return { uid };
    })());
  }

  private bearer() {
    return { authorization: `bearer ${this.creds.clientSecret}`, "x-odoo-database": this.database };
  }

  private async call<T>(method: string, args: unknown[], kwargs: Kwargs): Promise<T> {
    const mode = await this.connect();
    if (mode === "json2") {
      const body =
        method === "search_read" ? { domain: args[0], ...kwargs } : method === "fields_get" ? kwargs : { ...kwargs };
      return providerCall<T>(NAME, `${this.base}/json/2/hr.employee/${method}`, this.bearer(), {
        method: "POST",
        redirect: "error",
        body,
      });
    }
    return this.rpc<T>("object", "execute_kw", [
      this.database,
      mode.uid,
      this.creds.clientSecret,
      "hr.employee",
      method,
      args,
      kwargs,
    ]);
  }

  /** Any model, for writing evidence: JSON-2 names the arguments, JSON-RPC passes them in order. */
  private async model<T>(
    model: string,
    method: "create" | "search_read",
    json2: Record<string, unknown>,
    args: unknown[],
    kwargs: Kwargs = {},
  ): Promise<T> {
    const mode = await this.connect();
    if (mode === "json2")
      return providerCall<T>(NAME, `${this.base}/json/2/${model}/${method}`, this.bearer(), {
        method: "POST",
        redirect: "error",
        body: json2,
      });
    return this.rpc<T>("object", "execute_kw", [
      this.database,
      mode.uid,
      this.creds.clientSecret,
      model,
      method,
      args,
      kwargs,
    ]);
  }

  /**
   * ADR 0074: the training as a line of the employee's résumé (type "Training" where the database
   * has it), and the certificate as an attachment of the employee.
   */
  async writeEvidence(e: HrEvidence, _s: HrEvidenceSettings, _memo: CourseMemo): Promise<string> {
    const employee = Number(e.externalId);
    if (!Number.isInteger(employee)) throw incomplete(NAME);
    const domain = [["name", "ilike", "train"]];
    const [type] = await this.model<{ id: number }[]>(
      "hr.resume.line.type",
      "search_read",
      { domain, fields: ["id"], limit: 1 },
      [domain],
      { fields: ["id"], limit: 1 },
    );
    const description = [e.product, e.score !== null ? `${Math.round(e.score * 100)} %` : null, e.certificateUrl]
      .filter(Boolean)
      .join(" · ");
    const line = {
      employee_id: employee,
      name: e.course.slice(0, 200),
      date_start: e.completedAt,
      date_end: e.validUntil ?? false,
      description,
      ...(type ? { line_type_id: type.id } : {}),
    };
    const created = await this.model<number[] | number>("hr.resume.line", "create", { vals_list: [line] }, [[line]]);
    const id = Array.isArray(created) ? created[0] : created;
    const pdf = await e.pdf?.();
    if (pdf) {
      const file = {
        name: `${e.course} ${e.completedAt}.pdf`.slice(0, 200),
        type: "binary",
        datas: Buffer.from(pdf).toString("base64"),
        res_model: "hr.employee",
        res_id: employee,
        mimetype: "application/pdf",
      };
      await this.model("ir.attachment", "create", { vals_list: [file] }, [[file]]);
    }
    return `resume-line:${id ?? "created"}`;
  }

  async check(): Promise<string> {
    const mode = await this.connect();
    await this.call("search_read", [[]], { fields: ["name"], limit: 1 });
    return `${NAME} (${mode === "json2" ? "JSON-2" : "JSON-RPC"})`;
  }

  private definitions() {
    return this.call<Record<string, { string?: string; type?: string }>>("fields_get", [], {
      attributes: ["string", "type"],
    });
  }

  async fields(): Promise<HrSourceField[]> {
    const defs = await this.definitions();
    return Object.entries(defs)
      .filter(([, d]) => ["char", "selection", "date", "many2one", "integer"].includes(d.type ?? ""))
      .map(([id, d]) => ({ id, globalId: null, label: d.string || id, type: d.type! }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  async people(): Promise<HrPerson[]> {
    const defs = await this.definitions();
    const has = (f: string) => f in defs;
    const mapped = Object.values(this.mappings).map((m) => m.key);
    for (const key of mapped) if (!has(key)) throw incomplete(NAME);
    const fields = [...new Set([...WANTED.filter(has), ...mapped])];
    const rows: Record<string, unknown>[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const domain: Domain = [];
      const page = await this.call<unknown>("search_read", [domain], {
        fields,
        context: { active_test: false },
        limit: PAGE,
        offset,
        order: "id",
      });
      if (!Array.isArray(page)) throw incomplete(NAME);
      rows.push(...(page as Record<string, unknown>[]));
      if (page.length < PAGE) break;
      if (rows.length > 100_000) throw incomplete(NAME);
    }
    const link = (v: unknown, part: 0 | 1) => (Array.isArray(v) ? text(v[part]) : null);
    return checkPeople(
      NAME,
      rows.map((r) => {
        if (typeof r.id !== "number" || typeof r.active !== "boolean") throw incomplete(NAME);
        const start = text(r.first_contract_date) ?? text(r.contract_date_start);
        const person: HrPerson = {
          externalId: String(r.id),
          email: text(r.work_email)?.toLowerCase() ?? null,
          name: text(r.name),
          active: r.active,
          endDate: text(r.departure_date)?.slice(0, 10) ?? null,
          fields: {
            jobTitle: text(r.job_title) ?? link(r.job_id, 1),
            department: link(r.department_id, 1),
            ...(has("work_location_id") ? { location: link(r.work_location_id, 1) } : {}),
            ...(start ? { entryDate: start.slice(0, 10) } : {}),
          },
          managerExternalId: link(r.parent_id, 0),
        };
        return finishPerson(person, r, this.mappings);
      }),
    );
  }
}
