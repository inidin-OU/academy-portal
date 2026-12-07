import { describe, expect, it } from "vitest";
import { BKT_DEFAULTS, MASTERED, bktUpdate } from "../src/adaptive/bkt.js";
import { intervalDays, retrievability, review } from "../src/adaptive/fsrs.js";

describe("BKT", () => {
  it("rises with correct answers and falls with wrong ones", () => {
    const up = bktUpdate(BKT_DEFAULTS.init, true);
    const down = bktUpdate(BKT_DEFAULTS.init, false);
    expect(up).toBeGreaterThan(BKT_DEFAULTS.init);
    expect(down).toBeLessThan(up);
    // The learning rate means even a wrong answer leaves some chance of having learned.
    expect(down).toBeGreaterThan(BKT_DEFAULTS.learn - 0.01);
  });

  it("reaches mastery after a run of correct answers, but not after one", () => {
    let p = BKT_DEFAULTS.init;
    p = bktUpdate(p, true);
    expect(p).toBeLessThan(MASTERED);
    for (let i = 0; i < 4; i++) p = bktUpdate(p, true);
    expect(p).toBeGreaterThanOrEqual(MASTERED);
    // A slip from mastery costs something but does not erase it.
    const slipped = bktUpdate(p, false);
    expect(slipped).toBeLessThan(p);
    expect(slipped).toBeGreaterThan(0.5);
  });

  it("stays within (0, 1)", () => {
    let p = 0.5;
    for (let i = 0; i < 50; i++) p = bktUpdate(p, true);
    expect(p).toBeLessThan(1);
    for (let i = 0; i < 50; i++) p = bktUpdate(p, false);
    expect(p).toBeGreaterThan(0);
  });
});

describe("FSRS", () => {
  it("starts stability from the first rating", () => {
    expect(review(undefined, 1, 0).stability).toBeCloseTo(0.40255);
    expect(review(undefined, 3, 0).stability).toBeCloseTo(3.173);
    expect(review(undefined, 1, 0).difficulty).toBeGreaterThan(review(undefined, 4, 0).difficulty);
  });

  it("grows stability on successful reviews and shrinks it on lapses", () => {
    const first = review(undefined, 3, 0);
    const second = review(first, 3, intervalDays(first.stability));
    expect(second.stability).toBeGreaterThan(first.stability * 1.5);
    const lapse = review(second, 1, intervalDays(second.stability));
    expect(lapse.stability).toBeLessThan(second.stability);
    expect(lapse.difficulty).toBeGreaterThan(second.difficulty);
  });

  it("schedules reviews at 90% retention", () => {
    expect(retrievability(10, 10)).toBeCloseTo(0.9, 5);
    expect(intervalDays(10)).toBeCloseTo(10, 5);
    expect(intervalDays(10_000)).toBe(365);
  });
});

import { planCourse, topoOrder, type PlannerLo, type PlannerMastery } from "../src/adaptive/planner.js";

describe("planner", () => {
  const skills = [
    { key: "ingress", name: "Ingress", prerequisiteKeys: ["services"] },
    { key: "services", name: "Services", prerequisiteKeys: ["pods"] },
    { key: "pods", name: "Pods", prerequisiteKeys: [] },
  ];
  // Authored order puts Ingress first; the planner should not.
  const los: PlannerLo[] = [
    { id: "lo-ingress", title: "Ingress", type: "video", skillKeys: ["ingress"], completed: false },
    { id: "lo-intro", title: "Welcome", type: "reading", skillKeys: [], completed: false },
    { id: "lo-services", title: "Services", type: "reading", skillKeys: ["services"], completed: false },
    { id: "lo-pods", title: "Pods", type: "video", skillKeys: ["pods"], completed: false },
    { id: "lo-quiz", title: "Services quiz", type: "quiz", skillKeys: ["services"], completed: false },
  ];
  const now = new Date("2026-10-05T12:00:00Z");

  it("orders skills so prerequisites come first", () => {
    expect(topoOrder(skills)).toEqual(["pods", "services", "ingress"]);
    // A cycle does not hang: it is broken in appearance order.
    expect(
      topoOrder([
        { key: "a", name: "A", prerequisiteKeys: ["b"] },
        { key: "b", name: "B", prerequisiteKeys: ["a"] },
      ]),
    ).toHaveLength(2);
  });

  it("puts foundations first regardless of authored order", () => {
    const path = planCourse(los, skills, new Map(), now);
    expect(path.map((i) => i.learningObjectId)).toEqual(
      ["lo-pods", "lo-services", "lo-quiz", "lo-ingress", "lo-intro"]
        .filter(Boolean)
        .sort(
          (a, b) =>
            ["lo-pods", "lo-services", "lo-quiz", "lo-ingress", "lo-intro"].indexOf(a) -
            ["lo-pods", "lo-services", "lo-quiz", "lo-ingress", "lo-intro"].indexOf(b),
        ),
    );
    expect(path.find((i) => i.learningObjectId === "lo-services")!.detail).toBe("Builds on Pods");
  });

  it("makes mastered content optional and surfaces due reviews first", () => {
    const mastery = new Map<string, PlannerMastery>([
      ["pods", { pMastery: 0.97, evidenceCount: 3, dueAt: new Date("2026-10-10T00:00:00Z") }],
      ["services", { pMastery: 0.6, evidenceCount: 2, dueAt: new Date("2026-10-04T00:00:00Z") }],
    ]);
    const path = planCourse(los, skills, mastery, now);
    expect(path[0]).toMatchObject({ learningObjectId: "lo-quiz", reason: "review", detail: "Review due: Services" });
    expect(path.at(-1)).toMatchObject({ learningObjectId: "lo-pods", reason: "optional" });
    expect(path.find((i) => i.learningObjectId === "lo-services")!.detail).toBe("Services: 60% mastered");
  });

  it("leaves out completed items", () => {
    const done = los.map((lo) => ({ ...lo, completed: lo.id !== "lo-ingress" }));
    expect(planCourse(done, skills, new Map(), now).map((i) => i.learningObjectId)).toEqual(["lo-ingress"]);
  });
});
