// The AI log's live refresh: a fresh first page goes in front, older pages stay.
import { describe, expect, it } from "vitest";
import type { LabModelCallView, LabModelLogView } from "@academy/contracts";
import { mergeNewest } from "./live-refresh";

const call = (id: number) => ({ id }) as LabModelCallView;
const page = (ids: number[], next: number | null, calls = ids.length): LabModelLogView => ({
  calls: ids.map(call),
  total: { calls, costEur: calls / 1000 },
  next,
});

describe("the AI log while a session runs", () => {
  it("takes the first page as it is when nothing was shown yet", () => {
    const first = page([3, 2, 1], null);
    expect(mergeNewest(null, first)).toBe(first);
  });

  it("puts new calls in front and keeps older pages the reader loaded, with their cursor", () => {
    const shown = page([20, 19, 18, 17, 16, 15], 15, 25);
    const merged = mergeNewest(shown, page([22, 21, 20], 20, 27));
    expect(merged.calls.map((c) => c.id)).toEqual([22, 21, 20, 19, 18, 17, 16, 15]);
    expect(merged.next).toBe(15);
    expect(merged.total.calls).toBe(27);
  });

  it("keeps the fresh page's cursor when it covers all that was shown", () => {
    const merged = mergeNewest(page([2, 1], null, 2), page([4, 3, 2, 1], null, 4));
    expect(merged.calls.map((c) => c.id)).toEqual([4, 3, 2, 1]);
    expect(merged.next).toBeNull();
  });
});
