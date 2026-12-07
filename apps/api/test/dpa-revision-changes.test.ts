import { describe, expect, it } from "vitest";
import { DPA_CHANGES, DPA_VERSION, dpaBaseVersion, dpaRevisionChanges, versionOrder } from "../src/legal/dpa.js";
import { TERMS_CHANGES, TERMS_VERSION } from "../src/legal/terms.js";
import { changesSince } from "../src/modules/organisation/contract-duties.js";

/**
 * What the notice of a new version says changed (ADR 0377): the code's note on its version, for an
 * organisation that accepted an older one, and the operator's note on its revision of the facts.
 */
const op = (dpaRevision: string | null, dpaRevisionChanges: Record<string, unknown> | null = null) => ({
  dpaRevision,
  dpaRevisionChanges,
});
const OWN = "Annex 3, part A: a backup provider is added.";

describe("the operator's note on a revision", () => {
  it("is the entry for the current revision, trimmed; nothing without a revision or a text", () => {
    expect(dpaRevisionChanges(op("2", { "1": "old", "2": `  ${OWN} ` }))).toBe(OWN);
    expect(dpaRevisionChanges(op(null, { "1": OWN }))).toBeNull();
    expect(dpaRevisionChanges(op("2", { "1": OWN }))).toBeNull();
    expect(dpaRevisionChanges(op("2", { "2": "  " }))).toBeNull();
    expect(dpaRevisionChanges(op("2", { "2": 7 }))).toBeNull();
    expect(dpaRevisionChanges(op("2", null))).toBeNull();
  });

  it("the base version is the code's part of the version", () => {
    expect(dpaBaseVersion(`${DPA_VERSION}.12`)).toBe(DPA_VERSION);
    expect(dpaBaseVersion(DPA_VERSION)).toBe(DPA_VERSION);
  });
});

describe("what changed since the accepted version", () => {
  const code = DPA_CHANGES[DPA_VERSION]!;
  /** The code version before the current one. */
  const previous = Object.keys(DPA_CHANGES).sort(versionOrder).at(-2)!;

  it("a new code version without a revision: the code's note, as before", () => {
    expect(changesSince("dpa", DPA_VERSION, previous, op(null))).toBe(code);
    expect(changesSince("terms", TERMS_VERSION, Object.keys(TERMS_CHANGES).sort(versionOrder).at(-2)!, op(null))).toBe(
      TERMS_CHANGES[TERMS_VERSION] ?? null,
    );
  });

  it("a revision on the accepted code version: only the operator's note", () => {
    expect(changesSince("dpa", `${DPA_VERSION}.1`, DPA_VERSION, op("1", { "1": OWN }))).toBe(OWN);
    expect(changesSince("dpa", `${DPA_VERSION}.2`, `${DPA_VERSION}.1`, op("2", { "2": OWN }))).toBe(OWN);
  });

  it("a revision on a newer code version than the accepted one: both", () => {
    expect(changesSince("dpa", `${DPA_VERSION}.1`, previous, op("1", { "1": OWN }))).toBe(`${code} ${OWN}`);
  });

  it("names versions and revisions skipped on the way, and never one already accepted", () => {
    // The Terms accepted long ago: every note since, oldest first.
    const all = Object.keys(TERMS_CHANGES)
      .sort(versionOrder)
      .map((v) => TERMS_CHANGES[v]);
    expect(changesSince("terms", TERMS_VERSION, "2026-01-1", op(null))).toBe(all.join(" "));
    // The DPA's code went on twice since the accepted version: both notes.
    const twice = changesSince("dpa", DPA_VERSION, "2026-11-1", op(null))!;
    expect(twice.indexOf(DPA_CHANGES["2026-11-2"]!)).toBeGreaterThanOrEqual(0);
    expect(twice.indexOf(DPA_CHANGES["2026-11-2"]!)).toBeLessThan(twice.indexOf(DPA_CHANGES[DPA_VERSION]!));
    // Revision .1 accepted, now .3: the notes of .2 and .3.
    expect(
      changesSince("dpa", `${DPA_VERSION}.3`, `${DPA_VERSION}.1`, op("3", { "1": "one.", "2": "two.", "3": "three." })),
    ).toBe("two. three.");
    // New code, same revision: the code's notes since 2026-11-2, the revision's note was accepted already and doesn't come again.
    const newCode = changesSince("dpa", `${DPA_VERSION}.3`, "2026-11-2.3", op("3", { "3": "three." }))!;
    expect(newCode).toContain(code);
    expect(newCode).not.toContain("three.");
    expect(versionOrder("r2", "r10")).toBeLessThan(0);
  });

  it("nothing to say: never accepted, or a revision without a note", () => {
    expect(changesSince("dpa", `${DPA_VERSION}.1`, null, op("1", { "1": OWN }))).toBeNull();
    expect(changesSince("dpa", `${DPA_VERSION}.1`, DPA_VERSION, op("1"))).toBeNull();
  });
});
