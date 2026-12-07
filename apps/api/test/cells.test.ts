import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import type { AuthResponse } from "@academy/contracts";
import { bearer, createTestApp, type TestContext, signupWith as signupAndConfirm } from "./helpers.js";

// Two cells in two regions. (They share one test database here; in production each cell has its own.)
const EU = { id: "eu-1", region: "eu", apiUrl: "https://eu-1.api.example" };
const US = { id: "us-1", region: "us", apiUrl: "https://us-1.api.example" };
let eu: TestContext;
let us: TestContext;
beforeAll(async () => {
  eu = await createTestApp({ cell: EU, cells: [US] });
  us = await createTestApp({ cell: US, cells: [EU] });
});
afterAll(async () => {
  await eu.close();
  await us.close();
});

const signupAt = (ctx: TestContext, slug: string, region?: string) =>
  signupAndConfirm(ctx.app, {
    tenantName: `Org ${slug}`,
    tenantSlug: slug,
    ownerName: "Owner",
    ownerEmail: `owner@${slug}.test`,
    ...(region ? { region } : {}),
  });

describe("cells and data residency", () => {
  it("creates an organisation in the cell of the region it chose, and routes everyone there", async () => {
    const slug = `res-${randomBytes(3).toString("hex")}`;
    // Asking the EU cell for a US organisation: told where to go instead.
    const wrong = await signupAt(eu, slug, "us");
    expect(wrong.statusCode).toBe(421);
    expect(wrong.json()).toMatchObject({ error: "wrong_cell", cell: US });

    const created = await signupAt(us, slug, "us");
    expect(created.statusCode, created.body).toBe(201);
    const owner = created.json() as AuthResponse;
    expect(created.headers["x-academy-cell"]).toBe("us-1");
    const me = (await us.app.inject({ method: "GET", url: "/v1/me", headers: bearer(owner.token) })).json();
    expect(me.tenant).toMatchObject({ slug, region: "us", cellId: "us-1" });

    // A US token presented to the EU cell, and a login there, are redirected.
    const misrouted = await eu.app.inject({ method: "GET", url: "/v1/me", headers: bearer(owner.token) });
    expect(misrouted.statusCode).toBe(421);
    expect(misrouted.json().cell).toEqual(US);
    const login = await eu.app.inject({
      method: "POST",
      url: "/v1/auth/dev-login",
      payload: { tenantSlug: slug, email: `owner@${slug}.test` },
    });
    expect(login.statusCode).toBe(421);
    expect(
      (
        await us.app.inject({
          method: "POST",
          url: "/v1/auth/dev-login",
          payload: { tenantSlug: slug, email: `owner@${slug}.test` },
        })
      ).statusCode,
    ).toBe(200);

    // The control plane answers "where does this organisation live?" from any cell.
    expect((await eu.app.inject({ method: "GET", url: `/v1/cells/route?slug=${slug}` })).json()).toEqual({
      cell: US,
      region: "us",
    });
    // Slugs are unique across cells.
    expect((await signupAt(eu, slug)).statusCode).toBe(409);
  });

  it("defaults to the serving cell's region and rejects regions nobody serves", async () => {
    const slug = `def-${randomBytes(3).toString("hex")}`;
    expect((await signupAt(eu, slug)).statusCode).toBe(201);
    expect((await eu.app.inject({ method: "GET", url: `/v1/cells/route?slug=${slug}` })).json().cell).toEqual(EU);
    const nowhere = await signupAt(eu, `x-${slug}`, "mars");
    expect(nowhere.statusCode).toBe(400);
    expect(nowhere.json().message).toContain("eu, us");
    expect((await eu.app.inject({ method: "GET", url: "/readyz" })).json()).toMatchObject({
      status: "ready",
      cell: "eu-1",
      region: "eu",
    });
  });
});
