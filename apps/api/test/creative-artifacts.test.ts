// Private Creative drafts: who reads them, explicit shares, concurrent saves, roles that read only and uploads,
// also while a share or the draft goes away. One part of the draft tests; see creative-artifacts-lifecycle.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AuthResponse, CreativeArtifact, CreativeArtifactDetail, CreativeSpace } from "@academy/contracts";
import {
  bearer,
  createTestApp,
  operatorSession,
  consoleStandIn,
  type ConsoleStandIn,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";
import { creativeActor, withCreative } from "../src/modules/creative/access.js";
import { sweepCreativeAssets } from "../src/modules/creative/maintenance.js";
import type { Claims } from "../src/auth/plugin.js";
let ctx: TestContext,
  admin: ConsoleStandIn,
  trainer: AuthResponse,
  student: AuthResponse,
  peer: AuthResponse,
  space: CreativeSpace;
const IP = "198.51.100.39";
const call = (
  u: AuthResponse,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  url: string,
  payload?: Record<string, unknown>,
) => ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload === undefined ? {} : { payload }) });
const participant = () => operatorSession(ctx, uniqueSlug("draft") + "@creative.test", IP);
const base = () => "/v1/creative/spaces/" + space.id;
async function invite(u: AuthResponse, role = "student") {
  const r = await call(trainer, "POST", base() + "/members", { email: u.user.email, role });
  expect(r.statusCode, r.body).toBe(201);
  expect((await call(u, "POST", base() + "/accept")).statusCode).toBe(200);
}
async function create(u = student, kind = "document") {
  const r = await call(u, "POST", base() + "/artifacts", { title: "Private design study", kind });
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as CreativeArtifactDetail;
}
beforeAll(async () => {
  ctx = await createTestApp();
  admin = consoleStandIn(ctx);
  trainer = await participant();
  student = await participant();
  peer = await participant();
  expect((await admin.creative(true)).statusCode).toBe(200);
  expect((await admin.trainer(trainer.user.email, true)).statusCode).toBe(200);
  const room = await call(trainer, "POST", "/v1/creative/spaces", {
    scope: "platform",
    kind: "class",
    title: "Private drafts class",
  });
  expect(room.statusCode, room.body).toBe(201);
  space = room.json().space;
  await invite(student);
  await invite(peer);
}, 60000);
afterAll(async () => {
  if (ctx && admin) await admin.creative(false);
  await ctx?.close();
});
describe("private Creative drafts", () => {
  it("keeps a student's draft out of trainer, administrator and peer routes and database reads", async () => {
    const { artifact } = await create();
    const url = base() + "/artifacts/" + artifact.id;
    expect(artifact).toMatchObject({ mine: true, visibility: "private", editable: true, revision: 1 });
    for (const u of [trainer, peer]) {
      expect((await call(u, "GET", url)).statusCode).toBe(404);
      expect((await call(u, "GET", url + "/versions")).statusCode).toBe(404);
      const actor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(u.token));
      const rows = await withCreative(
        ctx.services.sql,
        actor,
        (tx) => tx`select id from creative_artifacts where id=${artifact.id}`,
      );
      expect(rows).toHaveLength(0);
    }
    // Not in the trainer's list either (work that earlier cases shared with the room may be there).
    const list = await call(trainer, "GET", base() + "/artifacts");
    expect(list.json<{ artifacts: CreativeArtifact[] }>().artifacts.map((a) => a.id)).not.toContain(artifact.id);
    expect((await call(student, "GET", url)).headers["cache-control"]).toBe("private, no-store");
  });
  it("requires explicit read/edit shares and revokes both draft and version access", async () => {
    let d = await create();
    const url = base() + "/artifacts/" + d.artifact.id;
    const member = (await call(peer, "GET", base())).json().members.find((m: { me: boolean }) => m.me);
    let r = await call(student, "PUT", url + "/sharing", {
      revision: d.artifact.revision,
      visibility: "private",
      members: [{ memberId: member.id, role: "viewer" }],
    });
    expect(r.statusCode, r.body).toBe(200);
    d = r.json();
    expect((await call(peer, "GET", url)).statusCode).toBe(200);
    expect(
      (await call(peer, "PATCH", url, { revision: d.artifact.revision, content: { text: "Not allowed" } })).statusCode,
    ).toBe(403);
    r = await call(student, "PUT", url + "/sharing", {
      revision: d.artifact.revision,
      visibility: "private",
      members: [{ memberId: member.id, role: "editor" }],
    });
    expect(r.statusCode, r.body).toBe(200);
    d = r.json();
    r = await call(peer, "PATCH", url, { revision: d.artifact.revision, content: { text: "A shared idea" } });
    expect(r.statusCode, r.body).toBe(200);
    d = r.json();
    expect(
      (await call(peer, "PUT", url + "/sharing", { revision: d.artifact.revision, visibility: "space" })).statusCode,
    ).toBe(403);
    expect((await call(peer, "PATCH", url, { revision: d.artifact.revision, archived: true })).statusCode).toBe(403);
    const snapshot = await call(peer, "POST", url + "/versions", { revision: d.artifact.revision });
    expect(snapshot.statusCode, snapshot.body).toBe(201);
    const actor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(peer.token));
    await expect(
      withCreative(
        ctx.services.sql,
        actor,
        (tx) => tx`update creative_artifacts set visibility='space' where id=${d.artifact.id}`,
      ),
    ).rejects.toMatchObject({ code: "AC004" });
    expect(
      (
        await call(student, "PUT", url + "/sharing", {
          revision: d.artifact.revision,
          visibility: "private",
          members: [],
        })
      ).statusCode,
    ).toBe(200);
    expect((await call(peer, "GET", url)).statusCode).toBe(404);
    expect((await call(peer, "GET", url + "/versions/" + snapshot.json().version.id)).statusCode).toBe(404);
  });
  it("detects concurrent saves and preserves the exact immutable version", async () => {
    const d = await create();
    const url = base() + "/artifacts/" + d.artifact.id;
    const responses = await Promise.all(
      ["First", "Second"].map((text) => call(student, "PATCH", url, { revision: 1, content: { text } })),
    );
    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const current = responses.find((r) => r.statusCode === 200)!.json() as CreativeArtifactDetail;
    const saved = await call(student, "POST", url + "/versions", { revision: current.artifact.revision });
    expect(saved.statusCode, saved.body).toBe(201);
    const v = saved.json().version;
    const repeated = await call(student, "POST", url + "/versions", { revision: current.artifact.revision });
    expect(repeated.json().version.id).toBe(v.id);
    expect(
      (await call(student, "PATCH", url, { revision: current.artifact.revision, content: { text: "A later edit" } }))
        .statusCode,
    ).toBe(200);
    const old = await call(student, "GET", url + "/versions/" + v.id);
    expect(old.json()).toMatchObject({
      version: { sha256: v.sha256, revision: current.artifact.revision },
      content: current.content,
      manifest: [],
    });
    const actor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(student.token));
    await expect(
      withCreative(ctx.services.sql, actor, (tx) => tx`update creative_versions set title='Changed' where id=${v.id}`),
    ).rejects.toMatchObject({ code: "42501" });
    const invalid = await call(student, "PATCH", url, { revision: 3, content: { html: "<script>alert(1)</script>" } });
    expect(invalid.statusCode).toBe(400);
  });
  it("gives logistics no creative content and keeps viewer membership read only", async () => {
    const logistics = await participant(),
      viewer = await participant();
    await invite(logistics, "logistics");
    await invite(viewer, "viewer");
    const d = await create();
    const url = base() + "/artifacts/" + d.artifact.id;
    const shared = await call(student, "PUT", url + "/sharing", {
      revision: 1,
      visibility: "space",
      spaceRole: "editor",
    });
    expect(shared.statusCode, shared.body).toBe(200);
    expect((await call(logistics, "GET", url)).statusCode).toBe(404);
    expect((await call(logistics, "GET", base() + "/artifacts")).json().artifacts).toHaveLength(0);
    expect((await call(viewer, "GET", url)).json().artifact.editable).toBe(false);
    expect((await call(viewer, "PATCH", url, { revision: 2, content: { text: "No" } })).statusCode).toBe(403);
    expect((await call(viewer, "POST", base() + "/artifacts", { kind: "document", title: "No" })).statusCode).toBe(403);
  });

  it("stores private immutable files, rejects forged metadata and blocks snapshots during an upload", async () => {
    const d = await create();
    const url = base() + "/artifacts/" + d.artifact.id;
    const bytes = Buffer.from("A private reference");
    const upload = (u: AuthResponse, extra: Record<string, string> = {}) =>
      ctx.app.inject({
        method: "POST",
        url: url + "/assets",
        headers: {
          ...bearer(u.token),
          "content-type": "application/octet-stream",
          "x-file-name": encodeURIComponent("Reference.txt"),
          "x-file-size": String(bytes.length),
          "x-creative-revision": "1",
          ...extra,
        },
        payload: bytes,
      });
    const saved = await upload(student);
    expect(saved.statusCode, saved.body).toBe(201);
    const asset = saved.json().assets[0];
    expect(saved.json().artifact.revision).toBe(2);
    expect(asset).toMatchObject({ filename: "Reference.txt", bytes: bytes.length, mime: "application/octet-stream" });
    const file = await call(student, "GET", url + "/assets/" + asset.id);
    expect(file.statusCode, file.body).toBe(200);
    expect(file.rawPayload.equals(bytes)).toBe(true);
    expect(file.headers["cache-control"]).toBe("private, no-store");
    expect(file.headers["content-disposition"]).toContain("attachment;");
    expect((await call(peer, "GET", url + "/assets/" + asset.id)).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: "GET", url: url + "/assets/" + asset.id })).statusCode).toBe(401);
    const bad = await upload(student, { "x-creative-revision": "2", "x-file-type": "image/png" });
    expect(bad.statusCode, bad.body).toBe(400);
    const mismatch = await upload(student, { "x-creative-revision": "2", "x-file-size": String(bytes.length + 1) });
    expect(mismatch.statusCode, mismatch.body).toBe(400);
    const huge = await upload(student, { "x-file-size": String(51 * 1024 ** 2) });
    expect(huge.statusCode, huge.body).toBe(400);
    expect(
      await ctx.services.sql`select id from creative_assets where artifact_id=${d.artifact.id} and state='pending'`,
    ).toHaveLength(0);
    const actor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(student.token));
    const pending = await withCreative(
      ctx.services.sql,
      actor,
      (tx) => tx`insert into creative_assets(artifact_id,uploaded_by,object_key,filename,mime,reserved_bytes)
      values(${d.artifact.id},creative_current_member_id(${space.id}),${"creative/" + space.id + "/" + d.artifact.id + "/" + crypto.randomUUID()} ,'Pending','application/octet-stream',10) returning id`,
    );
    expect((await call(student, "POST", url + "/versions", { revision: 2 })).json().error).toBe(
      "creative_upload_pending",
    );
    await ctx.services.sql`delete from creative_assets where id=${pending[0]!.id}`;
    const snapshot = await call(student, "POST", url + "/versions", { revision: 2 });
    expect(snapshot.statusCode, snapshot.body).toBe(201);
    const detail = await call(student, "GET", url + "/versions/" + snapshot.json().version.id);
    expect(detail.json().manifest).toEqual([expect.objectContaining({ id: asset.id, sha256: asset.sha256 })]);
  });
  it("does not publish an upload when its editor grant is revoked while streaming", async () => {
    let d = await create();
    const url = base() + "/artifacts/" + d.artifact.id;
    const member = (await call(peer, "GET", base())).json().members.find((m: { me: boolean }) => m.me);
    d = (
      await call(student, "PUT", url + "/sharing", {
        revision: 1,
        visibility: "private",
        members: [{ memberId: member.id, role: "editor" }],
      })
    ).json();
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>((r) => {
        entered = r;
      }),
      gate = new Promise<void>((r) => {
        release = r;
      });
    const original = ctx.services.store.put.bind(ctx.services.store);
    const mocked = vi.spyOn(ctx.services.store, "put").mockImplementation(async (...args) => {
      entered();
      await gate;
      return original(...args);
    });
    try {
      const pending = ctx.app
        .inject({
          method: "POST",
          url: url + "/assets",
          headers: {
            ...bearer(peer.token),
            "content-type": "application/octet-stream",
            "x-file-name": "Draft.txt",
            "x-file-size": "5",
            "x-creative-revision": String(d.artifact.revision),
          },
          payload: Buffer.from("draft"),
        })
        .then((r) => r);
      await started;
      const revoked = await call(student, "PUT", url + "/sharing", {
        revision: d.artifact.revision,
        visibility: "private",
        members: [],
      });
      expect(revoked.statusCode, revoked.body).toBe(200);
      release();
      expect((await pending).statusCode).toBe(404);
      expect(await ctx.services.sql`select id from creative_assets where artifact_id=${d.artifact.id}`).toHaveLength(0);
    } finally {
      release();
      mocked.mockRestore();
    }
    const removed = await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
    expect(removed).toBeGreaterThan(0);
  });

  it("cleans a late upload when its draft was deleted during streaming", async () => {
    const d = await create(),
      url = base() + "/artifacts/" + d.artifact.id;
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>((r) => {
        entered = r;
      }),
      gate = new Promise<void>((r) => {
        release = r;
      });
    const original = ctx.services.store.put.bind(ctx.services.store);
    const mocked = vi.spyOn(ctx.services.store, "put").mockImplementation(async (...args) => {
      entered();
      await gate;
      return original(...args);
    });
    let key = "";
    try {
      const pending = ctx.app
        .inject({
          method: "POST",
          url: url + "/assets",
          headers: {
            ...bearer(student.token),
            "content-type": "application/octet-stream",
            "x-file-name": "late.txt",
            "x-file-size": "4",
            "x-creative-revision": "1",
          },
          payload: Buffer.from("late"),
        })
        .then((r) => r);
      await started;
      const [asset] = await ctx.services.sql<
        { objectKey: string }[]
      >`select object_key from creative_assets where artifact_id=${d.artifact.id}`;
      key = asset!.objectKey;
      expect((await call(student, "DELETE", url, { revision: 1 })).statusCode).toBe(204);
      await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
      release();
      expect((await pending).statusCode).toBe(404);
      await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
      expect(await ctx.services.store.size(key)).toBeNull();
      expect(
        await ctx.services.sql`select object_key from creative_asset_cleanup where object_key=${key}`,
      ).toHaveLength(0);
    } finally {
      release();
      mocked.mockRestore();
    }
  });
});
