import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseAnalytics, CourseDetail, ReportResult } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { courseStructure } from "../src/interop/cmi5.js";
import { completionNarrative } from "../src/interop/badges.js";

// Deep dives and choices in reports and exports (ADR 0559): analytics per way, reports that count a linked course's
// lessons for the course that links it, and cmi5 packages whose ways the LMS doesn't need (decision A4).

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const sql = () => ctx.services.sql;
const call = (u: AuthResponse, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const reading = async (author: AuthResponse, moduleId: string, title: string) =>
  (
    await call(author, "POST", `/v1/modules/${moduleId}/learning-objects`, {
      type: "reading",
      title,
      content: { body: title },
    })
  ).json().learningObject as { id: string };
const detail = async (u: AuthResponse, id: string) =>
  (await call(u, "GET", `/v1/courses/${id}`)).json().course as CourseDetail;
const done = (u: AuthResponse, id: string) =>
  call(u, "PUT", `/v1/learning-objects/${id}/progress`, { completed: true });

/**
 * A (open to the organisation): main path a1, an own deep dive D (d1), a choice of W1 (w1) or W2 (w2), and a deep
 * dive L that shows course B (b1, only for those it is assigned to). `direct` may learn in B itself.
 */
async function setup() {
  const author = await signup(ctx.app);
  const learner = await addUser(ctx.app, author, "student");
  const direct = await addUser(ctx.app, author, "student");
  const B = (await call(author, "POST", "/v1/courses", { title: "Quelle", summary: "" })).json().course as {
    id: string;
  };
  const bm = (await call(author, "POST", `/v1/courses/${B.id}/modules`, { title: "B" })).json().module as {
    id: string;
  };
  const b1 = await reading(author, bm.id, "Aus B");
  await call(author, "POST", `/v1/courses/${B.id}/publish`, {});
  await sql()`update courses set access = 'restricted' where id = ${B.id}`;
  await sql()`
    insert into course_enrollments (tenant_id, course_id, user_id, source)
    values (${author.user.tenantId}, ${B.id}, ${direct.user.id}, 'assigned')`;
  const A = (await call(author, "POST", "/v1/courses", { title: "Hauptkurs", summary: "" })).json().course as {
    id: string;
  };
  const am = (await call(author, "POST", `/v1/courses/${A.id}/modules`, { title: "Start" })).json().module as {
    id: string;
  };
  const a1 = await reading(author, am.id, "Start lesen");
  for (const body of [
    { kind: "deepening", anchorModuleId: am.id, ways: [{ title: "D" }] },
    { kind: "choice", title: "Ihr Weg", minCount: 1, anchorModuleId: am.id, ways: [{ title: "W1" }, { title: "W2" }] },
    { kind: "deepening", anchorModuleId: am.id, ways: [{ title: "L", linkedCourseId: B.id }] },
  ]) {
    const r = await call(author, "POST", `/v1/courses/${A.id}/branch-points`, body);
    expect(r.statusCode, r.body).toBe(201);
  }
  const ways = (await detail(author, A.id)).branchPoints!.flatMap((p) => p.ways);
  const way = (title: string) => ways.find((w) => w.title === title)!;
  const d1 = await reading(author, way("D").id, "Tiefer");
  const w1 = await reading(author, way("W1").id, "Weg eins");
  await reading(author, way("W2").id, "Weg zwei");
  expect((await call(author, "POST", `/v1/courses/${A.id}/publish`, {})).statusCode).toBeLessThan(300);
  return { author, learner, direct, A, B, a1, b1, d1, w1 };
}

describe("deep dives and choices in reports and exports", () => {
  it("shows per way who started, finished and chose it, and from a linked course only what was learned here", async () => {
    const { author, learner, direct, A, a1, b1, d1, w1 } = await setup();
    for (const id of [a1.id, d1.id, w1.id, b1.id]) expect((await done(learner, id)).statusCode).toBe(200);
    // Someone who learns in B itself is a learner of A too, but their B isn't A's.
    await done(direct, a1.id);
    await done(direct, b1.id);
    const r = await call(author, "GET", `/v1/analytics/courses/${A.id}`);
    expect(r.statusCode, r.body).toBe(200);
    const a = r.json().analytics as CourseAnalytics;
    expect(a.learners).toBe(2);
    const ways = Object.fromEntries(
      a.branches.flatMap((p) => p.ways.map((w) => [w.title, [w.started, w.finished, w.chosen, w.linked]])),
    );
    expect(ways).toEqual({
      D: [1, 1, 0, false],
      W1: [1, 1, 1, false],
      W2: [0, 0, 0, false],
      L: [1, 1, 0, true],
    });
    expect(a.branches.find((p) => p.kind === "choice")).toMatchObject({ title: "Ihr Weg", minCount: 1 });
    // Learners don't see analytics.
    expect((await call(learner, "GET", `/v1/analytics/courses/${A.id}`)).statusCode).toBe(403);
  });

  it("counts a linked course's lessons learned through A for A in progress reports, not for that course", async () => {
    const { author, learner, direct, a1, b1 } = await setup();
    await done(learner, b1.id);
    await done(direct, b1.id);
    await done(direct, a1.id);
    const r = await call(author, "POST", "/v1/reports/run", {
      source: "progress",
      columns: ["email", "course", "state"],
    });
    expect(r.statusCode, r.body).toBe(200);
    const rows = (r.json() as ReportResult).rows;
    const courses = (u: AuthResponse) =>
      rows
        .filter((x) => x.email === u.user.email)
        .map((x) => String(x.course))
        .sort();
    // Learned B's lesson only through A: A has started, B not.
    expect(courses(learner)).toEqual(["Hauptkurs"]);
    // Learns in B itself: B is theirs.
    expect(courses(direct)).toEqual(["Hauptkurs", "Quelle"]);
  });

  it("packages deep dives and ways for cmi5 after their module, as not needed for completion", async () => {
    const { author, A, a1, b1, d1, w1 } = await setup();
    const xml = courseStructure(await detail(author, A.id), { apiUrl: "https://api.example", packageId: "p" });
    const aus = [...xml.matchAll(/<au id="https:\/\/api\.example\/cmi5\/au\/([^"]+)" moveOn="([^"]+)"/g)].map((m) => [
      m[1],
      m[2],
    ]);
    expect(aus[0]).toEqual([a1.id, "Completed"]);
    const optional = new Map(aus.slice(1).map(([id, moveOn]) => [id, moveOn]));
    expect(optional.get(d1.id)).toBe("NotApplicable");
    expect(optional.get(w1.id)).toBe("NotApplicable");
    expect(optional.get(b1.id)).toBe("NotApplicable");
    expect(aus).toHaveLength(5);
    expect(xml).toContain("Deep dive: D");
    expect(xml).toContain("Ihr Weg: W1");
    expect(xml).toContain("not needed to complete the course in this LMS");
  });

  it("says on a credential that deep dives were optional", () => {
    expect(completionNarrative({ title: "Kurs" })).toMatch(/^Completed every learning item of "Kurs"/);
    const both = completionNarrative({ title: "Kurs", branchPoints: [{ kind: "deepening" }, { kind: "choice" }] });
    expect(both).toContain('main path of "Kurs" and the ways it asks for at its choices');
    expect(both).toContain("Optional deep dives are not part of this.");
  });
});
