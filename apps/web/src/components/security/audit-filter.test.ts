import { describe, expect, it } from "vitest";
import type { AuditEntryView } from "@academy/contracts";
import { NO_AUDIT_FILTER, auditChoices, filterAudit } from "./audit-filter";

const entry = (seq: number, action: string, actorId: string | null, createdAt: string): AuditEntryView => ({
  seq,
  actorId,
  actorName: actorId ? `Name ${actorId}` : null,
  action,
  target: null,
  details: {},
  createdAt,
  hash: "h",
  through: null,
});

// Midday, so the day is the same in the zones these tests filter in.
const entries = [
  entry(3, "user.invited", "a", "2026-11-20T12:00:00Z"),
  entry(2, "key.rotated", "b", "2026-11-10T12:00:00Z"),
  entry(1, "tenant.created", null, "2026-11-01T12:00:00Z"),
];

describe("filterAudit", () => {
  it("cuts the days in the viewer's zone: 23:30 UTC is the next day in Paris, the same in New York", () => {
    const late = [entry(9, "user.invited", "a", "2026-11-10T23:30:00Z")];
    expect(filterAudit(late, { ...NO_AUDIT_FILTER, from: "2026-11-11" }, "Europe/Paris")).toHaveLength(1);
    expect(filterAudit(late, { ...NO_AUDIT_FILTER, from: "2026-11-11" }, "America/New_York")).toHaveLength(0);
    expect(filterAudit(late, { ...NO_AUDIT_FILTER, to: "2026-11-10" }, "America/New_York")).toHaveLength(1);
  });

  it("keeps everything without a filter", () => {
    expect(filterAudit(entries, NO_AUDIT_FILTER, "Europe/Paris")).toHaveLength(3);
  });

  it("filters by action, person and days", () => {
    expect(
      filterAudit(entries, { ...NO_AUDIT_FILTER, action: "key.rotated" }, "Europe/Paris").map((e) => e.seq),
    ).toEqual([2]);
    expect(filterAudit(entries, { ...NO_AUDIT_FILTER, person: "system" }, "Europe/Paris").map((e) => e.seq)).toEqual([
      1,
    ]);
    expect(filterAudit(entries, { ...NO_AUDIT_FILTER, from: "2026-11-10" }, "Europe/Paris").map((e) => e.seq)).toEqual([
      3, 2,
    ]);
    expect(filterAudit(entries, { ...NO_AUDIT_FILTER, to: "2026-11-10" }, "Europe/Paris").map((e) => e.seq)).toEqual([
      2, 1,
    ]);
  });

  it("offers the actions and people found", () => {
    const { actions, people } = auditChoices(entries);
    expect(actions).toEqual(["key.rotated", "tenant.created", "user.invited"]);
    expect(people.map(([id]) => id)).toEqual(["a", "b", "system"]);
  });
});
