import { describe, expect, it } from "vitest";
import type { GitCommitSummary } from "@academy/contracts";
import { graphRows } from "./git-graph";

const c = (sha: string, ...parents: string[]): GitCommitSummary => ({
  sha,
  parents,
  author: "Lea",
  date: "2026-11-03T10:00:00Z",
  subject: sha,
  refs: [],
});

describe("the history graph", () => {
  it("keeps a straight line in one column", () => {
    expect(graphRows([c("c", "b"), c("b", "a"), c("a")]).map((r) => r.col)).toEqual([0, 0, 0]);
  });

  it("puts a branch beside main and joins it at the merge", () => {
    // m merges f into main; f and b both come from a.
    const rows = graphRows([c("m", "b", "f"), c("f", "a"), c("b", "a"), c("a")]);
    expect(rows.map((r) => r.col)).toEqual([0, 1, 0, 0]);
    expect(rows[0]!.after).toEqual(["b", "f"]);
    // At a both lanes end in one commit.
    expect(rows[3]!.before).toEqual(["a", "a"]);
    expect(rows[3]!.after).toEqual([]);
  });

  it("starts a new lane for a branch tip that nothing above points at", () => {
    const rows = graphRows([c("x", "a"), c("y", "a"), c("a")]);
    expect(rows.map((r) => r.col)).toEqual([0, 1, 0]);
    // Nothing comes down into a tip.
    expect(rows[0]!.before).toEqual([]);
    expect(rows[1]!.before).toEqual(["a"]);
  });
});
