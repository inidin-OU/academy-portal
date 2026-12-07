import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CreativeBoardElement, CreativeSpace } from "@academy/contracts";
import {
  bearer,
  createTestApp,
  operatorSession,
  consoleStandIn,
  type ConsoleStandIn,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";
let a: TestContext,
  b: TestContext,
  admin: ConsoleStandIn,
  author: AuthResponse,
  peer: AuthResponse,
  viewer: AuthResponse,
  space: CreativeSpace,
  peerId: string,
  viewerId: string;
const IP = "198.51.100.46";
const call = (
  u: AuthResponse,
  method: "GET" | "POST" | "PATCH" | "PUT",
  url: string,
  payload?: Record<string, unknown>,
  node = a,
) => node.app.inject({ method, url, headers: bearer(u.token), ...(payload === undefined ? {} : { payload }) });
const base = () => "/v1/creative/spaces/" + space.id;
const element = (id: string, version = 1, extra: Record<string, unknown> = {}): CreativeBoardElement => ({
  id,
  type: "rectangle",
  version,
  versionNonce: 100,
  isDeleted: false,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  ...extra,
});
async function source(shared = true) {
  const r = await call(author, "POST", base() + "/artifacts", { kind: "whiteboard", title: "Board" });
  expect(r.statusCode, r.body).toBe(201);
  const id = r.json().artifact.id,
    url = base() + "/artifacts/" + id;
  if (shared)
    expect(
      (
        await call(author, "PUT", url + "/sharing", {
          revision: 1,
          visibility: "private",
          members: [
            { memberId: peerId, role: "editor" },
            { memberId: viewerId, role: "viewer" },
          ],
        })
      ).statusCode,
    ).toBe(200);
  return { id, url };
}
const push = (u: AuthResponse, url: string, e: CreativeBoardElement[], node = a) =>
  call(u, "POST", url + "/board", { elements: e, files: {} }, node);
beforeAll(async () => {
  a = await createTestApp();
  b = await createTestApp();
  admin = consoleStandIn(a);
  author = await operatorSession(a, uniqueSlug("board") + "@creative.test", IP);
  peer = await operatorSession(a, uniqueSlug("board") + "@creative.test", IP);
  viewer = await operatorSession(a, uniqueSlug("board") + "@creative.test", IP);
  await admin.creative(true);
  space = (
    await call(author, "POST", "/v1/creative/spaces", { scope: "platform", kind: "group", title: "Drawing together" })
  ).json().space;
  for (const [user, role] of [
    [peer, "student"],
    [viewer, "viewer"],
  ] as const) {
    await call(author, "POST", base() + "/members", { email: user.user.email, role });
    await call(user, "POST", base() + "/accept");
  }
  peerId = (await call(peer, "GET", base())).json().members.find((m: { me: boolean }) => m.me).id;
  viewerId = (await call(viewer, "GET", base())).json().members.find((m: { me: boolean }) => m.me).id;
}, 120000);
afterAll(async () => {
  if (a && admin) await admin.creative(false);
  await a?.close();
  await b?.close();
});
describe("durable Creative boards", () => {
  it("protects private boards and checks viewers, archive, revocation and conditional reads", async () => {
    const privateBoard = await source(false);
    for (const user of [peer, viewer])
      expect((await call(user, "GET", privateBoard.url + "/board")).statusCode).toBe(404);
    const s = await source();
    expect((await push(viewer, s.url, [element("no")])).statusCode).toBe(403);
    expect((await call(author, "PATCH", s.url, { revision: 2, content: { elements: [] } })).json().error).toBe(
      "creative_editor_required",
    );
    const read = await call(peer, "GET", s.url + "/board");
    expect(read.headers["cache-control"]).toBe("private, no-store");
    expect((await call(peer, "GET", s.url + "/board?revision=" + read.json().revision)).json().scene).toBeNull();
    await call(author, "PATCH", base(), { status: "archived" });
    expect((await push(peer, s.url, [element("no")])).statusCode).toBe(403);
    expect((await call(peer, "GET", s.url + "/board")).json().editable).toBe(false);
    await call(author, "PATCH", base(), { status: "active" });
    const d = (await call(author, "GET", s.url)).json();
    await call(author, "PUT", s.url + "/sharing", {
      revision: d.artifact.revision,
      visibility: "private",
      members: [],
    });
    expect((await call(peer, "GET", s.url + "/board?revision=" + read.json().revision)).statusCode).toBe(404);
    expect((await push(peer, s.url, [element("no")])).statusCode).toBe(404);
  });
  it("merges separate nodes, keeps tombstones after reconnect and freezes saved versions", async () => {
    const s = await source(),
      old = element("shape"),
      other = element("other");
    const replies = await Promise.all([push(author, s.url, [old]), push(peer, s.url, [other], b)]);
    expect(replies.map((r) => r.statusCode)).toEqual([200, 200]);
    const d = (await call(author, "GET", s.url)).json();
    expect(d.content.elements).toHaveLength(2);
    const version = (await call(author, "POST", s.url + "/versions", { revision: d.artifact.revision })).json().version;
    const erased = { ...old, version: 2, isDeleted: true };
    expect((await push(peer, s.url, [erased], b)).statusCode).toBe(200);
    const stale = await push(author, s.url, [old, element("offline")]);
    expect(stale.json().conflicts).toContain("shape");
    const once = stale.json(),
      retry = (await push(author, s.url, [old, element("offline")])).json();
    expect(retry.revision).toBe(once.revision);
    expect(retry.scene.elements.find((e: CreativeBoardElement) => e.id === "shape").isDeleted).toBe(true);
    const late = (await call(viewer, "GET", s.url + "/board", undefined, b)).json();
    expect(late.scene.elements).toHaveLength(3);
    const fixed = (await call(author, "GET", s.url + "/versions/" + version.id)).json();
    expect(fixed.content).toEqual(d.content);
  });
  it("converges equal-version conflicts regardless of arrival order and reports the discarded change", async () => {
    const left = await source(),
      right = await source();
    const x = element("same", 2, { versionNonce: 200, x: 20 }),
      y = element("same", 2, { versionNonce: 100, x: 40 });
    await push(author, left.url, [x]);
    await push(peer, left.url, [y]);
    await push(author, right.url, [y]);
    const lost = await push(peer, right.url, [x]);
    expect(lost.json().conflicts).toEqual(["same"]);
    expect((await call(author, "GET", left.url + "/board")).json().scene).toEqual(
      (await call(author, "GET", right.url + "/board")).json().scene,
    );
    const deleted = { ...x, isDeleted: true };
    await push(author, left.url, [deleted]);
    expect((await push(peer, left.url, [y])).json().scene.elements[0].isDeleted).toBe(true);
  });
  it("never acknowledges a failed publication and safely retries the same batch", async () => {
    const s = await source(),
      before = (await call(author, "GET", s.url)).json();
    await a.services.sql.unsafe(
      "alter table creative_artifacts add constraint creative_board_test_fail check(id<>'" + s.id + "') not valid",
    );
    try {
      expect((await push(author, s.url, [element("durable")])).statusCode).toBe(500);
      expect((await call(author, "GET", s.url)).json().content).toEqual(before.content);
    } finally {
      await a.services.sql.unsafe("alter table creative_artifacts drop constraint creative_board_test_fail");
    }
    const committed = await push(author, s.url, [element("durable")]);
    expect(committed.statusCode).toBe(200);
    expect((await push(author, s.url, [element("durable")])).json().revision).toBe(committed.json().revision);
  });
  it("accepts elements as Excalidraw makes them in a browser, with a timestamp of the change", async () => {
    const s = await source();
    const stroke = element("stroke", 1, {
      type: "freedraw",
      updated: Date.now(),
      seed: 1968410350,
      angle: 0,
      strokeColor: "#1e1e1e",
      backgroundColor: "transparent",
      fillStyle: "solid",
      strokeWidth: 2,
      strokeStyle: "solid",
      roughness: 1,
      opacity: 100,
      groupIds: [],
      frameId: null,
      index: "a0",
      roundness: null,
      boundElements: null,
      link: null,
      locked: false,
      points: [
        [0, 0],
        [10, 12],
        [20, 8],
      ],
      pressures: [],
      simulatePressure: true,
      lastCommittedPoint: [20, 8],
    });
    const r = await push(author, s.url, [stroke]);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().scene.elements[0].updated).toBe(stroke.updated);
  });
  it("rejects unsafe or oversized scenes and immutable image collisions", async () => {
    const s = await source();
    for (const e of [
      element("bad", 1, { type: "embeddable" }),
      element("bad", 1, { link: "javascript:alert(1)" }),
      element("bad", 1, { x: 1e10 }),
      element("bad", 1, { text: "x".repeat(100001) }),
    ])
      expect((await push(author, s.url, [e])).statusCode).toBe(400);
    expect((await push(author, s.url, [element("missing", 1, { type: "image", fileId: "absent" })])).statusCode).toBe(
      400,
    );
    const img = {
      id: "image",
      mimeType: "image/png",
      dataURL:
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4QAAAABJRU5ErkJggg==",
      created: 1,
    };
    expect(
      (
        await call(author, "POST", s.url + "/board", {
          elements: [element("picture", 1, { type: "image", fileId: "image" })],
          files: { image: img },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await call(author, "POST", s.url + "/board", {
          elements: [],
          files: { image: { ...img, dataURL: img.dataURL.slice(0, -4) + "AAAA" } },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await call(author, "POST", s.url + "/board", {
          elements: [],
          files: { bad: { ...img, id: "bad", dataURL: "data:image/png;base64,PHNjcmlwdD4=" } },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await push(
          author,
          s.url,
          Array.from({ length: 10001 }, (_, i) => element("n" + i)),
        )
      ).statusCode,
    ).toBe(400);
    const png = (w: number, h: number) => {
      const b = Buffer.alloc(33);
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(b);
      b.writeUInt32BE(13, 8);
      b.write("IHDR", 12, "ascii");
      b.writeUInt32BE(w, 16);
      b.writeUInt32BE(h, 20);
      return "data:image/png;base64," + b.toString("base64");
    };
    for (const [w, h, name] of [
      [8193, 10, "wide"],
      [5000, 4000, "huge"],
    ] as const)
      expect(
        (
          await call(author, "POST", s.url + "/board", {
            elements: [],
            files: { [name]: { ...img, id: name, dataURL: png(w, h) } },
          })
        ).json().error,
      ).toBe("creative_board_invalid");
  });
  it("limits board requests per account", async () => {
    const s = await source(),
      now = Math.floor(Date.now() / 1000),
      redis = a.services.redis;
    const keys = [0, 1, 2, 3].flatMap((n) =>
      ["read", "write"].map((k) => "creative:board:rate:" + author.user.id + ":" + k + ":" + (now + n)),
    );
    for (const key of keys) await redis.set(key, "1000", "EX", 10);
    try {
      expect((await call(author, "GET", s.url + "/board")).json().error).toBe("creative_busy");
      expect((await push(author, s.url, [element("busy")])).statusCode).toBe(429);
      expect((await call(peer, "GET", s.url + "/board")).statusCode).toBe(200);
    } finally {
      await redis.del(...keys);
    }
  });
  it("commits 20 simultaneous accounts on two nodes against a larger board within the pilot target", async () => {
    const s = await source();
    expect(
      (
        await push(
          author,
          s.url,
          Array.from({ length: 500 }, (_, i) => element("base" + i)),
        )
      ).statusCode,
    ).toBe(200);
    const current = (await call(author, "GET", s.url)).json();
    await call(author, "PUT", s.url + "/sharing", {
      revision: current.artifact.revision,
      visibility: "space",
      spaceRole: "editor",
    });
    const users: AuthResponse[] = [];
    for (let n = 0; n < 20; n++) {
      const email = uniqueSlug("drawer") + "@creative.test";
      const [account] = await a.services.sql<
        { id: string }[]
      >`insert into accounts(email,name,password_hash,email_verified_at) select ${email},${"Drawer " + n},password_hash,now() from accounts where email=${author.user.email} and tenant_id is null returning id`;
      await a.services
        .sql`insert into creative_members(space_id,account_id,role,status) values(${space.id},${account!.id},'student','active')`;
      users.push({
        ...author,
        token: a.app.jwt.sign({
          acc: account!.id,
          sub: account!.id,
          tid: "",
          kind: "account",
          roles: [],
          name: "Drawer " + n,
          email,
        }),
        user: { ...author.user, id: account!.id, email },
      });
    }
    const start = Date.now(),
      replies = await Promise.all(users.map((u, n) => push(u, s.url, [element("person" + n)], n % 2 ? a : b)));
    expect(replies.every((r) => r.statusCode === 200)).toBe(true);
    const late = (await call(peer, "GET", s.url + "/board", undefined, b)).json();
    expect(late.scene.elements).toHaveLength(520);
    expect(Date.now() - start).toBeLessThan(30000);
  }, 120000);
});
