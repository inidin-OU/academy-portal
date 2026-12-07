import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, waitMs, type TestContext } from "./helpers.js";
import WebSocket from "ws";
import * as Y from "yjs";
import { TestCollabClient } from "./collab-client.js";

// Two API nodes sharing PostgreSQL and Redis, as in a multi-node deployment.
let a: TestContext;
let b: TestContext;
let urlA: string;
let urlB: string;
beforeAll(async () => {
  a = await createTestApp();
  b = await createTestApp();
  await a.app.listen({ port: 0, host: "127.0.0.1" });
  await b.app.listen({ port: 0, host: "127.0.0.1" });
  urlA = `http://127.0.0.1:${(a.app.server.address() as AddressInfo).port}`;
  urlB = `http://127.0.0.1:${(b.app.server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await a.close();
  await b.close();
});

const call = (user: AuthResponse, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
  a.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });

async function hubWithDoc(kind: "doc" | "board" | "code" = "doc") {
  const owner = await signup(a.app);
  const editor = await addUser(a.app, owner, "student");
  const viewer = await addUser(a.app, owner, "student");
  const outsider = await addUser(a.app, owner, "student");
  const hub = (await call(owner, "POST", "/v1/hubs", { name: "Platform team", description: "Schema decisions" })).json()
    .hub;
  await call(owner, "POST", `/v1/hubs/${hub.id}/members`, { email: editor.user.email, role: "editor" });
  await call(owner, "POST", `/v1/hubs/${hub.id}/members`, { email: viewer.user.email, role: "viewer" });
  const doc = (await call(editor, "POST", `/v1/hubs/${hub.id}/docs`, { kind, title: "Notes" })).json().doc;
  return { owner, editor, viewer, outsider, hub, doc };
}

const clients: TestCollabClient[] = [];
const connect = (base: string, docId: string, user: AuthResponse) => {
  const c = new TestCollabClient(base, docId, user.token);
  clients.push(c);
  return c;
};
/** The same numbers in every run (robust tests, ADR 0518): mulberry32 from a seed. */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const until = async (fn: () => boolean, timeout = waitMs(3000)) => {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > timeout) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 10));
  }
};
const untilStored = async (fn: () => Promise<boolean>, timeout: number) => {
  const start = Date.now();
  while (!(await fn())) {
    if (Date.now() - start > timeout) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 50));
  }
};
/**
 * Makes the database refuse one document's writes to a table (its log, or its snapshot), as a
 * storage failure would, and counts the refusals (a sequence: a refusal rolls back all else).
 */
const refuseWrites = async (table: "collab_updates" | "collab_docs", docId: string) => {
  const name = `test_collab_refuse_${table === "collab_docs" ? "s" : "u"}_${docId.replace(/-/g, "").slice(0, 16)}`;
  const [column, event] = table === "collab_docs" ? ["id", "update of snapshot"] : ["doc_id", "insert"];
  await a.services.sql.unsafe(`
    create sequence ${name};
    create function ${name}() returns trigger language plpgsql security definer as $$
      begin
        if new.${column} = '${docId}' then perform nextval('${name}'); raise exception 'refused for the test'; end if;
        return new;
      end $$;
    create trigger ${name} before ${event} on ${table} for each row execute function ${name}();
  `);
  return {
    refused: async () => {
      const [row] = await a.services.sql.unsafe(
        `select case when is_called then last_value else 0 end as n from ${name}`,
      );
      return Number(row!.n);
    },
    lift: () =>
      a.services.sql.unsafe(`drop trigger ${name} on ${table}; drop function ${name}(); drop sequence ${name};`),
  };
};
/** The text a document's storage holds: its snapshot and the update log after it. */
const storedText = async (docId: string) => {
  // One statement, so a compaction can't fall between reading the snapshot and reading the log.
  const rows = await a.services.sql<{ data: Buffer }[]>`
    select data from (
      select 0 as part, 0::bigint as id, snapshot as data from collab_docs where id = ${docId} and snapshot is not null
      union all
      select 1, id, data from collab_updates where doc_id = ${docId}
    ) s order by part, id
  `;
  const stored = new Y.Doc();
  for (const { data } of rows) Y.applyUpdate(stored, new Uint8Array(data));
  return stored.getText("text").toString();
};

describe("team hubs", () => {
  it("manages members and roles, and hides hubs from non-members", async () => {
    const { owner, editor, viewer, outsider, hub, doc } = await hubWithDoc();
    const detail = (await call(editor, "GET", `/v1/hubs/${hub.id}`)).json().hub;
    expect(detail.myRole).toBe("editor");
    expect(detail.members.map((m: { role: string }) => m.role)).toEqual(["owner", "editor", "viewer"]);
    expect(detail.docs).toEqual([expect.objectContaining({ id: doc.id, kind: "doc", title: "Notes" })]);
    expect((await call(editor, "GET", "/v1/hubs")).json().hubs.map((h: { id: string }) => h.id)).toEqual([hub.id]);

    expect((await call(outsider, "GET", `/v1/hubs/${hub.id}`)).statusCode).toBe(404);
    expect((await call(outsider, "GET", `/v1/collab-docs/${doc.id}`)).statusCode).toBe(404);
    expect((await call(viewer, "POST", `/v1/hubs/${hub.id}/docs`, { kind: "doc", title: "Nope" })).statusCode).toBe(
      403,
    );
    expect((await call(editor, "POST", `/v1/hubs/${hub.id}/members`, { email: outsider.user.email })).statusCode).toBe(
      403,
    );
    expect((await call(owner, "POST", `/v1/hubs/${hub.id}/members`, { email: "nobody@example.com" })).statusCode).toBe(
      404,
    );
    // A hub keeps at least one owner; members may leave.
    expect((await call(owner, "DELETE", `/v1/hubs/${hub.id}/members/${owner.user.id}`)).statusCode).toBe(409);
    expect((await call(viewer, "DELETE", `/v1/hubs/${hub.id}/members/${viewer.user.id}`)).statusCode).toBe(204);
    expect((await call(viewer, "GET", `/v1/hubs/${hub.id}`)).statusCode).toBe(404);

    const other = await signup(a.app);
    expect(
      (await a.app.inject({ method: "GET", url: `/v1/hubs/${hub.id}`, headers: bearer(other.token) })).statusCode,
    ).toBe(404);
  });
});

describe("collaborative documents", () => {
  it("syncs edits and presence between editors on different nodes, and persists them", async () => {
    const { owner, editor, doc } = await hubWithDoc();
    const c1 = connect(urlA, doc.id, editor);
    const c2 = connect(urlB, doc.id, owner);
    await Promise.all([c1.whenSynced(), c2.whenSynced()]);
    expect(c1.role).toBe("editor");

    c1.text.insert(0, "Decision: use Postgres. ");
    await until(() => c2.text.toString() === "Decision: use Postgres. ");
    c2.text.insert(c2.text.length, "Agreed.");
    await until(() => c1.text.toString() === "Decision: use Postgres. Agreed.");

    c1.awareness.setLocalStateField("user", { name: "Editor", color: "#2a78d6" });
    await until(() =>
      [...c2.awareness.getStates().values()].some((s) => (s as { user?: { name: string } }).user?.name === "Editor"),
    );

    // A later client, on either node, loads the stored state, once it is stored.
    await untilStored(async () => (await storedText(doc.id)) === "Decision: use Postgres. Agreed.", waitMs(10000));
    const c3 = connect(urlA, doc.id, owner);
    await c3.whenSynced();
    expect(c3.text.toString()).toBe("Decision: use Postgres. Agreed.");
  });

  it("serves a node that loads a document late the edits another node has not stored yet", async () => {
    const { owner, editor, doc } = await hubWithDoc();
    const c1 = connect(urlA, doc.id, editor);
    await c1.whenSynced();
    c1.text.insert(0, "fresh edit");
    // Immediately, before node A's batched write: node B loads from storage and asks node A for the rest.
    const c2 = connect(urlB, doc.id, owner);
    await c2.whenSynced();
    await until(() => c2.text.toString() === "fresh edit");
    expect(c2.text.toString()).toBe("fresh edit");
  });

  it("drops edits from viewers and refuses outsiders", async () => {
    const { editor, viewer, outsider, doc } = await hubWithDoc();
    const ed = connect(urlA, doc.id, editor);
    const vw = connect(urlA, doc.id, viewer);
    await Promise.all([ed.whenSynced(), vw.whenSynced()]);
    expect(vw.role).toBe("viewer");
    vw.text.insert(0, "vandalism");
    ed.text.insert(0, "real content");
    await until(() => vw.text.toString().includes("real content"));
    await new Promise((r) => setTimeout(r, 200));
    expect(ed.text.toString()).toBe("real content");

    const out = connect(urlA, doc.id, outsider);
    expect((await out.whenClosed()).code).toBe(4404);
    const forged = new TestCollabClient(urlA, doc.id, "not-a-token");
    expect((await forged.whenClosed()).code).toBe(4401);
    // A first frame that isn't JSON is no auth frame: refused as such, not an internal error.
    for (const first of ["{", "not json", "[1,"]) {
      const raw = new WebSocket(`${urlA.replace(/^http/, "ws")}/v1/collab/${doc.id}`);
      const closed = new Promise<number>((resolve) => raw.on("close", (code) => resolve(code)));
      raw.on("open", () => raw.send(first));
      expect(await closed, first).toBe(4401);
    }
  });

  it("re-authorises live connections when membership changes", async () => {
    const { owner, editor, hub, doc } = await hubWithDoc();
    const ed = connect(urlB, doc.id, editor);
    await ed.whenSynced();
    expect((await call(owner, "DELETE", `/v1/hubs/${hub.id}/members/${editor.user.id}`)).statusCode).toBe(204);
    // Closed on node B by a revoke issued on node A.
    expect((await ed.whenClosed()).code).toBe(4000);
    const again = connect(urlB, doc.id, editor);
    expect((await again.whenClosed()).code).toBe(4404);
  });

  it("compacts the update log into a snapshot without losing content", async () => {
    const { editor, doc } = await hubWithDoc();
    const c = connect(urlA, doc.id, editor);
    await c.whenSynced();
    for (let i = 0; i < 260; i++) {
      c.text.insert(c.text.length, `${i % 10}`);
      if (i % 20 === 0) await new Promise((r) => setTimeout(r, 160)); // spread over several write batches
    }
    const expected = c.text.toString();
    const target = { id: doc.id, tenantId: editor.user.tenantId };
    // While the last edits are still on their way, and the node's own compaction may be running: nothing is lost.
    await a.services.collab.compact(target);
    // The node writes edits in batches, so the last ones reach the log a moment later. Wait for that instead
    // of assuming it already happened: on a slow CI runner the compaction once found the log still empty, and no
    // snapshot came of it.
    const start = Date.now();
    while ((await storedText(doc.id)) !== expected) {
      if (Date.now() - start > waitMs(5000)) throw new Error("the edits were not stored in time");
      await new Promise((r) => setTimeout(r, 50));
    }
    // Everything is stored and nobody edits: the whole log folds into the snapshot.
    await a.services.collab.compact(target);
    const [row] = await a.services.sql<{ snapshot: Buffer | null; updates: number }[]>`
      select snapshot, (select count(*)::int from collab_updates where doc_id = ${doc.id}) as updates from collab_docs where id = ${doc.id}
    `;
    expect(row!.snapshot).not.toBeNull();
    expect(row!.updates).toBe(0);
    expect(await storedText(doc.id)).toBe(expected);
    const fresh = connect(urlB, doc.id, editor);
    await fresh.whenSynced();
    expect(fresh.text.toString()).toBe(expected);
  });

  it("writes edits again by itself after a failed write, with no further edit", async () => {
    const { editor, doc } = await hubWithDoc();
    const c = connect(urlA, doc.id, editor);
    await c.whenSynced();
    const refusal = await refuseWrites("collab_updates", doc.id);
    try {
      c.text.insert(0, "Kept through a failed write.");
      // A second refusal with no edit after the first: the node retried by itself.
      await untilStored(async () => (await refusal.refused()) >= 2, waitMs(10000));
      expect(await storedText(doc.id)).toBe("");
    } finally {
      await refusal.lift();
    }
    await untilStored(async () => (await storedText(doc.id)) === "Kept through a failed write.", waitMs(15000));
    expect(await storedText(doc.id)).toBe("Kept through a failed write.");
  });

  it("writes no edit twice when a compaction fails after its batch was stored", async () => {
    const { editor, doc } = await hubWithDoc();
    const c = connect(urlA, doc.id, editor);
    await c.whenSynced();
    const refusal = await refuseWrites("collab_docs", doc.id);
    try {
      // Enough edits for the log to reach its compaction size: the node compacts, and that fails.
      for (let i = 0; i < 210; i++) c.text.insert(c.text.length, `${i % 10}`);
      await untilStored(async () => (await refusal.refused()) >= 1, waitMs(10000));
      // The next write carries only the new edit, not the stored batch again.
      c.text.insert(c.text.length, "!");
      const expected = c.text.toString();
      await untilStored(async () => (await storedText(doc.id)) === expected, waitMs(10000));
      const [log] = await a.services.sql<{ rows: number; distinct: number }[]>`
        select count(*)::int as rows, count(distinct data)::int as distinct from collab_updates where doc_id = ${doc.id}
      `;
      expect(log!.rows).toBeGreaterThan(200);
      expect(log!.rows).toBe(log!.distinct);
    } finally {
      await refusal.lift();
    }
  });

  it("deleting a document disconnects its editors", async () => {
    const { owner, editor, doc } = await hubWithDoc();
    const ed = connect(urlA, doc.id, editor);
    await ed.whenSynced();
    expect((await call(owner, "DELETE", `/v1/collab-docs/${doc.id}`)).statusCode).toBe(204);
    expect((await ed.whenClosed()).code).toBe(4404);
  });

  // Correctness under concurrency. Clients and both nodes share this test's single thread here,
  // so latency is measured separately, out of process (scripts/collab-load.ts).
  it("holds 50 concurrent editors on one document, converging on every client", async () => {
    const { owner, hub, doc } = await hubWithDoc();
    const users = await Promise.all(
      Array.from({ length: 49 }, async () => {
        const u = await addUser(a.app, owner, "student");
        await call(owner, "POST", `/v1/hubs/${hub.id}/members`, { email: u.user.email, role: "editor" });
        return u;
      }),
    );
    const editors = [owner, ...users].map((u, i) => connect(i % 2 ? urlB : urlA, doc.id, u));
    await Promise.all(editors.map((c) => c.whenSynced()));

    const EDITS = 20;
    // Measure how long an edit takes to show up everywhere else.
    const latencies: number[] = [];
    const observe = (c: TestCollabClient) =>
      c.text.observe((e) => {
        const now = performance.now();
        for (const d of e.changes.delta) {
          if (typeof d.insert !== "string") continue;
          for (const m of d.insert.matchAll(/\[(\d+(?:\.\d+)?)\]/g)) latencies.push(now - Number(m[1]));
        }
      });
    editors.forEach(observe);
    const started = performance.now();
    await Promise.all(
      editors.map(async (c, i) => {
        const random = seeded(i + 1);
        for (let k = 0; k < EDITS; k++) {
          c.awareness.setLocalStateField("cursor", { k });
          // At the start or the end (never inside another edit), so concurrent inserts interleave at both ends.
          c.text.insert(random() < 0.5 ? 0 : c.text.length, `<${i}:${k}[${performance.now().toFixed(1)}]>`);
          await new Promise((r) => setTimeout(r, 5 + random() * 20));
        }
      }),
    );
    const marker = /<\d+:\d+\[/g;
    await until(
      () => editors.every((c) => (c.text.toString().match(marker)?.length ?? 0) === 50 * EDITS),
      waitMs(15_000),
    );
    const elapsed = performance.now() - started;
    const final = editors[0]!.text.toString();
    expect(editors.every((c) => c.text.toString() === final)).toBe(true);

    latencies.sort((x, y) => x - y);
    const p = (q: number) => latencies[Math.min(latencies.length - 1, Math.floor(q * latencies.length))]!;
    console.log(
      `50 editors × ${EDITS} edits: converged in ${Math.round(elapsed)} ms; remote-edit latency p50 ${p(0.5).toFixed(1)} ms, p95 ${p(0.95).toFixed(1)} ms, p99 ${p(0.99).toFixed(1)} ms over ${latencies.length} deliveries`,
    );
    expect(latencies.length).toBeGreaterThanOrEqual(50 * EDITS * 49);
  }, 60_000);
});

afterAll(() => {
  for (const c of clients) c.close();
});
