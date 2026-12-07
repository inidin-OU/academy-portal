// The material catalog, the platform's standard material list, material pictures and kits learners get
// themselves. One part of the class room tests (see creative-classroom.test.ts).
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MATERIAL_PICTURE,
  type AuthResponse,
  type CourseKit,
  type CreativeSpace,
  type Kit,
  type MaterialCatalog,
  type MaterialEntry,
  type MaterialLinkFound,
  type ProjectKit,
  type StandardMaterial,
  type StandardMaterialView,
} from "@academy/contracts";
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
import { storeMaterialPicture } from "../src/modules/creative/material-pictures.js";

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

describe("the material catalog (ADR 0194)", () => {
  it("lets administrators keep the catalog and stop own things in kits", async () => {
    const url = "/v1/material-catalog";
    const empty = (await call(trainer, "GET", url)).json() as MaterialCatalog;
    expect(empty).toEqual({ freeInput: true, entries: [] });
    expect((await call(trainer, "POST", url + "/entries", { name: "Clay" })).statusCode).toBe(403);
    expect((await call(a, "GET", url)).statusCode).toBe(403);
    // Free input stays on while the catalog is empty.
    expect((await call(owner, "PUT", url + "/settings", { freeInput: false })).statusCode).toBe(409);

    const imported = await call(owner, "POST", url + "/import", { lang: "de", categories: ["paper", "modelling"] });
    expect(imported.statusCode, imported.body).toBe(200);
    const added = imported.json().added as number;
    expect(added).toBeGreaterThan(10);
    expect(
      (await call(owner, "POST", url + "/import", { lang: "de", categories: ["paper", "modelling"] })).json().added,
    ).toBe(0);
    const list = (await call(trainer, "GET", url)).json() as MaterialCatalog;
    expect(list.entries).toHaveLength(added);
    expect(list.entries.find((e) => e.name === "Töpferton")).toMatchObject({ unit: "kg", category: "modelling" });

    const own = await call(owner, "POST", url + "/entries", {
      name: "Glaze brush",
      unit: "pc",
      unitPriceCents: 199,
      category: "painting",
    });
    expect(own.statusCode, own.body).toBe(201);
    expect((await call(owner, "POST", url + "/entries", { name: " glaze BRUSH " })).statusCode).toBe(409);
    const entry = own.json().entry as MaterialEntry;
    expect(
      (
        await call(owner, "PUT", `${url}/entries/${entry.id}`, {
          name: "Glaze brush",
          unit: "pc",
          unitPriceCents: 249,
          category: "painting",
        })
      ).json().entry.unitPriceCents,
    ).toBe(249);

    expect((await call(owner, "PUT", url + "/settings", { freeInput: false })).statusCode).toBe(200);
    const blocked = await call(trainer, "POST", "/v1/kits", {
      title: "Off the list",
      items: [{ name: "Unicorn dust", quantity: 1 }],
    });
    expect(blocked.statusCode).toBe(400);
    expect(blocked.json().error).toBe("kit_item_not_in_catalog");
    const fine = await call(trainer, "POST", "/v1/kits", {
      title: "From the list",
      items: [
        { name: "töpferton", quantity: 2, unit: "kg" },
        { name: "Glaze brush", quantity: 1 },
      ],
    });
    expect(fine.statusCode, fine.body).toBe(201);

    // An archived entry is no longer offered, and no longer goes into kits.
    expect((await call(owner, "PATCH", `${url}/entries/${entry.id}`, { archived: true })).statusCode).toBe(200);
    expect(((await call(trainer, "GET", url)).json() as MaterialCatalog).entries.some((e) => e.id === entry.id)).toBe(
      false,
    );
    expect(
      ((await call(owner, "GET", url + "?archived=1")).json() as MaterialCatalog).entries.some(
        (e) => e.id === entry.id,
      ),
    ).toBe(true);
    expect(
      (
        await call(trainer, "PUT", `/v1/kits/${(fine.json().kit as Kit).id}`, {
          title: "From the list",
          items: [{ name: "Glaze brush", quantity: 1 }],
        })
      ).statusCode,
    ).toBe(400);

    expect((await call(owner, "PUT", url + "/settings", { freeInput: true })).statusCode).toBe(200);
    expect(
      (await call(trainer, "POST", "/v1/kits", { title: "Anything", items: [{ name: "Unicorn dust", quantity: 1 }] }))
        .statusCode,
    ).toBe(201);
  });
});

