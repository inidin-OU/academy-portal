/** What a run checks on its way: the administrator, the snapshot, the preview's fingerprint and the local day. */
import { createHash } from "node:crypto";
import type { Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import type { HrPerson } from "../source.js";
import type { ConnectionRow } from "./types.js";

/** Calendar days, including employment exits, follow the connection's chosen local time. */
export function localTime(at: Date, zone: string): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return { day: `${part("year")}-${part("month")}-${part("day")}`, hour: Number(part("hour")) };
}

/** The refusal of a preview that no longer matches the connection or the people. */
export const stale = () =>
  new HttpError(409, "hr_preview_stale", "The connection or people changed. Create and confirm a new preview.");
/**
 * A hash of the value with its object keys sorted, so equal content gives an equal fingerprint.
 * Hash only: no second copy of personnel values is persisted with a preview.
 */
export function fingerprint(value: unknown): string {
  const canonical = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canonical)
      : v instanceof Date
        ? v.toISOString()
        : v && typeof v === "object"
          ? Object.fromEntries(
              Object.entries(v)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([k, x]) => [k, canonical(x)]),
            )
          : v;
  return createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
}

/** An ambiguous snapshot must not be used to find or suspend accounts. */
export function validatePeople(people: HrPerson[], matchBy: ConnectionRow["matchBy"]) {
  const ids = new Set<string>();
  const matches = new Set<string>();
  for (const p of people) {
    const key = matchBy === "email" ? p.email : p.fields.employeeNumber;
    if (!p.externalId || ids.has(p.externalId) || typeof p.active !== "boolean" || (key && matches.has(key)))
      throw new HttpError(
        409,
        "hr_incomplete_snapshot",
        "The HR system returned ambiguous people. No changes were applied.",
      );
    ids.add(p.externalId);
    if (key) matches.add(key);
  }
}

/** Refuses an actor who is no longer a current administrator of the organisation; system runs pass. */
export async function assertHrAdmin(tx: Tx, actorId?: string | null): Promise<void> {
  if (!actorId) return; // Scheduled/system work has no human actor.
  const [actor] = await tx`select id from users where id = ${actorId} and not external and erased_at is null
    and suspended_at is null and roles_can(roles, 'manageOrg')`;
  if (!actor) throw new HttpError(403, "forbidden", "current administrator permission required");
}
