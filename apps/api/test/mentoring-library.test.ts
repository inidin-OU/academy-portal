import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, Booking } from "@academy/contracts";
import { withTenant } from "../src/db/client.js";
import { addUser, bearer, createTestApp, signup, waitMs, type TestContext } from "./helpers.js";
import { TestCollabClient } from "./collab-client.js";

let ctx: TestContext;
let base: string;
const clients: TestCollabClient[] = [];
beforeAll(async () => {
  ctx = await createTestApp();
  await ctx.app.listen({ port: 0, host: "127.0.0.1" });
  base = `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
});
afterEach(() => {
  for (const c of clients.splice(0)) c.close();
});
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });
const connect = (docId: string, user: AuthResponse) => {
  const c = new TestCollabClient(base, docId, user.token);
  clients.push(c);
  return c;
};
const until = async (fn: () => boolean, timeout = waitMs(3000)) => {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > timeout) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 20));
  }
};

async function workspace() {
  const owner = await signup(ctx.app);
  const admin = await addUser(ctx.app, owner, "org_admin");
  const mentor = await addUser(ctx.app, owner, ["trainer", "mentor"]);
  const trainer = await addUser(ctx.app, owner, ["trainer", "mentor"]);
  const mentee = await addUser(ctx.app, owner, "student");
  await ctx.app.inject({
    method: "PUT",
    url: "/v1/mentors/me",
    headers: bearer(mentor.token),
    payload: { headline: "Coach" },
  });
  const slots = (
    await ctx.app.inject({
      method: "POST",
      url: "/v1/mentors/me/slots",
      headers: bearer(mentor.token),
      payload: { startsAt: new Date(Date.now() + 86_400_000).toISOString() },
    })
  ).json().slots;
  const booking = (await call(mentee, "POST", "/v1/bookings", { slotId: slots[0].id, topic: "Leading" })).json()
    .booking as Booking;
  return {
    owner,
    admin,
    mentor,
    trainer,
    mentee,
    url: `/v1/mentoring/workspaces/${booking.workspaceId}`,
    workspaceId: booking.workspaceId,
  };
}

describe("mentoring documents, whiteboards and diagrams", () => {
  it("keeps them to the two members, out of the organisation's own lists and routes", async () => {
    const { owner, admin, mentor, trainer, mentee, url, workspaceId } = await workspace();
    const board = (await call(mentee, "POST", `${url}/whiteboards`, { title: "Conflict talk sketch" })).json()
      .whiteboard;
    const diagram = (await call(mentor, "POST", `${url}/diagrams`, { title: "Team roles", type: "mindmap" })).json()
      .diagram;
    const doc = (await call(mentee, "POST", `${url}/docs`, { title: "My leadership principles" })).json().doc;
    expect(
      (await call(mentor, "GET", `${url}/library`))
        .json()
        .items.map((i: { kind: string }) => i.kind)
        .sort(),
    ).toEqual(["diagram", "doc", "whiteboard"]);

    // Saving as the editor does.
    const scene = { elements: [{ id: "a", type: "rectangle", isDeleted: false }], appState: {}, files: {} };
    expect((await call(mentor, "PATCH", `${url}/whiteboards/${board.id}`, { scene })).statusCode).toBe(200);
    expect((await call(mentee, "GET", `${url}/whiteboards/${board.id}`)).json().whiteboard).toMatchObject({
      elementCount: 1,
      title: "Conflict talk sketch",
    });
    const nodes = [{ id: "n1", label: "Lead", x: 0, y: 0, w: 160, h: 60, shape: "round", color: "navy" }];
    const saved = await call(mentee, "PATCH", `${url}/diagrams/${diagram.id}`, { doc: { ...diagram.doc, nodes } });
    expect(saved.statusCode).toBe(200);
    expect((await call(mentor, "GET", `${url}/diagrams/${diagram.id}`)).json().diagram.doc.nodes).toHaveLength(1);

    for (const outsider of [trainer, admin, owner]) {
      // Not through the workspace…
      expect((await call(outsider, "GET", `${url}/library`)).statusCode).toBe(404);
      expect((await call(outsider, "GET", `${url}/whiteboards/${board.id}`)).statusCode).toBe(404);
      expect((await call(outsider, "PATCH", `${url}/diagrams/${diagram.id}`, { title: "x" })).statusCode).toBe(404);
      // …nor through the organisation's whiteboards, diagrams and group documents.
      expect((await call(outsider, "GET", `/v1/whiteboards/${board.id}`)).statusCode).toBe(404);
      expect(
        (await call(outsider, "GET", "/v1/whiteboards"))
          .json()
          .whiteboards?.some((w: { id: string }) => w.id === board.id) ?? false,
      ).toBe(false);
      expect((await call(outsider, "GET", `/v1/diagrams/${diagram.id}`)).statusCode).toBe(404);
      expect(
        (await call(outsider, "GET", "/v1/diagrams"))
          .json()
          .diagrams?.some((d: { id: string }) => d.id === diagram.id) ?? false,
      ).toBe(false);
      expect((await call(outsider, "GET", `/v1/collab-docs/${doc.id}`)).statusCode).toBe(404);
    }
    // The members can't reach them through the general routes either: the workspace is the way in.
    expect((await call(mentor, "PATCH", `/v1/whiteboards/${board.id}`, { title: "moved out" })).statusCode).toBe(404);

    const rows = await withTenant(
      ctx.services.sql,
      { tenantId: owner.user.tenantId, userId: admin.user.id },
      async (tx) => {
        const [w] = await tx<
          { n: number }[]
        >`select count(*)::int as n from whiteboards where mentoring_workspace_id = ${workspaceId}`;
        const [d] = await tx<
          { n: number }[]
        >`select count(*)::int as n from diagrams where mentoring_workspace_id = ${workspaceId}`;
        const [c] = await tx<
          { n: number }[]
        >`select count(*)::int as n from collab_docs where mentoring_workspace_id = ${workspaceId}`;
        return [w!.n, d!.n, c!.n];
      },
    );
    expect(rows).toEqual([0, 0, 0]);

    // Only whoever made it, or the mentor, removes it.
    expect((await call(mentee, "DELETE", `${url}/diagrams/${diagram.id}`)).statusCode).toBe(403);
    expect((await call(mentor, "DELETE", `${url}/whiteboards/${board.id}`)).statusCode).toBe(204);
  });

  it("lets the two write a document together live; others are turned away", async () => {
    const { admin, mentor, trainer, mentee, url } = await workspace();
    const doc = (await call(mentee, "POST", `${url}/docs`, { title: "Learning journal" })).json().doc;

    const a = connect(doc.id, mentee);
    const b = connect(doc.id, mentor);
    await Promise.all([a.whenSynced(), b.whenSynced()]);
    expect([a.role, b.role]).toEqual(["editor", "editor"]);
    a.text.insert(0, "Week 1: first 1:1s done.");
    await until(() => b.text.toString() === "Week 1: first 1:1s done.");

    for (const outsider of [admin, trainer]) expect((await connect(doc.id, outsider).whenClosed()).code).toBe(4404);

    // Archived: still readable together, no longer writable.
    await call(mentor, "PATCH", url, { status: "archived" });
    const c = connect(doc.id, mentee);
    await c.whenSynced();
    expect(c.role).toBe("viewer");
    expect(c.text.toString()).toBe("Week 1: first 1:1s done.");
    expect((await call(mentee, "POST", `${url}/whiteboards`, { title: "late" })).statusCode).toBe(409);
  });
});
