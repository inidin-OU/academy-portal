import { describe, expect, it } from "vitest";
// @ts-expect-error a plain script without types
import { placesIn } from "../../../scripts/course-path-check.mjs";

// The course path check (ADR 0559) finds queries that count completed learning over course_modules without the
// main-path rule; a place that means every lesson on purpose says why.

describe("the course path check", () => {
  it("finds a count of completed lessons over every module", () => {
    const lines = [
      "select count(*) filter (where p.status = 'completed')",
      "from learning_objects lo join course_modules m on m.id = lo.module_id",
      "left join lo_progress p on p.learning_object_id = lo.id",
      "where m.course_id = $1",
    ];
    expect(placesIn(lines)).toEqual([2]);
  });

  it("lets through what keeps to the main path or counts what counts", () => {
    expect(
      placesIn([
        "select max(p.completed_at) from learning_objects lo join course_modules m on m.id = lo.module_id",
        "where m.course_id = $1 and m.branch_point_id is null",
      ]),
    ).toEqual([]);
    expect(
      placesIn([
        "select course_completed_at(c.id, u.id) from courses c",
        "join course_modules m on m.course_id = c.id",
      ]),
    ).toEqual([]);
  });

  it("lets through a place that says why every lesson is meant", () => {
    expect(
      placesIn([
        "-- every lesson: attendance anywhere in the course is evidence",
        "select p.completed_at from lo_progress p join course_modules m on m.id = p.module_id",
      ]),
    ).toEqual([]);
  });

  it("ignores course_modules where nothing completed is read", () => {
    expect(placesIn(["select id, title from course_modules where course_id = $1 order by position"])).toEqual([]);
  });
});
