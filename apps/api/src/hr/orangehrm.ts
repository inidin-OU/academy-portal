/** The OrangeHRM source: its one-time authorisation, the token exchange and the people it lists. */
import { createHash, randomBytes } from "node:crypto";
import type { HrFieldMappings } from "@academy/contracts";
import { ProviderError, providerCall } from "../integrations/http.js";
import { checkPeople, finishPerson, inBatches, incomplete, text, today } from "./common.js";
import type { HrPerson, HrSource } from "./source.js";

const NAME = "OrangeHRM";
const PAGE = 50;

/** The OAuth client of OrangeHRM, and the refresh token once an administrator allowed access. */
export interface OrangeCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken?: string;
}

/** PKCE for the one-time authorisation (RFC 7636, S256). */
export function pkce(): { verifier: string; challenge: string; state: string } {
  const verifier = randomBytes(32).toString("base64url");
  return {
    verifier,
    challenge: createHash("sha256").update(verifier).digest("base64url"),
    state: randomBytes(24).toString("base64url"),
  };
}
/** The address where an administrator allows the platform access to OrangeHRM (authorisation code with PKCE). */
export function orangeAuthorizeUrl(
  base: string,
  clientId: string,
  redirectUri: string,
  state: string,
  challenge: string,
): string {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `${base}/oauth2/authorize?${q}`;
}

interface Tokens {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
}
function token(base: string, form: Record<string, string>): Promise<Tokens> {
  return providerCall<Tokens>(
    NAME,
    `${base}/oauth2/token`,
    {},
    {
      method: "POST",
      redirect: "error",
      raw: Buffer.from(new URLSearchParams(form).toString()),
      contentType: "application/x-www-form-urlencoded",
    },
  );
}

/** The administrator's code, once, for the first refresh token. */
export async function orangeExchangeCode(
  base: string,
  creds: OrangeCredentials,
  code: string,
  redirectUri: string,
  verifier: string,
): Promise<string> {
  const t = await token(base, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    code_verifier: verifier,
  });
  if (!t.refresh_token || !t.access_token) throw incomplete(NAME);
  return t.refresh_token;
}

interface Employee {
  empNumber: number;
  firstName?: string | null;
  lastName?: string | null;
  employeeId?: string | null;
  terminationId?: number | null;
  jobTitle?: { title?: string | null } | null;
  subunit?: { name?: string | null } | null;
  supervisors?: { empNumber?: number }[] | null;
}

/**
 * OrangeHRM 5 through its REST API v2. OrangeHRM grants API access only through OAuth 2.0
 * authorisation codes, so an administrator allows access once; the refresh token it gives is
 * stored encrypted and replaced with each new one OrangeHRM issues. People come from
 * `pim/employees` (current and past), with their job details (location, joining and termination
 * dates) and contact details (work email).
 */
export class OrangeHrm implements HrSource {
  private access: Promise<string> | null = null;

  constructor(
    private readonly creds: OrangeCredentials,
    private readonly base: string,
    private readonly mappings: HrFieldMappings,
    /** Saves the refresh token OrangeHRM issued in its place. */
    private readonly rotate: (refreshToken: string) => Promise<void>,
  ) {}

  private auth(): Promise<string> {
    return (this.access ??= (async () => {
      if (!this.creds.refreshToken) throw new ProviderError(NAME, 401, "access to OrangeHRM has not been allowed yet");
      const t = await token(this.base, {
        grant_type: "refresh_token",
        refresh_token: this.creds.refreshToken,
        client_id: this.creds.clientId,
        client_secret: this.creds.clientSecret,
      });
      if (!t.access_token) throw incomplete(NAME);
      if (t.refresh_token && t.refresh_token !== this.creds.refreshToken) {
        await this.rotate(t.refresh_token);
        this.creds.refreshToken = t.refresh_token;
      }
      return t.access_token;
    })());
  }

  private async get<T>(path: string): Promise<T> {
    return providerCall<T>(
      NAME,
      `${this.base}${path}`,
      { authorization: `Bearer ${await this.auth()}` },
      { redirect: "error" },
    );
  }

  async check(): Promise<string> {
    const page = await this.get<{ meta?: { total?: number } }>(
      "/api/v2/pim/employees?limit=1&offset=0&includeEmployees=currentAndPast",
    );
    return `${NAME} (${page?.meta?.total ?? "?"} people)`;
  }

  async people(): Promise<HrPerson[]> {
    const list: Employee[] = [];
    let total: number | null = null;
    for (let offset = 0; total === null || offset < total; offset += PAGE) {
      const q = new URLSearchParams({
        limit: String(PAGE),
        offset: String(offset),
        model: "detailed",
        includeEmployees: "currentAndPast",
        sortField: "employee.empNumber",
        sortOrder: "ASC",
      });
      const page = await this.get<{ data?: unknown; meta?: { total?: unknown } }>(`/api/v2/pim/employees?${q}`);
      if (!Array.isArray(page?.data) || typeof page.meta?.total !== "number") throw incomplete(NAME);
      total = page.meta.total;
      list.push(...(page.data as Employee[]));
      if (!page.data.length) break;
      if (offset > 100_000) throw incomplete(NAME);
    }
    if (list.length !== total) throw incomplete(NAME);
    const day = today();
    return checkPeople(
      NAME,
      await inBatches(list, 5, async (e) => {
        if (typeof e.empNumber !== "number") throw incomplete(NAME);
        const [job, contact] = await Promise.all([
          this.get<{ data?: JobDetails }>(`/api/v2/pim/employees/${e.empNumber}/job-details`),
          // OrangeHRM's own path is singular here.
          this.get<{ data?: ContactDetails }>(`/api/v2/pim/employee/${e.empNumber}/contact-details`),
        ]);
        if (!job?.data || !contact?.data) throw incomplete(NAME);
        const person = orangePerson(e, job.data, contact.data, day);
        return finishPerson(person, { ...e, ...job.data, ...contact.data } as Record<string, unknown>, this.mappings);
      }),
    );
  }
}

/** An employee's job details as OrangeHRM gives them. */
interface JobDetails {
  joinedDate?: string | null;
  location?: { name?: string | null } | null;
  employeeTerminationRecord?: { date?: string | null } | null;
}

/** An employee's contact details as OrangeHRM gives them. */
interface ContactDetails {
  workEmail?: string | null;
  otherEmail?: string | null;
}

/** The person from an employee with their job and contact details, before the organisation's own fields. */
function orangePerson(e: Employee, job: JobDetails, contact: ContactDetails, day: string): HrPerson {
  const endDate = text(job.employeeTerminationRecord?.date)?.slice(0, 10) ?? null;
  return {
    externalId: String(e.empNumber),
    email: (text(contact.workEmail) ?? text(contact.otherEmail))?.toLowerCase() ?? null,
    name: [text(e.firstName), text(e.lastName)].filter(Boolean).join(" ") || null,
    ...(text(e.firstName) ? { firstName: text(e.firstName)! } : {}),
    ...(e.lastName !== undefined ? { lastName: text(e.lastName) ?? "" } : {}),
    // A termination recorded ahead of time still counts as employed until that day.
    active: e.terminationId == null || (!!endDate && endDate >= day),
    endDate,
    fields: {
      jobTitle: text(e.jobTitle?.title),
      department: text(e.subunit?.name),
      location: text(job.location?.name),
      employeeNumber: text(e.employeeId),
      ...(text(job.joinedDate) ? { entryDate: text(job.joinedDate)!.slice(0, 10) } : {}),
    },
    managerExternalId: e.supervisors?.length ? text(e.supervisors[0]!.empNumber) : null,
  };
}
