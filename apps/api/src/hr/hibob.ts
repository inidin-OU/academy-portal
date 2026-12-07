import { createHmac, timingSafeEqual } from "node:crypto";
import type { HrEvidenceSettings, HrEvidenceTargets, HrFieldMappings, HrSourceField } from "@academy/contracts";
import { ProviderError, providerCall } from "../integrations/http.js";
import { checkPeople, finishPerson, incomplete, text } from "./common.js";
import type { HrPerson, HrSource } from "./source.js";
import type { CourseMemo, EvidenceWriter, HrEvidence } from "./evidence.js";

const NAME = "HiBob";
export const HIBOB_URL = "https://api.hibob.com";
/** The fields read for everyone (dot notation, as Bob names them). */
const FIELDS = [
  "root.id",
  "root.email",
  "root.firstName",
  "root.surname",
  "root.displayName",
  "work.title",
  "work.department",
  "work.site",
  "work.reportsTo",
  "work.manager",
  "work.employeeIdInCompany",
  "work.startDate",
  "internal.status",
  "internal.terminationDate",
];

/**
 * A field's value in a Bob answer. Bob answers either nested (`{ work: { title } }`) or with
 * slash keys holding `{ value }` (`{ "/work/title": { value } }`); with `humanReadable: APPEND`
 * the readable form sits in `humanReadable`. Lists (department, site) are read in their
 * readable form, ids in their machine form.
 */
export function bobValue(e: Record<string, unknown>, path: string, readable = false): unknown {
  const nested = (obj: unknown) =>
    path
      .split(".")
      .reduce<unknown>(
        (cur, step) => (cur && typeof cur === "object" ? (cur as Record<string, unknown>)[step] : undefined),
        obj,
      );
  const slash = (obj: unknown) => {
    const entry =
      obj && typeof obj === "object" ? (obj as Record<string, unknown>)[`/${path.replace(/\./g, "/")}`] : undefined;
    return entry && typeof entry === "object" && "value" in (entry as object)
      ? (entry as { value: unknown }).value
      : entry;
  };
  if (readable) {
    const human = e.humanReadable;
    const v = nested(human) ?? slash(human);
    if (v !== undefined) return v;
  }
  return nested(e) ?? slash(e);
}
const managerOf = (e: Record<string, unknown>) => {
  const reportsTo = bobValue(e, "work.reportsTo");
  if (reportsTo && typeof reportsTo === "object") return text((reportsTo as { id?: unknown }).id);
  return text(reportsTo) ?? text(bobValue(e, "work.manager"));
};

/**
 * HiBob ("Bob", https://apidocs.hibob.com) through a service user (Basic auth with its id and
 * token) and `POST /v1/people/search`, including inactive employees, in one call. Bob's status
 * `Inactive` counts as gone; `internal.terminationDate` is the last day where Bob gives it.
 */
export class HiBob implements HrSource, EvidenceWriter {
  constructor(
    private readonly creds: { clientId: string; clientSecret: string },
    private readonly base = HIBOB_URL,
    private readonly mappings: HrFieldMappings = {},
  ) {}

  private auth() {
    return {
      authorization: `Basic ${Buffer.from(`${this.creds.clientId}:${this.creds.clientSecret}`).toString("base64")}`,
    };
  }

  private search(fields: string[], showInactive: boolean): Promise<{ employees?: unknown }> {
    return providerCall(NAME, `${this.base}/v1/people/search`, this.auth(), {
      method: "POST",
      redirect: "error",
      body: { fields, showInactive, humanReadable: "APPEND" },
    });
  }

  async check(): Promise<string> {
    const r = await this.search(["root.id"], false);
    if (!Array.isArray(r?.employees)) throw incomplete(NAME);
    return `${NAME} (${r.employees.length} active people)`;
  }

