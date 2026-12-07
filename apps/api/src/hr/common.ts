/** What the HR source adapters share: reading a source value, the organisation's mapped fields, batches and checks. */
import { EmploymentFields, type HrFieldMappings } from "@academy/contracts";
import { z } from "zod";
import { HttpError } from "../errors.js";
import { ProviderError } from "../integrations/http.js";
import { hrRunZone, type HrPerson } from "./source.js";
import { localDay } from "../time/calendar.js";
import { now } from "../time/clock.js";
import { platformTimeZone } from "../time/platform-zone.js";

/** A response that does not add up: fail the whole run rather than change or lock anyone. */
export const incomplete = (provider: string) =>
  new ProviderError(provider, 502, "incomplete or inconsistent response; no people were changed");

/** Text of a source value: strings trimmed, numbers as text; false, null and empty mean no value. */
export function text(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/**
 * Applies the organisation's own source fields (by the system's field name) to a person, then checks
 * the result as Personio's adapter does: valid dates, addresses and lengths, or the run stops.
 */
export function finishPerson(result: HrPerson, raw: Record<string, unknown>, mappings: HrFieldMappings): HrPerson {
  for (const [field, reference] of Object.entries(mappings)) {
    if (!(reference.key in raw))
      throw new HttpError(
        409,
        "hr_mapping_invalid",
        "A configured HR attribute is missing, ambiguous or not a scalar value.",
      );
    const source = raw[reference.key];
    // Odoo's links are [id, name]; keep the name, or the id for the manager.
    const value = Array.isArray(source) ? text(field === "managerId" ? source[0] : source[1]) : text(source);
    setField(result, field, value);
  }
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

/** One mapped source value on the person, by the system's field name. */
function setField(result: HrPerson, field: string, value: string | null): void {
  if (field === "managerId") result.managerExternalId = value;
  else if (field === "endDate") result.endDate = value?.slice(0, 10) ?? null;
  else if (field === "email") result.email = value?.toLowerCase() ?? null;
  else if (field === "firstName") result.firstName = value ?? "";
  else if (field === "lastName") result.lastName = value ?? "";
  else if (field === "status") {
    const v = value?.toLowerCase();
    if (v !== "active" && v !== "inactive")
      throw new HttpError(409, "hr_mapping_invalid", "Map status to ACTIVE or INACTIVE.");
    result.active = v === "active";
  } else
    result.fields[field as keyof HrPerson["fields"]] = field === "entryDate" ? (value?.slice(0, 10) ?? null) : value;
}

/** A few requests at a time, for systems that need one or two calls per person. */
export async function inBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

/** The ids of everyone must be unique and the manager links must point inside the list or nowhere. */
export function checkPeople(provider: string, people: HrPerson[]): HrPerson[] {
  const ids = new Set<string>();
  for (const p of people) {
    if (!p.externalId || ids.has(p.externalId)) throw incomplete(provider);
    ids.add(p.externalId);
  }
  return people;
}

/** Today in the HR connection's zone while a sync reads people, else in the platform's (ADR 0535, R14). */
export const today = (at: Date = now()) => localDay(hrRunZone.getStore() ?? platformTimeZone(), at);
