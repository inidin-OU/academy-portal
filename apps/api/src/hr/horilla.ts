import type { HrFieldMappings } from "@academy/contracts";
import { providerCall } from "../integrations/http.js";
import { checkPeople, finishPerson, inBatches, incomplete, text } from "./common.js";
import type { HrPerson, HrSource } from "./source.js";

const NAME = "Horilla";

/**
 * Horilla's REST API (`horilla_api`, Django REST Framework): a JWT from `/api/auth/login/`, the
 * paginated employee list, and per person their record and work information (department, job
 * position, location, joining date, reporting manager). Horilla lists active employees only: an
 * archived employee drops out, and the platform's rule for people missing from two runs locks them.
 */
export class Horilla implements HrSource {
  private token: Promise<string> | null = null;

  constructor(
    private readonly creds: { clientId: string; clientSecret: string },
    private readonly base: string,
    private readonly mappings: HrFieldMappings = {},
  ) {}

  private async auth(): Promise<Record<string, string>> {
    this.token ??= providerCall<{ access?: string }>(
      NAME,
      `${this.base}/api/auth/login/`,
      {},
      {
        method: "POST",
        redirect: "error",
        body: { username: this.creds.clientId, password: this.creds.clientSecret },
      },
    ).then((r) => {
      if (!r?.access) throw incomplete(NAME);
      return r.access;
    });
    return { authorization: `Bearer ${await this.token}` };
  }

  private async get<T>(path: string): Promise<T> {
    return providerCall<T>(
      NAME,
      path.startsWith("https://") || path.startsWith("http://") ? path : `${this.base}${path}`,
      await this.auth(),
      { redirect: "error" },
    );
  }

  async check(): Promise<string> {
    const page = await this.get<{ count?: number }>("/api/employee/list/employees/?page=1");
    return `${NAME} (${typeof page?.count === "number" ? page.count : "?"} people)`;
  }

  async people(): Promise<HrPerson[]> {
    const list: { id: number; employee_work_info_id?: string | null }[] = [];
    const host = new URL(this.base).hostname;
    let next: string | null = "/api/employee/list/employees/?page=1";
    for (let pages = 0; next; pages++) {
      if (pages > 5000) throw incomplete(NAME);
      const page: { count?: number; next?: string | null; results?: unknown } = await this.get(next);
      if (!Array.isArray(page?.results)) throw incomplete(NAME);
      list.push(...(page.results as typeof list));
      // Follow `next` only on the same server, and over the connection's own address (a proxy may say http).
      if (page.next) {
        const url = new URL(page.next, `${this.base}/`);
        if (url.hostname !== host || !url.pathname.endsWith("/api/employee/list/employees/")) throw incomplete(NAME);
        next = new URL(`${url.pathname}${url.search}`, new URL(this.base).origin).href;
      } else next = null;
      if (typeof page.count === "number" && !next && list.length !== page.count) throw incomplete(NAME);
    }
    return checkPeople(
      NAME,
      await inBatches(list, 5, async (row) => {
        if (typeof row.id !== "number") throw incomplete(NAME);
        const e = await this.get<Record<string, unknown>>(`/api/employee/employees/${row.id}/`);
        const workId = text(e.employee_work_info_id) ?? text(row.employee_work_info_id);
        const w = workId
          ? await this.get<Record<string, unknown>>(
              `/api/employee/employee-work-information/${encodeURIComponent(workId)}/`,
            )
          : {};
        const person: HrPerson = {
          externalId: String(row.id),
          email: (text(w.email) ?? text(e.email))?.toLowerCase() ?? null,
          name: [text(e.employee_first_name), text(e.employee_last_name)].filter(Boolean).join(" ") || null,
          ...(text(e.employee_first_name) ? { firstName: text(e.employee_first_name)! } : {}),
          ...(e.employee_last_name !== undefined ? { lastName: text(e.employee_last_name) ?? "" } : {}),
          active: e.is_active !== false,
          endDate: null,
          fields: {
            jobTitle: text(w.job_position_name) ?? text(e.job_position_name),
            department: text(w.department_name) ?? text(e.department_name),
            location: text(w.location),
            employeeNumber: text(e.badge_id),
            ...(text(w.date_joining) ? { entryDate: text(w.date_joining)!.slice(0, 10) } : {}),
          },
          managerExternalId: text(w.reporting_manager_id),
        };
        return finishPerson(person, { ...e, ...w }, this.mappings);
      }),
    );
  }
}
