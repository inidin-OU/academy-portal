import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import * as Y from "yjs";
import type { AuthResponse, CreativeSpace } from "@academy/contracts";
import {
  bearer,
  createTestApp,
  operatorSession,
  consoleStandIn,
  type ConsoleStandIn,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";
import { CreativeTextClient, until } from "./creative-collab-client.js";
import { creativeActor, withCreative } from "../src/modules/creative/access.js";
import { revokedAccountKey, REVOKE_FOREVER, type Claims } from "../src/auth/plugin.js";
let a: TestContext,
  b: TestContext,
  urlA: string,
  urlB: string,
  admin: ConsoleStandIn,
  author: AuthResponse,
  peer: AuthResponse,
  viewer: AuthResponse,
  space: CreativeSpace;
let peerId: string, viewerId: string;
const IP = "198.51.100.45",
  clients: CreativeTextClient[] = [];
const call = (
  u: AuthResponse,
  method: "GET" | "POST" | "PATCH" | "PUT",
  url: string,
  payload?: Record<string, unknown>,
) => a.app.inject({ method, url, headers: bearer(u.token), ...(payload === undefined ? {} : { payload }) });
const base = () => "/v1/creative/spaces/" + space.id;
const participant = () => operatorSession(a, uniqueSlug("text") + "@creative.test", IP);
async function start(node: TestContext) {
  await node.app.listen({ host: "127.0.0.1", port: 0 });
  return "http://127.0.0.1:" + (node.app.server.address() as AddressInfo).port;
}
async function invite(u: AuthResponse, role = "student") {
  await call(author, "POST", base() + "/members", { email: u.user.email, role });
  await call(u, "POST", base() + "/accept");
}
async function source(shared = true) {
  const made = await call(author, "POST", base() + "/artifacts", { title: "Shared text", kind: "document" });
  const id = made.json().artifact.id,
    url = base() + "/artifacts/" + id;
  expect((await call(author, "PATCH", url, { revision: 1, content: { text: "Start. " } })).statusCode).toBe(200);
  if (shared)
    expect(
      (
        await call(author, "PUT", url + "/sharing", {
          revision: 2,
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
async function connect(u: AuthResponse, id: string, server = urlA) {
  const c = new CreativeTextClient(server, space.id, id, u.token);
  clients.push(c);
  await c.connect();
  return c;
}
beforeAll(async () => {
  a = await createTestApp();
  b = await createTestApp();
  urlA = await start(a);
  urlB = await start(b);
  admin = consoleStandIn(a);
  author = await participant();
  peer = await participant();
  viewer = await participant();
  await admin.creative(true);
  const r = await call(author, "POST", "/v1/creative/spaces", {
    scope: "platform",
    kind: "group",
    title: "Concurrent creative writing",
  });
  expect(r.statusCode, r.body).toBe(201);
  space = r.json().space;
  await invite(peer);
  await invite(viewer, "viewer");
  peerId = (await call(peer, "GET", base())).json().members.find((m: { me: boolean }) => m.me).id;
  viewerId = (await call(viewer, "GET", base())).json().members.find((m: { me: boolean }) => m.me).id;
}, 120000);
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.destroy()));
});
afterAll(async () => {
  if (a && admin) await admin.creative(false);
  await a?.close();
  await b?.close();
});
describe("durable Creative text collaboration", () => {
  it("keeps private drafts and CRDT state out of trainer, viewer and platform administration access", async () => {
    const s = await source(false);
    for (const u of [peer, viewer]) expect((await call(u, "POST", s.url + "/text/session")).statusCode).toBe(404);
    const owner = await connect(author, s.id);
    expect(owner.value).toBe("Start. ");
    const actor = await creativeActor(a.services.sql, a.app.jwt.verify<Claims>(peer.token));
    expect(
      await withCreative(
        a.services.sql,
        actor,
        (tx) => tx`select artifact_id from creative_text_states where artifact_id=${s.id}`,
      ),
    ).toHaveLength(0);
    expect(
      (await call(author, "PATCH", s.url, { revision: 2, content: { text: "Overwrite shared state" } })).json().error,
    ).toBe("creative_editor_required");
  });
  it("merges concurrent writers on separate nodes and snapshots only committed materialized text", async () => {
    const s = await source(),
      c1 = await connect(author, s.id),
      c2 = await connect(peer, s.id, urlB);
    c1.text.insert(c1.text.length, "Alpha. ");
    c2.text.insert(c2.text.length, "Beta. ");
    const ack = await Promise.all([c1.push(), c2.push()]);
    expect(ack.map((r) => r.status)).toEqual([200, 200]);
    await until(() => c1.value === c2.value && c1.value.includes("Alpha.") && c1.value.includes("Beta."));
    await until(() => c1.members.length === 2 && c2.members.length === 2);
    const stored = (await call(author, "GET", s.url)).json();
    expect(stored.content.text).toBe(c1.value);
    const saved = await call(author, "POST", s.url + "/versions", { revision: stored.artifact.revision });
    expect(saved.statusCode, saved.body).toBe(201);
    c2.text.insert(c2.text.length, "Later.");
    expect((await c2.push()).status).toBe(200);
    const version = await call(author, "GET", s.url + "/versions/" + saved.json().version.id);
    expect(version.json().content.text).toBe(stored.content.text);
  });
  it("serves an uninitialized viewer without write rights and restores offline edits after a node restart", async () => {
    const s = await source(),
      read = await connect(viewer, s.id, urlB);
    expect(read.value).toBe("Start. ");
    expect(read.editable).toBe(false);
    const c1 = await connect(author, s.id),
      c2 = await connect(peer, s.id, urlB);
    await until(() => read.fallback === null);
    await c2.close();
    c2.text.insert(c2.text.length, "Offline. ");
    c1.text.insert(0, "Online. ");
    expect((await c1.push()).status).toBe(200);
    await read.close();
    await b.close();
    b = await createTestApp();
    urlB = await start(b);
    c2.base = urlB;
    await c2.connect();
    expect((await c2.push()).status).toBe(200);
    await until(() => c1.value === c2.value && c1.value.includes("Online.") && c1.value.includes("Offline."));
    const late = await connect(viewer, s.id, urlB);
    expect(late.value).toBe(c1.value);
  }, 60000);
  it("does not acknowledge or broadcast an update when the publication transaction fails", async () => {
    const s = await source(),
      c1 = await connect(author, s.id),
      c2 = await connect(peer, s.id, urlB);
    const before = (await call(author, "GET", s.url)).json();
    await a.services.sql.unsafe(
      "alter table creative_artifacts add constraint creative_test_fail check(id<>'" + s.id + "') not valid",
    );
    try {
      c1.text.insert(0, "Not committed. ");
      expect((await c1.push()).status).toBe(500);
      const stored = (await call(author, "GET", s.url)).json();
      expect(stored.content).toEqual(before.content);
      expect(stored.artifact.revision).toBe(before.artifact.revision);
      const states = c2.states;
      c2.pull();
      await until(() => c2.states > states);
      expect(c2.value).toBe("Start. ");
    } finally {
      await a.services.sql.unsafe("alter table creative_artifacts drop constraint creative_test_fail");
    }
    expect((await c1.push()).status).toBe(200);
    await until(() => c2.value === c1.value);
  });
  it("rejects viewer writes, malformed updates, foreign roots and oversized text without changing the document", async () => {
    const s = await source(),
      owner = await connect(author, s.id),
      read = await connect(viewer, s.id);
    read.text.insert(0, "Forbidden. ");
    expect((await read.push()).status).toBe(403);
    expect((await owner.push(Buffer.from([255]))).status).toBe(400);
    const foreign = new Y.Doc();
    foreign.getMap("secret").set("html", "<script>bad()</script>");
    expect((await owner.push(Y.encodeStateAsUpdate(foreign))).status).toBe(400);
    foreign.destroy();
    const huge = new Y.Doc();
    huge.getText("text").insert(0, "x".repeat(1_000_001));
    expect((await owner.push(Y.encodeStateAsUpdate(huge))).status).toBe(400);
    huge.destroy();
    expect((await call(author, "GET", s.url)).json().content.text).toBe("Start. ");
  }, 60000);
  it("applies sharing, scope, archive and account revocation to open sockets and future writes", async () => {
    const s = await source(),
      p = await connect(peer, s.id);
    let d = (await call(author, "GET", s.url)).json();
    await call(author, "PUT", s.url + "/sharing", {
      revision: d.artifact.revision,
      visibility: "private",
      members: [],
    });
    await until(() => p.closed !== null);
    expect(p.closed).toBe(4403);
    d = (await call(author, "GET", s.url)).json();
    await call(author, "PUT", s.url + "/sharing", {
      revision: d.artifact.revision,
      visibility: "private",
      members: [{ memberId: peerId, role: "editor" }],
    });
    const live = await connect(peer, s.id);
    await call(author, "PATCH", base(), { status: "archived" });
    await until(() => !live.editable);
    live.text.insert(0, "No.");
    expect((await live.push()).status).toBe(403);
    await call(author, "PATCH", base(), { status: "active" });
    await until(() => live.editable);
    const claims = a.app.jwt.verify<Claims>(peer.token);
    await a.services.redis.set(revokedAccountKey(claims.acc!), String(REVOKE_FOREVER), "EX", 60);
    try {
      await until(() => live.closed !== null);
      expect((await live.push()).status).toBe(401);
    } finally {
      await a.services.redis.del(revokedAccountKey(claims.acc!));
    }
    const scoped = await connect(peer, s.id);
    await admin.creative(false);
    try {
      await until(() => scoped.closed !== null);
      expect((await call(peer, "POST", s.url + "/text/session")).statusCode).toBe(404);
    } finally {
      await admin.creative(true);
    }
  }, 60000);
  it("consumes a short-lived ticket once and rechecks access after ticket issuance", async () => {
    const s = await source(),
      r = await call(peer, "POST", s.url + "/text/session"),
      ticket = r.json().ticket;
    expect(r.statusCode, r.body).toBe(200);
    expect(r.headers["cache-control"]).toBe("private, no-store");
    expect(await a.services.redis.ttl("creative:text:ticket:" + ticket)).toBeGreaterThan(0);
    const c = new CreativeTextClient(urlA, space.id, s.id, peer.token);
    clients.push(c);
    await c.connect(ticket);
    const duplicate = new WebSocket(urlB.replace(/^http/, "ws") + "/v1/creative/text/socket");
    duplicate.on("open", () => duplicate.send(JSON.stringify({ op: "auth", ticket })));
    duplicate.on("error", () => {});
    const code = await new Promise<number>((resolve) => duplicate.once("close", resolve));
    expect(code).toBe(4401);
    const next = (await call(peer, "POST", s.url + "/text/session")).json().ticket;
    const d = (await call(author, "GET", s.url)).json();
    await call(author, "PUT", s.url + "/sharing", {
      revision: d.artifact.revision,
      visibility: "private",
      members: [],
    });
    const denied = new CreativeTextClient(urlA, space.id, s.id, peer.token);
    clients.push(denied);
    await expect(denied.connect(next)).rejects.toThrow("socket closed");
    expect(denied.states).toBe(0);
  });
  it("persists and converges 20 simultaneous participants without losing acknowledged edits", async () => {
    const setupStarted = Date.now();
    const s = await source(),
      d = (await call(author, "GET", s.url)).json();
    await call(author, "PUT", s.url + "/sharing", {
      revision: d.artifact.revision,
      visibility: "space",
      spaceRole: "editor",
    });
    const users: AuthResponse[] = [];
    for (let n = 0; n < 20; n++) {
      const email = uniqueSlug("writer") + "@creative.test";
      const [account] = await a.services.sql<
        { id: string }[]
      >`insert into accounts(email,name,password_hash,email_verified_at)
        select ${email},${"Writer " + n},password_hash,now() from accounts where email=${author.user.email} and tenant_id is null returning id`;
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
          name: "Writer " + n,
          email,
        }),
        user: { ...author.user, id: account!.id, email, name: "Writer " + n },
      });
    }
    console.info("Creative load fixtures: " + (Date.now() - setupStarted) + " ms");
    const connected = await Promise.allSettled(users.map((u, n) => connect(u, s.id, n % 2 ? urlA : urlB)));
    const writers = connected.map((r) => {
      if (r.status === "rejected") throw r.reason;
      return r.value;
    });
    console.info("Creative load connected: " + (Date.now() - setupStarted) + " ms");
    const started = Date.now();
    writers.forEach((c, n) => c.text.insert(c.text.length, "[" + n + "]"));
    const replies = await Promise.all(writers.map((c) => c.push()));
    console.info("Creative load committed: " + (Date.now() - started) + " ms");
    expect(replies.every((r) => r.status === 200)).toBe(true);
    await until(
      () =>
        writers.every((c) => c.value === writers[0]!.value) &&
        users.every((_u, n) => writers[0]!.value.includes("[" + n + "]")),
      30000,
    );
    const elapsed = Date.now() - started,
      stored = (await call(author, "GET", s.url)).json();
    expect(stored.content.text).toBe(writers[0]!.value);
    console.info("Creative 20-participant convergence: " + elapsed + " ms");
    expect(elapsed).toBeLessThan(30000);
  }, 120000);
});
