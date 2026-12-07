// Material kits in a class room's projects and in courses, packages per participant and the postal address with
// its reads. One part of the class room tests (see creative-classroom.test.ts).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CourseKit, CreativeSpace, Kit, KitPlaces, ProjectKit } from "@academy/contracts";
import {
  addUser,
  bearer,
  createTestApp,
  draftCourse,
  operatorSession,
  publishOrganisation,
  signup,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

/**
 * The class room tests in creative-classroom*.test.ts (ADR 0084, 0085, 0086): classes with an access type, one
 * Creative Space room per class whose members follow the class, ways of working per project, material kits with each
 * participant's package, the postal address in the profile, dates and the work log.
 */
let ctx: TestContext, owner: AuthResponse & { slug: string }, trainer: AuthResponse;
// oxlint-disable-next-line eslint/no-unused-vars -- the hook signs them all in; not every part uses each of them.
let a: AuthResponse, b: AuthResponse, c: AuthResponse, late: AuthResponse, external: AuthResponse;
let classId: string, space: CreativeSpace;
const IP = "198.51.100.56";
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
const call = (u: AuthResponse, method: Method, url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(u.token),
    remoteAddress: IP,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
const base = (id = space.id) => "/v1/creative/spaces/" + id;
const memberOf = async (u: AuthResponse, id = space.id) =>
  ((await call(u, "GET", base(id))).json().members as { id: string; me: boolean }[]).find((m) => m.me)!.id;

async function newClass(
  name: string,
  access: "internal" | "public" | "private" = "internal",
  courseId: string | null = null,
) {
  const r = await call(trainer, "POST", "/v1/classes", { name, access, courseId });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().class as { id: string; access: string; courseId: string | null };
}
async function addToClass(id: string, users: AuthResponse[], role: "learner" | "teacher" = "learner") {
  const r = await call(trainer, "POST", `/v1/classes/${id}/members`, { userIds: users.map((u) => u.user.id), role });
  expect(r.statusCode, r.body).toBe(200);
}
async function openRoom(id: string) {
  const r = await call(trainer, "POST", `/v1/creative/classes/${id}/space`, {});
  expect(r.statusCode, r.body).toBe(201);
  return r.json().space as CreativeSpace;
}
async function project(workMode: "open" | "closed" | "groups", extra: Record<string, unknown> = {}) {
  const r = await call(trainer, "POST", base() + "/projects", {
    title: `Project ${workMode} ${randomUUID().slice(0, 6)}`,
    workMode,
    ...extra,
  });
  expect(r.statusCode, r.body).toBe(201);
  expect(r.json().project.workMode).toBe(workMode);
  return r.json().project as { id: string; revision: number; title: string; kitVersionId: string | null };
}
const KIT = {
  title: "Ceramics starter",
  items: [
    { name: "Clay", quantity: 2, unit: "kg", unitPriceCents: 350 },
    { name: "Glaze brush", quantity: 1, unit: "pc", unitPriceCents: 199 },
    { name: "Apron", quantity: 1, unit: "pc" },
  ],
  shippingCents: 490,
};
async function createKit(body: Record<string, unknown> = KIT) {
  const r = await call(trainer, "POST", "/v1/kits", body);
  expect(r.statusCode, r.body).toBe(201);
  return r.json().kit as Kit;
}

/* oxlint-disable vitest/no-standalone-expect -- a copy of the hook in creative-classroom.test.ts, which reports its expects once. */
beforeAll(async () => {
  ctx = await createTestApp();
  owner = await signup(ctx.app);
  await publishOrganisation(ctx.app, owner);
  trainer = await addUser(ctx.app, owner, "trainer", IP);
  a = await addUser(ctx.app, owner, "student", IP);
  b = await addUser(ctx.app, owner, "student", IP);
  c = await addUser(ctx.app, owner, "student", IP);
  late = await addUser(ctx.app, owner, "student", IP);
  // A learner from the organisation's catalog with a platform account of their own (ADR 0023).
  const session = await operatorSession(ctx, uniqueSlug("learner") + "@classroom.test", IP);
  const joined = await call(session, "POST", `/v1/public/orgs/${owner.slug}/join`);
  expect(joined.statusCode, joined.body).toBe(201);
  external = joined.json() as AuthResponse;
  expect((await call(owner, "PUT", "/v1/creative/settings", { scope: "organisation", enabled: true })).statusCode).toBe(
    200,
  );
  classId = (await newClass("Ceramics 1")).id;
  await addToClass(classId, [trainer], "teacher");
  await addToClass(classId, [a, b, c]);
  space = await openRoom(classId);
}, 120000);
/* oxlint-enable vitest/no-standalone-expect */
afterAll(async () => {
  await ctx?.close();
});

let kit: Kit, kitProject: { id: string };
describe("material kits", () => {
  it("prices a kit per person", async () => {
    kit = await createKit();
    expect(kit.current.number).toBe(1);
    expect(kit.current.totalCents).toBe(2 * 350 + 199 + 490);
    expect((await call(trainer, "GET", "/v1/kits")).json().kits.map((k: Kit) => k.id)).toContain(kit.id);
    expect((await call(a, "POST", "/v1/kits", KIT)).statusCode).toBe(403);
  });
  it("gives the trainer a package per participant and the packing list for all, a student only their own", async () => {
    kitProject = await project("closed", { kitVersionId: kit.current.id });
    const url = base() + "/projects/" + kitProject.id + "/kit";
    const seen = await call(trainer, "GET", url);
    expect(seen.statusCode, seen.body).toBe(200);
    const all = seen.json().kit as ProjectKit;
    expect(all.kit.id).toBe(kit.current.id);
    expect(all.packages).toHaveLength(3);
    expect(all.packing).toEqual([
      { name: "Clay", unit: "kg", quantity: 6 },
      { name: "Glaze brush", unit: "pc", quantity: 3 },
      { name: "Apron", unit: "pc", quantity: 3 },
    ]);
    expect(all.totalCents).toBe(kit.current.totalCents! * 3);
    const ma = await memberOf(a),
      mb = await memberOf(b);
    const own = (await call(a, "GET", url)).json().kit as ProjectKit;
    expect(own.packages).toHaveLength(1);
    expect(own.packages[0]).toMatchObject({ memberId: ma, me: true, status: "open", hasAddress: null });
    expect(own.packing).toEqual([]);
    expect(own.totalCents).toBeNull();

    const pkg = (memberId: string) => url + "/packages/" + memberId;
    expect((await call(a, "PUT", pkg(ma), { status: "sent" })).statusCode).toBe(403);
    expect((await call(a, "PUT", pkg(mb), { status: "received" })).statusCode).toBe(403);
    const noText = await call(a, "PUT", pkg(ma), { status: "problem" });
    expect(noText.statusCode, noText.body).toBe(400);
    expect(noText.json().error).toBe("creative_kit_problem");
    expect((await call(trainer, "PUT", pkg(ma), { status: "sent" })).statusCode).toBe(200);
    const received = await call(a, "PUT", pkg(ma), { status: "received" });
    expect(received.statusCode, received.body).toBe(200);
    const after = (await call(trainer, "GET", url)).json().kit as ProjectKit;
    expect(after.packages.find((p) => p.memberId === ma)?.status).toBe("received");
    expect(after.packages.find((p) => p.memberId === mb)?.status).toBe("open");
  });
  it("versions a changed kit while the project keeps the version it took", async () => {
    const changed = await call(trainer, "PUT", "/v1/kits/" + kit.id, {
      ...KIT,
      items: [...KIT.items, { name: "Sponge", quantity: 1, unit: "pc", unitPriceCents: 120 }],
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json().kit.current.number).toBe(2);
    expect(changed.json().kit.current.totalCents).toBe(kit.current.totalCents! + 120);
    const held = (await call(trainer, "GET", base() + "/projects/" + kitProject.id + "/kit")).json().kit as ProjectKit;
    expect(held.kit).toMatchObject({ id: kit.current.id, number: 1 });
    expect(held.packing.map((l) => l.name)).not.toContain("Sponge");
  });
});

describe("addresses", () => {
  it("keeps a learner's address in the profile, exports it to the trainer and records every read", async () => {
    const stored = await call(a, "PUT", "/v1/me/address", {
      name: "Ada Clay",
      line1: "Werkstraße 1",
      postalCode: "10115",
      city: "Berlin",
      country: "de",
    });
    expect(stored.statusCode, stored.body).toBe(200);
    expect(stored.json().address.country).toBe("DE");
    expect((await call(a, "GET", "/v1/me/address")).json().address).toMatchObject({
      city: "Berlin",
      line1: "Werkstraße 1",
    });
    expect((await call(a, "GET", "/v1/me/address/reads")).json().reads).toEqual([]);
    const exportUrl = base() + "/projects/" + kitProject.id + "/kit/export";
    const shipping = await call(trainer, "GET", exportUrl + "?kind=shipping");
    expect(shipping.statusCode, shipping.body).toBe(200);
    expect(shipping.headers["content-type"]).toContain("text/csv");
    expect(shipping.body).toContain("Berlin");
    const packing = await call(trainer, "GET", exportUrl + "?kind=packing");
    expect(packing.statusCode, packing.body).toBe(200);
    expect(packing.body).toContain("Glaze brush");
    expect(packing.body).not.toContain("Berlin");
    expect((await call(a, "GET", exportUrl + "?kind=shipping")).statusCode).toBe(403);
    // A trainer of the organisation who doesn't teach the room gets no list at all (ADR 0313: only the room's trainers).
    const outsider = await addUser(ctx.app, owner, "trainer", IP);
    expect((await call(outsider, "GET", exportUrl + "?kind=shipping")).statusCode).toBe(404);
    const reads = (await call(a, "GET", "/v1/me/address/reads")).json().reads as { purpose: string }[];
    expect(reads.length).toBeGreaterThanOrEqual(1);
    expect(reads[0]!.purpose).toBe("kit_export");
    const [ma, mb] = [await memberOf(a), await memberOf(b)];
    const kitView = (await call(trainer, "GET", base() + "/projects/" + kitProject.id + "/kit")).json()
      .kit as ProjectKit;
    expect(kitView.packages.find((p) => p.memberId === ma)?.hasAddress).toBe(true);
    expect(kitView.packages.find((p) => p.memberId === mb)?.hasAddress).toBe(false);
  });
});

describe("a course's material", () => {
  it("records the kit a course needs with its price", async () => {
    const own = await createKit({ ...KIT, title: "Course kit" });
    const { course } = await draftCourse(ctx.app, trainer.token, "Throwing on the wheel");
    expect((await call(trainer, "GET", `/v1/courses/${course.id}/material`)).json().material).toBeNull();
    const set = await call(trainer, "PUT", `/v1/courses/${course.id}/material`, { kitVersionId: own.current.id });
    expect(set.statusCode, set.body).toBe(200);
    const material = (await call(trainer, "GET", `/v1/courses/${course.id}/material`)).json().material;
    expect(material).toMatchObject({
      kitVersionId: own.current.id,
      title: "Course kit",
      totalCents: own.current.totalCents,
      currency: "eur",
    });
    expect((await call(a, "PUT", `/v1/courses/${course.id}/material`, { kitVersionId: null })).statusCode).toBe(403);
  });
});

describe("kits planned under teaching (ADR 0191)", () => {
  it("attaches a kit to a course and sends each participant a package", async () => {
    const own = await createKit({ ...KIT, title: "Glazing kit" });
    const { course } = await draftCourse(ctx.app, trainer.token, "Glazing at home");
    expect((await call(trainer, "POST", `/v1/courses/${course.id}/publish`, {})).statusCode).toBe(200);
    // a is enrolled on their own, c through a class the course is assigned to; b is in neither.
    expect((await call(trainer, "POST", `/v1/courses/${course.id}/assign`, { userIds: [a.user.id] })).statusCode).toBe(
      200,
    );
    const group = await newClass("Glazing evening");
    await addToClass(group.id, [c]);
    expect((await call(trainer, "POST", `/v1/courses/${course.id}/assign`, { classId: group.id })).statusCode).toBe(
      200,
    );

    expect(
      (await call(trainer, "POST", `/v1/kits/${own.id}/attach`, { courseId: course.id, spaceId: space.id })).statusCode,
    ).toBe(400);
    expect((await call(a, "POST", `/v1/kits/${own.id}/attach`, { courseId: course.id })).statusCode).toBe(403);
    const attached = await call(trainer, "POST", `/v1/kits/${own.id}/attach`, { courseId: course.id });
    expect(attached.statusCode, attached.body).toBe(200);
    expect((await call(trainer, "GET", `/v1/courses/${course.id}/material`)).json().material.kitVersionId).toBe(
      own.current.id,
    );

    const url = `/v1/courses/${course.id}/kit`;
    const all = (await call(trainer, "GET", url)).json().kit as CourseKit;
    expect(all.manages).toBe(true);
    expect(all.packages.map((p) => p.userId).sort()).toEqual([a.user.id, c.user.id].sort());
    expect(all.packing.find((p) => p.name === "Clay")?.quantity).toBe(4);
    expect(all.totalCents).toBe(own.current.totalCents! * 2);
    expect(all.packages.find((p) => p.userId === a.user.id)?.hasAddress).toBe(true);

    // The learner sees what they get, not what it costs, and only their own package.
    const mine = (await call(a, "GET", url)).json().kit as CourseKit;
    expect(mine.manages).toBe(false);
    expect(mine.kit.totalCents).toBeNull();
    expect(mine.kit.items.every((i) => i.unitPriceCents === null)).toBe(true);
    expect(mine.packages).toHaveLength(1);
    expect(mine.packages[0]).toMatchObject({ userId: a.user.id, me: true, status: "open", hasAddress: null });
    expect(mine.packing).toEqual([]);
    // b may open the course (it is open to the organisation) but gets no package; an outside learner can't open it.
    expect(((await call(b, "GET", url)).json().kit as CourseKit).packages).toEqual([]);
    expect((await call(external, "GET", url)).statusCode).toBe(404);

    const pkg = (u: AuthResponse, who: AuthResponse, body: Record<string, unknown>) =>
      call(u, "PUT", `${url}/packages/${who.user.id}`, body);
    expect((await pkg(a, a, { status: "sent" })).statusCode).toBe(403);
    expect((await pkg(a, c, { status: "received" })).statusCode).toBe(403);
    expect((await pkg(trainer, b, { status: "sent" })).statusCode).toBe(404);
    expect((await pkg(trainer, a, { status: "sent" })).statusCode).toBe(200);
    expect((await pkg(a, a, { status: "problem" })).json().error).toBe("creative_kit_problem");
    expect((await pkg(a, a, { status: "received" })).statusCode).toBe(200);
    expect((await pkg(c, c, { status: "problem", problem: "The clay is dry" })).statusCode).toBe(200);
    const after = (await call(trainer, "GET", url)).json().kit as CourseKit;
    expect(after.packages.find((p) => p.userId === a.user.id)?.status).toBe("received");
    expect(after.packages.find((p) => p.userId === c.user.id)).toMatchObject({
      status: "problem",
      problem: "The clay is dry",
    });

    expect(all.addresses).toBe(true);
    const reads = async () =>
      (
        await ctx.services.sql<
          { n: number }[]
        >`select count(*)::int as n from account_address_reads where course_id = ${course.id}`
      )[0]!.n;
    const shipping = await call(trainer, "GET", `${url}/export?kind=shipping&lang=de`);
    expect(shipping.statusCode, shipping.body).toBe(200);
    expect(shipping.body).toContain("PLZ");
    expect(shipping.body).toContain("Berlin");
    expect(await reads()).toBe(1);
    expect((await call(a, "GET", `${url}/export?kind=shipping`)).statusCode).toBe(403);
    // Only the course's own trainers and administrators read the addresses (ADR 0313): another
    // trainer of the organisation gets the packing list, not the shipping list.
    const unrelated = await addUser(ctx.app, owner, "trainer", IP);
    expect(((await call(unrelated, "GET", url)).json().kit as CourseKit).addresses).toBe(false);
    const refused = await call(unrelated, "GET", `${url}/export?kind=shipping`);
    expect(refused.statusCode, refused.body).toBe(403);
    expect(refused.body).not.toContain("Berlin");
    expect((await call(unrelated, "GET", `${url}/export?kind=packing`)).statusCode).toBe(200);
    expect(await reads()).toBe(1);
    // A teacher of a class the course is assigned to, and an administrator, may.
    const teacher = await addUser(ctx.app, owner, "trainer", IP);
    await addToClass(group.id, [teacher], "teacher");
    expect(((await call(teacher, "GET", url)).json().kit as CourseKit).addresses).toBe(true);
    expect((await call(teacher, "GET", `${url}/export?kind=shipping`)).statusCode).toBe(200);
    expect((await call(owner, "GET", `${url}/export?kind=shipping`)).statusCode).toBe(200);
    expect(await reads()).toBe(3);
    const packing = await call(trainer, "GET", `${url}/export?kind=packing`);
    expect(packing.body).toContain("Clay");
    expect(packing.body).not.toContain("Berlin");

    const places = (await call(trainer, "GET", "/v1/kits/places")).json() as KitPlaces;
    expect(places.courses.find((x) => x.id === course.id)).toMatchObject({
      kitId: own.id,
      kitVersionId: own.current.id,
      number: 1,
      participants: 2,
      packages: { open: 0, sent: 0, received: 1, problem: 1 },
    });

    expect((await call(trainer, "POST", `/v1/kits/${KIT_OTHER}/detach`, { courseId: course.id })).statusCode).toBe(404);
    expect((await call(trainer, "POST", `/v1/kits/${own.id}/detach`, { courseId: course.id })).statusCode).toBe(200);
    expect((await call(trainer, "GET", url)).json().kit).toBeNull();
  });

  it("attaches a kit to a project of a room I teach", async () => {
    const own = await createKit({ ...KIT, title: "Room kit" });
    const p = await project("open");
    const attached = await call(trainer, "POST", `/v1/kits/${own.id}/attach`, { spaceId: space.id, projectId: p.id });
    expect(attached.statusCode, attached.body).toBe(200);
    const kit = (await call(trainer, "GET", base() + "/projects/" + p.id + "/kit")).json().kit as ProjectKit;
    expect(kit.kit.id).toBe(own.current.id);
    const places = (await call(trainer, "GET", "/v1/kits/places")).json() as KitPlaces;
    expect(places.projects.find((x) => x.projectId === p.id)).toMatchObject({
      spaceId: space.id,
      kitId: own.id,
      number: 1,
      participants: 3,
    });
    // A trainer of the organisation who doesn't teach the room can't put a kit into it.
    const other = await addUser(ctx.app, owner, "trainer", IP);
    expect(
      (await call(other, "POST", `/v1/kits/${own.id}/attach`, { spaceId: space.id, projectId: p.id })).statusCode,
    ).toBe(404);
    expect(
      ((await call(other, "GET", "/v1/kits/places")).json() as KitPlaces).projects.some((x) => x.projectId === p.id),
    ).toBe(false);
    expect(
      (await call(trainer, "POST", `/v1/kits/${own.id}/detach`, { spaceId: space.id, projectId: p.id })).statusCode,
    ).toBe(200);
    expect((await call(trainer, "GET", base() + "/projects/" + p.id + "/kit")).json().kit).toBeNull();
  });
});
const KIT_OTHER = randomUUID();