describe("the standard material list, pictures and kits learners get themselves (ADR 0199)", () => {
  // A 1×1 PNG.
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  const picture = (u: AuthResponse, url = "/v1/material-pictures") =>
    ctx.app.inject({
      method: "POST",
      url,
      headers: { ...bearer(u.token), "content-type": "image/png" },
      remoteAddress: IP,
      payload: PNG,
    });

  it("lets organisations take things from the platform's standard list", async () => {
    // The admin console keeps the list (material_standard_entries); the portal reads it.
    const { sql } = ctx.services;
    const entries = await sql<
      StandardMaterial[]
    >`select id, category, names, units from material_standard_entries order by archived, position, id`;
    expect(entries.length).toBeGreaterThanOrEqual(116);
    expect(entries.find((e) => e.names.de === "Töpferton")).toMatchObject({
      category: "modelling",
      units: { de: "kg" },
    });

    const stored = await storeMaterialPicture(ctx.services.store, "platform", PNG);
    expect(stored).toMatch(/^platform\//);
    const [row] = await sql<{ id: string }[]>`
      insert into material_standard_entries (category, names, units, unit_price_cents, link, picture, position, updated_by)
      values ('painting', ${sql.json({ de: "Pinselset Rundpinsel", en: "Round brush set" })}, ${sql.json({ de: "Set", en: "set" })}, 1290, 'https://shop.example/brushes', ${stored},
        (select coalesce(max(position), 0) + 1 from material_standard_entries), null)
      returning id`;
    const brush = { id: row!.id };

    // Organisations read it in one language (French falls back to English) and take the chosen things.
    const fr = (await call(trainer, "GET", "/v1/material-catalog/standard?lang=fr")).json()
      .entries as StandardMaterialView[];
    expect(fr.find((e) => e.id === brush.id)).toMatchObject({
      name: "Round brush set",
      unit: "set",
      unitPriceCents: 1290,
      taken: false,
    });
    const took = await call(owner, "POST", "/v1/material-catalog/import", { lang: "de", ids: [brush.id] });
    expect(took.json().added).toBe(1);
    const kept = ((await call(owner, "GET", "/v1/material-catalog")).json() as MaterialCatalog).entries.find(
      (e) => e.standardId === brush.id,
    );
    expect(kept).toMatchObject({
      name: "Pinselset Rundpinsel",
      unit: "Set",
      link: "https://shop.example/brushes",
      picture: stored,
    });
    expect(
      (
        (await call(trainer, "GET", "/v1/material-catalog/standard?lang=de")).json().entries as StandardMaterialView[]
      ).find((e) => e.id === brush.id)?.taken,
    ).toBe(true);

    // Archived things are no longer offered.
    await sql`update material_standard_entries set archived = true, updated_by = null, updated_at = now() where id = ${brush.id}`;
    expect(
      (
        (await call(trainer, "GET", "/v1/material-catalog/standard?lang=de")).json().entries as StandardMaterialView[]
      ).some((e) => e.id === brush.id),
    ).toBe(false);
  });

  it("keeps pictures of materials, uploaded or read from a shop's page", async () => {
    const up = await picture(trainer);
    expect(up.statusCode, up.body).toBe(201);
    const name = up.json().picture as string;
    expect(name).toMatch(MATERIAL_PICTURE);
    const got = await ctx.app.inject({
      method: "GET",
      url: `/v1/material-pictures/${name}`,
      headers: bearer(trainer.token),
    });
    expect(got.statusCode).toBe(200);
    expect(got.headers["content-type"]).toBe("image/png");
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: "/v1/material-pictures/platform/..%2Fsecret.png",
          headers: bearer(trainer.token),
        })
      ).statusCode,
    ).toBe(404);
    expect((await picture(a)).statusCode).toBe(403);
    const notImage = await ctx.app.inject({
      method: "POST",
      url: "/v1/material-pictures",
      headers: { ...bearer(trainer.token), "content-type": "image/png" },
      remoteAddress: IP,
      payload: Buffer.from("no picture"),
    });
    expect(notImage.statusCode).toBe(415);

    const shop = createServer((req, res) => {
      if (req.url === "/item.png") {
        res.writeHead(200, { "content-type": "image/png" });
        res.end(PNG);
        return;
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<html><head><title>Ignored</title><meta property="og:title" content="Sketchbook A5, 120 g"><meta property="og:image" content="/item.png">
        <meta property="product:price:amount" content="7,49"><meta property="product:price:currency" content="EUR"></head><body></body></html>`);
    });
    await new Promise<void>((r) => shop.listen(0, "127.0.0.1", r));
    try {
      const url = `http://127.0.0.1:${(shop.address() as AddressInfo).port}/sketchbook`;
      const read = await call(trainer, "POST", "/v1/material-pictures/from-link", { url });
      expect(read.statusCode, read.body).toBe(200);
      const found = read.json().found as MaterialLinkFound;
      expect(found).toMatchObject({ url, title: "Sketchbook A5, 120 g", priceCents: 749, currency: "eur" });
      expect(found.picture).toMatch(MATERIAL_PICTURE);
      // A page that isn't there gives nothing but its address.
      const gone = (
        await call(trainer, "POST", "/v1/material-pictures/from-link", { url: "http://127.0.0.1:1/none" })
      ).json().found as MaterialLinkFound;
      expect(gone).toMatchObject({ title: null, picture: null, priceCents: null });
    } finally {
      shop.close();
    }
    expect(
      (await call(trainer, "POST", "/v1/material-pictures/from-link", { url: "ftp://example.com/x" })).statusCode,
    ).toBe(400);
  });

  it("gives participants a list to get themselves, with shops and prices, and no packages", async () => {
    const pic = (await picture(trainer)).json().picture as string;
    const made = await call(trainer, "POST", "/v1/kits", {
      title: "Sketching at home",
      delivery: "self",
      currency: "eur",
      items: [
        {
          name: "Sketchbook A5",
          quantity: 1,
          unit: "pc",
          unitPriceCents: 749,
          link: "https://shop.example/sketchbook",
          picture: pic,
        },
        { name: "Pencil HB", quantity: 2 },
      ],
    });
    expect(made.statusCode, made.body).toBe(201);
    const kit = made.json().kit as Kit;
    expect(kit.current.delivery).toBe("self");
    expect(kit.current.items[1]).toMatchObject({ link: null, picture: null });
    expect(
      (
        await call(trainer, "POST", "/v1/kits", {
          title: "Bad link",
          items: [{ name: "X", quantity: 1, link: "javascript:alert(1)" }],
        })
      ).statusCode,
    ).toBe(400);

    const { course } = await draftCourse(ctx.app, trainer.token, "Sketching outdoors");
    expect((await call(trainer, "POST", `/v1/courses/${course.id}/publish`, {})).statusCode).toBe(200);
    expect((await call(trainer, "POST", `/v1/courses/${course.id}/assign`, { userIds: [a.user.id] })).statusCode).toBe(
      200,
    );
    expect((await call(trainer, "POST", `/v1/kits/${kit.id}/attach`, { courseId: course.id })).statusCode).toBe(200);
    const url = `/v1/courses/${course.id}/kit`;
    const mine = (await call(a, "GET", url)).json().kit as CourseKit;
    expect(mine.kit.delivery).toBe("self");
    expect(mine.kit.items[0]).toMatchObject({
      unitPriceCents: 749,
      link: "https://shop.example/sketchbook",
      picture: pic,
    });
    expect(mine.kit.totalCents).toBe(749);
    expect(mine.packages).toEqual([]);
    expect(((await call(trainer, "GET", url)).json().kit as CourseKit).packages).toEqual([]);
    expect((await call(trainer, "PUT", `${url}/packages/${a.user.id}`, { status: "sent" })).json().error).toBe(
      "kit_self_sourced",
    );
    expect((await call(trainer, "GET", `${url}/export?kind=shipping&lang=de`)).json().error).toBe("kit_self_sourced");

    // The same in a room's project.
    const p = await project("open");
    expect(
      (await call(trainer, "POST", `/v1/kits/${kit.id}/attach`, { spaceId: space.id, projectId: p.id })).statusCode,
    ).toBe(200);
    const roomKit = (await call(a, "GET", `${base()}/projects/${p.id}/kit`)).json().kit as ProjectKit;
    expect(roomKit.kit.delivery).toBe("self");
    expect(roomKit.packages).toEqual([]);
    const member = await memberOf(a);
    expect(
      (await call(trainer, "PUT", `${base()}/projects/${p.id}/kit/packages/${member}`, { status: "sent" })).json()
        .error,
    ).toBe("kit_self_sourced");
  });
});
