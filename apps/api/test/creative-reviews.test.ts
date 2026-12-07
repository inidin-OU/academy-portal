import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CreativeArtifactDetail, CreativeReview, CreativeSpace } from "@academy/contracts";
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
import type { Claims } from "../src/auth/plugin.js";
let ctx: TestContext,
  admin: ConsoleStandIn,
  trainer: AuthResponse,
  student: AuthResponse,
  peer: AuthResponse,
  viewer: AuthResponse,
  logistics: AuthResponse,
  space: CreativeSpace;
const IP = "198.51.100.41";
const call = (u: AuthResponse, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(u.token),
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
const base = () => "/v1/creative/spaces/" + space.id;
const actor = (u: AuthResponse) => creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(u.token));
const principal = async (u: AuthResponse) =>
  (await call(u, "GET", base())).json().members.find((m: { me: boolean }) => m.me).id as string;
async function invite(u: AuthResponse, role = "student") {
  expect((await call(trainer, "POST", base() + "/members", { email: u.user.email, role })).statusCode).toBe(201);
  expect((await call(u, "POST", base() + "/accept")).statusCode).toBe(200);
}
async function draft() {
  const r = await call(student, "POST", base() + "/artifacts", { title: "Review study", kind: "document" });
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as CreativeArtifactDetail;
}
async function snapshot(d: CreativeArtifactDetail) {
  const r = await call(student, "POST", base() + "/artifacts/" + d.artifact.id + "/versions", {
    revision: d.artifact.revision,
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().version.id as string;
}
const review = (u: AuthResponse, v: string) => call(u, "GET", base() + "/reviews/" + v);
async function share(
  v: string,
  members: { memberId: string; comment?: boolean; derive?: boolean; expiresAt?: string | null }[],
  extra: Record<string, unknown> = {},
) {
  const current = (await review(student, v)).json() as CreativeReview;
  return call(student, "PUT", base() + "/reviews/" + v + "/sharing", {
    revision: current.sharing!.revision,
    members,
    ...extra,
  });
}
beforeAll(async () => {
  ctx = await createTestApp();
  admin = consoleStandIn(ctx);
  const people = await Promise.all(
    Array.from({ length: 5 }, () => operatorSession(ctx, uniqueSlug("review") + "@creative.test", IP)),
  );
  [trainer, student, peer, viewer, logistics] = [people[0]!, people[1]!, people[2]!, people[3]!, people[4]!];
  expect((await admin.creative(true)).statusCode).toBe(200);
  expect((await admin.trainer(trainer.user.email, true)).statusCode).toBe(200);
  const room = await call(trainer, "POST", "/v1/creative/spaces", {
    scope: "platform",
    kind: "class",
    title: "Version review class",
  });
  expect(room.statusCode, room.body).toBe(201);
  space = room.json().space;
  await invite(student);
  await invite(peer);
  await invite(viewer, "viewer");
  await invite(logistics, "logistics");
}, 60000);
afterAll(async () => {
  if (ctx && admin) await admin.creative(false);
  await ctx?.close();
});
describe("version-only Creative reviews", () => {
  it("shares an immutable version without revealing the current draft or its other versions", async () => {
    let d = await draft();
    const url = base() + "/artifacts/" + d.artifact.id;
    d = (await call(student, "PATCH", url, { revision: 1, content: { text: "Discuss this" } })).json();
    const v = await snapshot(d);
    d = (
      await call(student, "PATCH", url, { revision: d.artifact.revision, content: { text: "Still private" } })
    ).json();
    const next = await snapshot(d);
    for (const u of [peer, trainer]) expect((await review(u, v)).statusCode).toBe(404);
    const r = await share(v, [{ memberId: await principal(trainer), comment: true }]);
    expect(r.statusCode, r.body).toBe(200);
    const seen = await review(trainer, v);
    expect(seen.statusCode, seen.body).toBe(200);
    expect(seen.json()).toMatchObject({
      content: { text: "Discuss this" },
      sharing: null,
      version: { mine: false, canComment: true, canDerive: false },
    });
    expect((await review(trainer, next)).statusCode).toBe(404);
    expect((await call(trainer, "GET", url)).statusCode).toBe(404);
    expect((await call(trainer, "GET", url + "/versions/" + v)).statusCode).toBe(404);
    const a = await actor(trainer);
    const rows = await withCreative(
      ctx.services.sql,
      a,
      (tx) => tx`select id from creative_artifacts where id=${d.artifact.id}`,
    );
    expect(rows).toHaveLength(0);
    const list = (await call(trainer, "GET", base() + "/reviews")).json().versions;
    expect(list.some((x: { id: string }) => x.id === v)).toBe(true);
    expect(list.some((x: { id: string }) => x.id === next)).toBe(false);
    expect(seen.headers["cache-control"]).toBe("private, no-store");
  });
  it("separates read/comment/derive, protects sharing ownership, and rejects stale updates", async () => {
    const v = await snapshot(await draft()),
      memberId = await principal(peer);
    expect((await share(v, [{ memberId }])).statusCode).toBe(200);
    expect(
      (await call(peer, "POST", base() + "/reviews/" + v + "/feedback", { body: "No permission" })).statusCode,
    ).toBe(403);
    expect(
      (await call(peer, "PUT", base() + "/reviews/" + v + "/sharing", { revision: 2, members: [], spaceRead: true }))
        .statusCode,
    ).toBe(403);
    expect((await share(v, [{ memberId, comment: true, derive: true }])).statusCode).toBe(200);
    expect((await review(peer, v)).json().version).toMatchObject({ canComment: true, canDerive: true });
    const revision = (await review(student, v)).json().sharing.revision;
    const races = await Promise.all(
      [true, false].map((spaceRead) =>
        call(student, "PUT", base() + "/reviews/" + v + "/sharing", { revision, spaceRead, members: [] }),
      ),
    );
    expect(races.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await share(v, [{ memberId: await principal(logistics) }])).statusCode).toBe(403);
    expect((await share(v, [{ memberId: await principal(viewer), comment: true }])).statusCode).toBe(403);
  });
  it("allows room viewing but never grants viewer or logistics roles author rights", async () => {
    const v = await snapshot(await draft());
    expect((await share(v, [], { spaceRead: true, spaceComment: true, spaceDerive: true })).statusCode).toBe(200);
    expect((await review(viewer, v)).json().version).toMatchObject({ canComment: false, canDerive: false });
    expect((await review(logistics, v)).statusCode).toBe(404);
    expect((await call(viewer, "POST", base() + "/reviews/" + v + "/feedback", { body: "No" })).statusCode).toBe(403);

    expect((await review(peer, v)).json().version.canComment).toBe(true);
  });
  it("preserves comment text and anchors, and limits resolution to its author or the version owner", async () => {
    const v = await snapshot(await draft());
    await share(v, [], { spaceRead: true, spaceComment: true });
    const r = await call(peer, "POST", base() + "/reviews/" + v + "/feedback", { body: "More contrast would help" });
    expect(r.statusCode, r.body).toBe(201);
    const f = r.json().feedback[0];
    const url = base() + "/reviews/" + v + "/feedback/" + f.id;
    expect((await call(trainer, "PATCH", url, { revision: 1, resolved: true })).statusCode).toBe(403);
    expect((await call(student, "PATCH", url, { revision: 1, resolved: true })).statusCode).toBe(200);
    expect((await call(peer, "PATCH", url, { revision: 1, resolved: false })).statusCode).toBe(409);
    const reopen = await call(peer, "PATCH", url, { revision: 2, resolved: false });
    expect(reopen.statusCode, reopen.body).toBe(200);
    const a = await actor(peer);
    await expect(
      withCreative(ctx.services.sql, a, (tx) => tx`update creative_feedback set body='rewritten' where id=${f.id}`),
    ).rejects.toMatchObject({ code: "AC004" });
    await expect(
      withCreative(
        ctx.services.sql,
        a,
        (tx) => tx`insert into creative_feedback(version_id,author_id,body) values(${v},${student.user.id},'forged')`,
      ),
    ).rejects.toBeDefined();
  });
  it("checks immutable asset manifests on downloads and annotation anchors", async () => {
    let d = await draft();
    const draftUrl = base() + "/artifacts/" + d.artifact.id;
    const bytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=",
      "base64",
    );
    const upload = () =>
      ctx.app.inject({
        method: "POST",
        url: draftUrl + "/assets",
        headers: {
          ...bearer(student.token),
          "content-type": "application/octet-stream",
          "x-file-name": "image.png",
          "x-file-size": String(bytes.length),
          "x-file-type": "image/png",
          "x-creative-revision": String(d.artifact.revision),
        },
        payload: bytes,
      });
    const first = await upload();
    expect(first.statusCode, first.body).toBe(201);
    d = first.json();
    const file = d.assets[0]!;
    const v = await snapshot(d);
    await share(v, [{ memberId: await principal(peer), comment: true }]);
    d = (await upload()).json();
    const later = d.assets.find((f) => f.id !== file.id)!;
    expect((await call(peer, "GET", draftUrl + "/assets/" + file.id)).statusCode).toBe(404);
    const downloaded = await call(peer, "GET", base() + "/reviews/" + v + "/assets/" + file.id);
    expect(downloaded.statusCode, downloaded.body).toBe(200);
    expect(downloaded.rawPayload).toEqual(bytes);
    expect((await call(peer, "GET", base() + "/reviews/" + v + "/assets/" + later.id)).statusCode).toBe(404);
    const anchor = { assetId: file.id, page: 1, x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
    expect(
      (await call(peer, "POST", base() + "/reviews/" + v + "/feedback", { body: "Here", anchor })).statusCode,
    ).toBe(201);
    for (const bad of [
      { ...anchor, assetId: later.id },
      { ...anchor, page: 2 },
      { ...anchor, x: 0.9 },
    ]) {
      expect(
        (await call(peer, "POST", base() + "/reviews/" + v + "/feedback", { body: "Bad anchor", anchor: bad }))
          .statusCode,
      ).toBe(400);
    }
    await share(v, []);
    expect((await call(peer, "GET", base() + "/reviews/" + v + "/assets/" + file.id)).statusCode).toBe(404);
  });
  it("expires grants, respects scope disable, and makes archived feedback read-only", async () => {
    const v = await snapshot(await draft()),
      memberId = await principal(peer);
    await share(v, [{ memberId, comment: true, expiresAt: new Date(Date.now() + 60000).toISOString() }]);
    await ctx.services
      .sql`update creative_version_grants set expires_at=now()-interval '1 second' where version_id=${v}`;
    expect((await review(peer, v)).statusCode).toBe(404);
    await share(v, [{ memberId, comment: true }]);
    await admin.creative(false);
    expect((await review(peer, v)).statusCode).toBe(404);
    await admin.creative(true);
    await call(trainer, "PATCH", base(), { status: "archived" });
    expect((await review(peer, v)).json().version.canComment).toBe(false);
    expect((await call(peer, "POST", base() + "/reviews/" + v + "/feedback", { body: "No" })).statusCode).toBe(403);
    expect((await share(v, [])).statusCode).toBe(200);
    expect((await review(peer, v)).statusCode).toBe(404);
    await call(trainer, "PATCH", base(), { status: "active" });
  });
  it("revokes version and database access immediately when membership ends", async () => {
    const v = await snapshot(await draft()),
      memberId = await principal(peer);
    await share(v, [{ memberId, comment: true }]);
    expect(
      (await call(trainer, "PATCH", base() + "/members/" + memberId, { role: "student", active: false })).statusCode,
    ).toBe(200);
    expect((await review(peer, v)).statusCode).toBe(404);
    const a = await actor(peer);
    expect(
      await withCreative(ctx.services.sql, a, (tx) => tx`select id from creative_versions where id=${v}`),
    ).toHaveLength(0);
    expect(
      await withCreative(ctx.services.sql, a, (tx) => tx`select id from creative_feedback where version_id=${v}`),
    ).toHaveLength(0);
  });
});
