import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { academyDesign, applyDesign, type AuthResponse, type CanvasDeck } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });

const deck = (ai?: "made" | "edited"): CanvasDeck => ({
  version: 1,
  background: "#ffffff",
  design: academyDesign("academy-navy"),
  items: [
    {
      id: "s1",
      type: "frame",
      x: 0,
      y: 0,
      w: 1600,
      h: 900,
      rotation: 0,
      title: "Datenschutz",
      notes: "",
      fill: null,
      shape: "rect",
      role: "title",
      ...(ai ? { ai } : {}),
    },
    {
      id: "t1",
      type: "text",
      parent: "s1",
      x: 100,
      y: 300,
      w: 1000,
      h: 200,
      rotation: 0,
      text: "Datenschutz",
      fontSize: 72,
      color: "#ffffff",
      align: "left",
    },
  ],
  path: ["s1"],
});

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);

describe("slide designs", () => {
  it("offers the Academy's designs, with a default of the person's, else the organisation's, else Navy", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const learner = await addUser(ctx.app, owner, "student");
    expect((await call(learner, "GET", "/v1/slide-designs")).statusCode).toBe(403);

    const first = (await call(trainer, "GET", "/v1/slide-designs")).json();
    expect(first).toMatchObject({ current: "academy-navy", mine: null, organisation: null, canManage: false });
    expect(first.designs.map((d: { id: string }) => d.id)).toEqual(["academy-navy", "academy-clear", "academy-light"]);

    expect((await call(trainer, "PUT", "/v1/slide-designs/organisation", { design: "academy-clear" })).statusCode).toBe(
      403,
    );
    expect(
      (await call(owner, "PUT", "/v1/slide-designs/organisation", { design: "academy-clear" })).json(),
    ).toMatchObject({ organisation: "academy-clear", canManage: true });
    expect((await call(trainer, "GET", "/v1/slide-designs")).json()).toMatchObject({
      current: "academy-clear",
      organisation: "academy-clear",
    });

    expect((await call(trainer, "PUT", "/v1/slide-designs/mine", { design: "academy-light" })).json()).toMatchObject({
      current: "academy-light",
      mine: "academy-light",
    });
    expect((await call(trainer, "PUT", "/v1/slide-designs/mine", { design: "somebody-else" })).statusCode).toBe(400);
    expect((await call(trainer, "PUT", "/v1/slide-designs/mine", { design: null })).json()).toMatchObject({
      current: "academy-clear",
      mine: null,
    });
  });

  it("keeps the AI mark of a slide when a deck is saved without it", async () => {
    const owner = await signup(ctx.app);
    const created = (
      await call(owner, "POST", "/v1/presentations", { kind: "canvas", title: "Datenschutz", deck: deck("made") })
    ).json().presentation;
    expect(created.deck.items[0]).toMatchObject({ ai: "made", role: "title" });
    const saved = (await call(owner, "PATCH", `/v1/presentations/${created.id}`, { deck: deck() })).json().presentation;
    expect(saved.deck.items[0].ai).toBe("made");
    expect(saved.deck.design.id).toBe("academy-navy");
  });

  it("puts a deck under another design: the slides' text takes the new colours", () => {
    const clear = academyDesign("academy-clear");
    const moved = applyDesign(deck(), clear);
    expect(moved.design?.id).toBe("academy-clear");
    expect(moved.items.find((i) => i.id === "t1")).toMatchObject({ color: clear.title.heading });
  });

  it("keeps an organisation's own designs: made by administrators, with their own logo, offered as defaults", async () => {
    const owner = await signup(ctx.app);
    const trainer = await addUser(ctx.app, owner, "trainer");
    const own = { ...academyDesign("academy-clear"), name: "Unser Design", footer: "Muster GmbH" };
    expect((await call(trainer, "POST", "/v1/slide-designs", { design: own })).statusCode).toBe(403);

    const upload = await ctx.app.inject({
      method: "POST",
      url: "/v1/slide-designs/logos",
      headers: { ...bearer(owner.token), "content-type": "image/png" },
      payload: PNG,
    });
    expect(upload.statusCode).toBe(201);
    const { logo } = upload.json();
    expect(logo).toMatch(/^\/v1\/slide-design-logos\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{16,}\.png$/);
    expect((await ctx.app.inject({ method: "GET", url: logo, headers: bearer(owner.token) })).statusCode).toBe(200);

    const foreign = "/v1/slide-design-logos/00000000-0000-4000-8000-000000000000/aaaaaaaaaaaaaaaaaaaa.png";
    expect((await call(owner, "POST", "/v1/slide-designs", { design: { ...own, logo: foreign } })).statusCode).toBe(
      400,
    );

    const created = await call(owner, "POST", "/v1/slide-designs", { design: { ...own, logo } });
    expect(created.statusCode).toBe(201);
    const { id } = created.json();
    const listed = (await call(trainer, "GET", "/v1/slide-designs")).json();
    expect(listed.designs.find((d: { id: string }) => d.id === id)).toMatchObject({
      name: "Unser Design",
      footer: "Muster GmbH",
      logo,
    });

    await call(owner, "PUT", "/v1/slide-designs/organisation", { design: id });
    expect((await call(trainer, "GET", "/v1/slide-designs")).json()).toMatchObject({ current: id, organisation: id });
    expect(
      (await call(owner, "PUT", `/v1/slide-designs/${id}`, { design: { ...own, logo, name: "Neu" } }))
        .json()
        .designs.find((d: { id: string }) => d.id === id).name,
    ).toBe("Neu");

    expect((await call(owner, "DELETE", `/v1/slide-designs/${id}`)).statusCode).toBe(200);
    expect((await call(trainer, "GET", "/v1/slide-designs")).json()).toMatchObject({
      current: "academy-navy",
      organisation: null,
    });
  });
});
