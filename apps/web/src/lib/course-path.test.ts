import { describe, expect, it } from "vitest";
import type { CourseBranchPoint, CourseDetail, CourseModule, LearningObject } from "@academy/contracts";
import { offersAt, pathOf, returnAfter, roomPath } from "./course-path";

// A learner's way through a course with deep dives and choices (ADR 0559).

const lo = (id: string): LearningObject => ({
  id,
  moduleId: "",
  type: "reading",
  title: id,
  position: 0,
  durationSeconds: 0,
  skillTags: [],
  content: {},
});
const mod = (id: string, lessons: string[]): CourseModule => ({
  id,
  courseId: "c",
  title: id,
  position: 0,
  learningObjects: lessons.map(lo),
});
const way = (id: string, lessons: string[]) => ({ ...mod(id, lessons), teaser: "", recommended: false });
const point = (
  id: string,
  kind: "deepening" | "choice",
  anchor: [string, string | null],
  ways: ReturnType<typeof way>[],
): CourseBranchPoint => ({
  id,
  kind,
  title: id,
  minCount: kind === "choice" ? 1 : null,
  position: 0,
  anchor: { moduleId: anchor[0], learningObjectId: anchor[1] },
  ways,
});

/** A [a1 a2] · B [b1]; deep dive D [d1 d2] after a1; choice at the end of A: C1 [c1], C2 [c2]. */
const course = {
  id: "c",
  modules: [mod("A", ["a1", "a2"]), mod("B", ["b1"])],
  branchPoints: [
    point("deep", "deepening", ["A", "a1"], [way("D", ["d1", "d2"])]),
    point("pick", "choice", ["A", null], [way("C1", ["c1"]), way("C2", ["c2"])]),
  ],
} as unknown as CourseDetail;
const ids = (list: LearningObject[]) => list.map((x) => x.id);

describe("a learner's path through deep dives and choices", () => {
  it("walks the main path, with the chosen way where it branches off", () => {
    expect(ids(pathOf(course, new Set()))).toEqual(["a1", "a2", "b1"]);
    expect(ids(pathOf(course, new Set(["C2"])))).toEqual(["a1", "a2", "c2", "b1"]);
  });

  it("offers the deep dive after its lesson and the choice after the module's last lesson", () => {
    expect(offersAt(course, "a1").map((p) => p.id)).toEqual(["deep"]);
    expect(offersAt(course, "a2").map((p) => p.id)).toEqual(["pick"]);
    expect(offersAt(course, "b1")).toEqual([]);
  });

  it("leads out of a deep dive back to the main path's next lesson", () => {
    expect(returnAfter(course, course.branchPoints![0]!)?.id).toBe("a2");
    expect(returnAfter(course, course.branchPoints![1]!)?.id).toBe("b1");
    const first = roomPath(course, new Set(), "d1");
    expect({ prev: first.prev?.id, next: first.next?.id, back: first.branch?.back?.id }).toEqual({
      prev: "a1",
      next: "d2",
      back: "a2",
    });
    expect(roomPath(course, new Set(), "d2").next?.id).toBe("a2");
  });

  it("puts a chosen way on the path, and a way not chosen apart with its way back", () => {
    const chosen = roomPath(course, new Set(["C1"]), "c1");
    expect({ prev: chosen.prev?.id, next: chosen.next?.id, way: chosen.branch?.way.id }).toEqual({
      prev: "a2",
      next: "b1",
      way: "C1",
    });
    const other = roomPath(course, new Set(["C1"]), "c2");
    expect({ ordered: ids(other.ordered), next: other.next?.id }).toEqual({ ordered: ["c2"], next: "b1" });
  });

  it("finds nothing for a lesson not in the course", () => {
    expect(roomPath(course, new Set(), "x").index).toBe(-1);
  });
});
