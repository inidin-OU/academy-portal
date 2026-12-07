import type { AuditEntryView } from "@academy/contracts";
import { dayIn } from "@/lib/time-zone";

/** What the activity log's filter row holds: an action, a person ("" for all, "system" for none), a date range. */
export interface AuditFilter {
  action: string;
  person: string;
  /** `YYYY-MM-DD`, from the date fields; "" for open. */
  from: string;
  to: string;
}

export const NO_AUDIT_FILTER: AuditFilter = { action: "", person: "", from: "", to: "" };

/** The person key of an entry: the actor's id, or "system" when no person acted. */
export const auditPerson = (e: AuditEntryView) => e.actorId ?? "system";

/**
 * The loaded entries the filter leaves (the log has no filter in the API, so this works on what is
 * loaded; older entries come in with "Show older entries").
 */
/** The date fields are days in the viewer's `zone` (ADR 0535 addendum Z6), as the list shows the entries. */
export function filterAudit(entries: AuditEntryView[], f: AuditFilter, zone: string): AuditEntryView[] {
  return entries.filter((e) => {
    if (f.action && e.action !== f.action) return false;
    if (f.person && auditPerson(e) !== f.person) return false;
    const d = f.from || f.to ? dayIn(zone, new Date(e.createdAt)) : "";
    if (f.from && d < f.from) return false;
    if (f.to && d > f.to) return false;
    return true;
  });
}

/** The actions and people found in the loaded entries, for the filter's choices. */
export function auditChoices(entries: AuditEntryView[]) {
  const actions = [...new Set(entries.map((e) => e.action))].sort();
  const people = new Map<string, string | null>();
  for (const e of entries) people.set(auditPerson(e), e.actorName);
  return { actions, people: [...people.entries()] };
}