  /** Bob's field definitions (`GET /v1/company/people/fields`): ids and names, never values. */
  async fields(): Promise<HrSourceField[]> {
    const defs = await providerCall<unknown>(NAME, `${this.base}/v1/company/people/fields`, this.auth(), {
      redirect: "error",
    });
    if (!Array.isArray(defs)) throw incomplete(NAME);
    return (defs as { id?: unknown; name?: unknown; type?: unknown; jsonPath?: unknown }[])
      .flatMap((d) => {
        const id = text(d.jsonPath) ?? text(d.id);
        return id ? [{ id, globalId: null, label: text(d.name) ?? id, type: text(d.type) ?? "field" }] : [];
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  async people(): Promise<HrPerson[]> {
    const extra = Object.values(this.mappings)
      .map((m) => m.key)
      .filter((k) => !FIELDS.includes(k));
    const r = await this.search([...FIELDS, ...extra], true);
    if (!Array.isArray(r?.employees)) throw incomplete(NAME);
    return checkPeople(
      NAME,
      (r.employees as Record<string, unknown>[]).map((e) => {
        const id = text(bobValue(e, "root.id"));
        const status = text(bobValue(e, "internal.status"))?.toLowerCase();
        if (!id || (status !== "active" && status !== "inactive")) throw incomplete(NAME);
        const first = text(bobValue(e, "root.firstName"));
        const last = text(bobValue(e, "root.surname"));
        const start = text(bobValue(e, "work.startDate"));
        const person: HrPerson = {
          externalId: id,
          email: text(bobValue(e, "root.email"))?.toLowerCase() ?? null,
          name: text(bobValue(e, "root.displayName")),
          ...(first ? { firstName: first.slice(0, 60) } : {}),
          ...(bobValue(e, "root.surname") !== undefined ? { lastName: (last ?? "").slice(0, 60) } : {}),
          active: status === "active",
          endDate: text(bobValue(e, "internal.terminationDate"))?.slice(0, 10) ?? null,
          fields: {
            jobTitle: text(bobValue(e, "work.title", true)),
            department: text(bobValue(e, "work.department", true)),
            location: text(bobValue(e, "work.site", true)),
            employeeNumber: text(bobValue(e, "work.employeeIdInCompany")),
            ...(start ? { entryDate: start.slice(0, 10) } : {}),
          },
          managerExternalId: managerOf(e),
        };
        // Mapped fields by Bob's field id, in readable form.
        const raw: Record<string, unknown> = {};
        for (const m of Object.values(this.mappings)) raw[m.key] = bobValue(e, m.key, true) ?? null;
        return finishPerson(person, raw, this.mappings);
      }),
    );
  }

  /** Custom tables (`GET /v1/people/custom-tables/metadata`): their ids, names and columns, never values. */
  async evidenceTargets(): Promise<HrEvidenceTargets> {
    const r = await providerCall<unknown>(NAME, `${this.base}/v1/people/custom-tables/metadata`, this.auth(), {
      redirect: "error",
    });
    const list = (
      Array.isArray(r)
        ? r
        : r && typeof r === "object"
          ? ((r as { tables?: unknown; values?: unknown }).tables ?? (r as { values?: unknown }).values)
          : null
    ) as Record<string, unknown>[] | null;
    if (!Array.isArray(list)) throw incomplete(NAME);
    const tables = list.flatMap((t) => {
      const id = text(t.id),
        name = text(t.name) ?? id;
      const columns = (Array.isArray(t.columns) ? (t.columns as Record<string, unknown>[]) : []).flatMap((c) => {
        const cid = text(c.id);
        return cid ? [{ id: cid, name: text(c.name) ?? cid, type: text(c.type) ?? "text" }] : [];
      });
      return id && name ? [{ id, name, columns }] : [];
    });
    return { categories: [], tables };
  }

  /** ADR 0074: one entry in the organisation's custom table (course, completion, validity, score). */
  async writeEvidence(e: HrEvidence, s: HrEvidenceSettings, _memo: CourseMemo): Promise<string> {
    const cols = s.hibobColumns;
    if (!s.hibobTableId || !cols)
      throw new ProviderError(NAME, 400, "choose the custom table and its columns for trainings");
    const entry: Record<string, string | number> = { [cols.course]: e.course, [cols.completedAt]: e.completedAt };
    if (cols.validUntil && e.validUntil) entry[cols.validUntil] = e.validUntil;
    if (cols.score && e.score !== null) entry[cols.score] = Math.round(e.score * 100);
    await providerCall(
      NAME,
      `${this.base}/v1/people/custom-tables/${encodeURIComponent(e.externalId)}/${encodeURIComponent(s.hibobTableId)}`,
      this.auth(),
      { method: "POST", body: { values: [entry] }, redirect: "error" },
    );
    return `table:${s.hibobTableId}`;
  }
}

/** Bob signs each webhook: base64 HMAC-SHA512 of the body with the webhook's secret, in `Bob-Signature`. */
export function verifyBobSignature(raw: Buffer, signature: string | undefined, secrets: string[]): boolean {
  if (!signature || signature.length > 200) return false;
  const given = Buffer.from(signature.trim(), "base64");
  return secrets.some((s) => {
    const want = createHmac("sha512", s).update(raw).digest();
    return want.length === given.length && timingSafeEqual(want, given);
  });
}
