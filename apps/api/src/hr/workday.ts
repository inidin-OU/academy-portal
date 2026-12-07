import type { HrFieldMappings, HrSourceField } from "@academy/contracts";
import { providerCall } from "../integrations/http.js";
import { checkPeople, finishPerson, incomplete, text, today } from "./common.js";
import type { HrPerson, HrSource } from "./source.js";

const NAME = "Workday";

/**
 * The report's columns by their XML alias (ADR 0070), as the organisation names them in its
 * custom report: the first name of each is the one the set-up asks for.
 */
export const WORKDAY_COLUMNS = {
  id: ["Employee_ID", "Worker_ID"],
  email: ["Email", "Work_Email", "Email_Address", "Primary_Work_Email"],
  firstName: ["First_Name", "Legal_First_Name", "Preferred_First_Name"],
  lastName: ["Last_Name", "Legal_Last_Name", "Preferred_Last_Name"],
  name: ["Preferred_Name", "Full_Name", "Worker"],
  jobTitle: ["Business_Title", "Job_Title", "Job_Profile"],
  department: ["Department", "Supervisory_Organization", "Organization"],
  location: ["Location", "Work_Location"],
  entryDate: ["Hire_Date", "Original_Hire_Date", "Start_Date"],
  endDate: ["Termination_Date", "End_Date"],
  active: ["Active", "Active_Status", "Is_Active"],
  managerId: ["Manager_ID", "Manager_Employee_ID", "Supervisor_ID"],
} as const;

/**
 * A value as Workday's JSON report gives it: text, a number, or for references an object with
 * `Descriptor` (or `ID`), and a list for fields with several instances, of which the first counts.
 */
export function workdayValue(v: unknown): string | null {
  if (Array.isArray(v)) return workdayValue(v[0]);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return text(o.Descriptor) ?? text(o.descriptor) ?? text(o.ID) ?? text(o.id);
  }
  if (typeof v === "boolean") return v ? "1" : "0";
  return text(v);
}
/** Workday writes days with their zone ("2020-02-01-08:00"); the day is what counts. */
const day = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const ACTIVE = new Set(["1", "true", "yes", "y", "active"]);
const INACTIVE = new Set(["0", "false", "no", "n", "inactive", "terminated"]);

/**
 * Workday through a custom report shared as a web service (Report-as-a-Service), read as JSON
 * with an Integration System User. Everyone the report lists, terminated workers included.
 */
export class Workday implements HrSource {
  constructor(
    private readonly creds: { clientId: string; clientSecret: string },
    private readonly reportUrl: string,
    private readonly mappings: HrFieldMappings = {},
  ) {}

  private async entries(): Promise<Record<string, unknown>[]> {
    const url = new URL(this.reportUrl);
    url.searchParams.set("format", "json");
    const auth = {
      authorization: `Basic ${Buffer.from(`${this.creds.clientId}:${this.creds.clientSecret}`).toString("base64")}`,
    };
    const r = await providerCall<{ Report_Entry?: unknown }>(NAME, url.toString(), auth, {
      redirect: "error",
      timeoutMs: 120_000,
    });
    if (!Array.isArray(r?.Report_Entry)) throw incomplete(NAME);
    return r.Report_Entry as Record<string, unknown>[];
  }

  async check(): Promise<string> {
    const rows = await this.entries();
    return `${NAME} (${rows.length} rows)`;
  }

  /** The report's column aliases, never values. */
  async fields(): Promise<HrSourceField[]> {
    const names = new Set<string>();
    for (const e of await this.entries()) for (const k of Object.keys(e)) names.add(k);
    return [...names].sort().map((id) => ({ id, globalId: null, label: id, type: "column" }));
  }

  async people(): Promise<HrPerson[]> {
    const rows = await this.entries();
    const keys = new Set(rows.flatMap((e) => Object.keys(e)));
    const column = (names: readonly string[]) => names.find((n) => keys.has(n));
    const at = Object.fromEntries(Object.entries(WORKDAY_COLUMNS).map(([f, names]) => [f, column(names)])) as Record<
      keyof typeof WORKDAY_COLUMNS,
      string | undefined
    >;
    if (!at.id) throw incomplete(NAME);
    const get = (e: Record<string, unknown>, f: keyof typeof WORKDAY_COLUMNS) =>
      at[f] ? workdayValue(e[at[f]!]) : null;
    const now = today();
    return checkPeople(
      NAME,
      rows.map((e) => {
        const id = get(e, "id");
        if (!id) throw incomplete(NAME);
        const endDate = day(get(e, "endDate"));
        const flag = get(e, "active")?.toLowerCase();
        const first = get(e, "firstName");
        const person: HrPerson = {
          externalId: id,
          email: get(e, "email")?.toLowerCase() ?? null,
          name: get(e, "name"),
          ...(first ? { firstName: first.slice(0, 60) } : {}),
          ...(at.lastName ? { lastName: (get(e, "lastName") ?? "").slice(0, 60) } : {}),
          // Without an Active column, someone is employed until their last day.
          active: flag && (ACTIVE.has(flag) || INACTIVE.has(flag)) ? ACTIVE.has(flag) : !endDate || endDate >= now,
          endDate,
          fields: {
            employeeNumber: id,
            ...(at.jobTitle ? { jobTitle: get(e, "jobTitle") } : {}),
            ...(at.department ? { department: get(e, "department") } : {}),
            ...(at.location ? { location: get(e, "location") } : {}),
            ...(at.entryDate ? { entryDate: day(get(e, "entryDate")) } : {}),
          },
          ...(at.managerId ? { managerExternalId: get(e, "managerId") } : {}),
        };
        // Columns the organisation chose, by alias.
        const raw: Record<string, unknown> = {};
        for (const m of Object.values(this.mappings)) if (keys.has(m.key)) raw[m.key] = workdayValue(e[m.key]);
        return finishPerson(person, raw, this.mappings);
      }),
    );
  }
}
