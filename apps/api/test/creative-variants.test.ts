import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { AuthResponse, CreativeArtifactDetail, CreativeSpace, CreativeVariant } from "@academy/contracts";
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
import { processCreativeVariant } from "../src/modules/creative/variant-worker.js";
import { sweepCreativeAssets } from "../src/modules/creative/maintenance.js";
import type { Claims } from "../src/auth/plugin.js";
let ctx: TestContext,
  admin: ConsoleStandIn,
  author: AuthResponse,
  peer: AuthResponse,
  space: CreativeSpace,
  peerId: string;
const IP = "198.51.100.44";
const call = (
  u: AuthResponse,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  url: string,
  payload?: Record<string, unknown>,
) => ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload === undefined ? {} : { payload }) });
const participant = () => operatorSession(ctx, uniqueSlug("variant") + "@creative.test", IP);
const base = () => "/v1/creative/spaces/" + space.id;
const jobs = async (u = peer) => (await call(u, "GET", base() + "/variants")).json().variants as CreativeVariant[];
const getJob = async (id: string, u = peer) => (await jobs(u)).find((j) => j.id === id)!;
let workerError: unknown;
const work = () =>
  processCreativeVariant(ctx.services.sql, ctx.services.store, (e) => {
    workerError = e;
  });
async function invite(u: AuthResponse, role = "student") {
  expect((await call(author, "POST", base() + "/members", { email: u.user.email, role })).statusCode).toBe(201);
  expect((await call(u, "POST", base() + "/accept")).statusCode).toBe(200);
}
async function source() {
  const created = await call(author, "POST", base() + "/artifacts", { title: "Fixed study", kind: "document" });
  const aid = created.json().artifact.id,
    url = base() + "/artifacts/" + aid;
  expect(
    (await call(author, "PATCH", url, { revision: 1, content: { text: "Original fixed content" } })).statusCode,
  ).toBe(200);
  const upload = await ctx.app.inject({
    method: "POST",
    url: url + "/assets",
    headers: {
      ...bearer(author.token),
      "content-type": "application/octet-stream",
      "x-file-name": "reference.txt",
      "x-file-size": "5",
      "x-creative-revision": "2",
    },
    payload: Buffer.from("fixed"),
  });
  expect(upload.statusCode, upload.body).toBe(201);
  const version = await call(author, "POST", url + "/versions", { revision: 3 });
  expect(version.statusCode, version.body).toBe(201);
  const vid = version.json().version.id;
  const share = async (derive: boolean, enabled = true) => {
    const review = (await call(author, "GET", base() + "/reviews/" + vid)).json();
    return call(author, "PUT", base() + "/reviews/" + vid + "/sharing", {
      revision: review.sharing.revision,
      members: enabled ? [{ memberId: peerId, derive, comment: false }] : [],
    });
  };
  expect((await share(true)).statusCode).toBe(200);
  return { aid, vid, url, share, asset: upload.json().assets[0] };
}
async function queue(vid: string, u = peer, requestId = crypto.randomUUID()) {
  const r = await call(u, "POST", base() + "/reviews/" + vid + "/variants", {
    requestId,
    title: "Independent variant",
  });
  expect([200, 202], r.body).toContain(r.statusCode);
  return r.json().variant as CreativeVariant;
}
beforeAll(async () => {
  ctx = await createTestApp();
  admin = consoleStandIn(ctx);
  author = await participant();
  peer = await participant();
  await admin.creative(true);
  const r = await call(author, "POST", "/v1/creative/spaces", {
    scope: "platform",
    kind: "group",
    title: "Independent variants",
  });
  expect(r.statusCode, r.body).toBe(201);
  space = r.json().space;
  await invite(peer);
  peerId = (await call(peer, "GET", base())).json().members.find((m: { me: boolean }) => m.me).id;
}, 60000);
afterEach(async () => {
  await ctx.services.sql`update creative_variant_jobs set state='cancelled' where state in ('queued','working')`;
  await ctx.services.sql`update creative_asset_cleanup set retry_at=now()`;
  await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
});
afterAll(async () => {
  if (ctx && admin) await admin.creative(false);
  await ctx?.close();
});
describe("independent Creative variants", () => {
  it("copies the fixed version into new private content and files without inheriting grants", async () => {
    const s = await source();
    const job = await queue(s.vid);
    expect(job).toMatchObject({ state: "queued", artifactId: null });
    expect((await call(peer, "GET", s.url)).statusCode).toBe(404);
    expect((await jobs(author)).some((j) => j.id === job.id)).toBe(false);
    await call(author, "PATCH", s.url, { revision: 3, content: { text: "A later draft" } });
    expect(await work()).toBe(true);
    const done = await getJob(job.id);
    expect(done.state, String(workerError)).toBe("done");
    const d = (await call(peer, "GET", base() + "/artifacts/" + done.artifactId)).json() as CreativeArtifactDetail;
    expect(d).toMatchObject({
      artifact: { mine: true, visibility: "private", sourceVersionId: s.vid },
      content: { text: "Original fixed content" },
      shares: [],
    });
    expect(d.assets).toHaveLength(1);
    expect(d.assets[0]!.id).not.toBe(s.asset.id);
    const [oldKey, newKey] = await Promise.all(
      [s.asset.id, d.assets[0]!.id].map(
        (id) => ctx.services.sql<{ objectKey: string }[]>`select object_key from creative_assets where id=${id}`,
      ),
    );
    expect(newKey![0]!.objectKey).not.toBe(oldKey![0]!.objectKey);
    expect((await call(author, "GET", base() + "/artifacts/" + done.artifactId)).statusCode).toBe(404);
    await s.share(false, false);
    expect(
      (await call(peer, "GET", base() + "/artifacts/" + done.artifactId + "/assets/" + d.assets[0]!.id)).body,
    ).toBe("fixed");
    expect(
      (
        await call(peer, "PATCH", base() + "/artifacts/" + done.artifactId, {
          revision: 1,
          content: { text: "My new direction" },
        })
      ).statusCode,
    ).toBe(200);
    expect((await call(author, "GET", s.url)).json().content.text).toBe("A later draft");
  });
  it("requires explicit derivation and respects viewer, scope and own-job RLS boundaries", async () => {
    const s = await source();
    await s.share(false);
    expect(
      (
        await call(peer, "POST", base() + "/reviews/" + s.vid + "/variants", {
          requestId: crypto.randomUUID(),
          title: "No",
        })
      ).statusCode,
    ).toBe(403);
    const viewer = await participant();
    await invite(viewer, "viewer");
    expect(
      (
        await call(viewer, "POST", base() + "/reviews/" + s.vid + "/variants", {
          requestId: crypto.randomUUID(),
          title: "No",
        })
      ).statusCode,
    ).toBe(403);
    await s.share(true);
    const job = await queue(s.vid);
    const actor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(author.token));
    expect(
      await withCreative(ctx.services.sql, actor, (tx) => tx`select id from creative_variant_jobs where id=${job.id}`),
    ).toHaveLength(0);
    expect((await call(author, "POST", base() + "/variants/" + job.id + "/cancel")).statusCode).toBe(404);
    await admin.creative(false);
    expect((await call(peer, "GET", base() + "/variants")).statusCode).toBe(404);
    await work();
    await admin.creative(true);
    expect((await getJob(job.id)).state).toBe("failed");
    await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
  });
  it("reserves one copy for concurrent retries and rejects changed idempotency payloads", async () => {
    const s = await source(),
      requestId = crypto.randomUUID();
    const [a, b] = await Promise.all([queue(s.vid, peer, requestId), queue(s.vid, peer, requestId)]);
    expect(a.id).toBe(b.id);
    expect(
      (await call(peer, "POST", base() + "/reviews/" + s.vid + "/variants", { requestId, title: "Changed" }))
        .statusCode,
    ).toBe(409);
    await work();
    expect((await getJob(a.id)).state, String(workerError)).toBe("done");
    await s.share(false, false);
    expect((await queue(s.vid, peer, requestId)).artifactId).toBe((await getJob(a.id)).artifactId);
  });
  it("rechecks revocation after a file copy and publishes no partial draft", async () => {
    const s = await source(),
      job = await queue(s.vid);
    const original = ctx.services.store.put.bind(ctx.services.store);
    const mocked = vi.spyOn(ctx.services.store, "put").mockImplementationOnce(async (...args) => {
      const out = await original(...args);
      await s.share(false, false);
      return out;
    });
    try {
      await work();
    } finally {
      mocked.mockRestore();
    }
    const failed = await getJob(job.id);
    expect(failed).toMatchObject({ state: "failed", artifactId: null, errorCode: "access" });
    const [raw] = await ctx.services.sql<
      { artifactId: string; files: { objectKey: string }[] }[]
    >`select artifact_id,files from creative_variant_jobs where id=${job.id}`;
    expect(await ctx.services.sql`select id from creative_artifacts where id=${raw!.artifactId}`).toHaveLength(0);
    await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
    expect(await ctx.services.store.size(raw!.files[0]!.objectKey)).toBeNull();
  });
  it("retries a durable storage failure and preserves reserved files during cleanup", async () => {
    const s = await source(),
      job = await queue(s.vid);
    const actor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(peer.token));
    const quota = async () =>
      Number(
        (
          await withCreative(
            ctx.services.sql,
            actor,
            (tx) => tx<{ bytes: string }[]>`select creative_storage_bytes(${space.id}) as bytes`,
          )
        )[0]!.bytes,
      );
    const reserved = await quota();
    const mocked = vi.spyOn(ctx.services.store, "put").mockRejectedValueOnce(new Error("temporary storage failure"));
    try {
      await work();
    } finally {
      mocked.mockRestore();
    }
    expect((await getJob(job.id)).state).toBe("queued");
    expect(await quota()).toBe(reserved); // One physical key is counted once, including a cleanup retry.
    await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
    const [raw] = await ctx.services.sql<
      { files: { objectKey: string }[] }[]
    >`select files from creative_variant_jobs where id=${job.id}`;
    expect(
      await ctx.services
        .sql`select object_key from creative_asset_cleanup where object_key=${raw!.files[0]!.objectKey}`,
    ).toHaveLength(1);
    await ctx.services.sql`update creative_variant_jobs set retry_at=now() where id=${job.id}`;
    await work();
    expect((await getJob(job.id)).state, String(workerError)).toBe("done");
    await ctx.services
      .sql`update creative_asset_cleanup set retry_at=now() where object_key=${raw!.files[0]!.objectKey}`;
    await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
    expect(await ctx.services.store.size(raw!.files[0]!.objectKey)).toBe(5);
    const resume = await queue(s.vid);
    await ctx.services
      .sql`update creative_variant_jobs set state='working',lease_id=gen_random_uuid(),lease_until=now()-interval '1 second',attempts=1 where id=${resume.id}`;
    await work();
    expect((await getJob(resume.id)).state, String(workerError)).toBe("done");
  });
  it("cancels a running copy and cleans late files after account erasure", async () => {
    const s = await source(),
      job = await queue(s.vid);
    const original = ctx.services.store.put.bind(ctx.services.store);
    const mocked = vi.spyOn(ctx.services.store, "put").mockImplementationOnce(async (...args) => {
      expect((await call(peer, "POST", base() + "/variants/" + job.id + "/cancel")).statusCode).toBe(200);
      await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
      return original(...args);
    });
    try {
      await work();
    } finally {
      mocked.mockRestore();
    }
    expect((await getJob(job.id)).state).toBe("cancelled");
    const [raw] = await ctx.services.sql<
      { files: { objectKey: string }[] }[]
    >`select files from creative_variant_jobs where id=${job.id}`;
    await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
    expect(await ctx.services.store.size(raw!.files[0]!.objectKey)).toBeNull();
    const removed = await participant();
    await invite(removed);
    const removedId = (await call(removed, "GET", base())).json().members.find((m: { me: boolean }) => m.me).id;
    const review = (await call(author, "GET", base() + "/reviews/" + s.vid)).json();
    await call(author, "PUT", base() + "/reviews/" + s.vid + "/sharing", {
      revision: review.sharing.revision,
      members: [{ memberId: removedId, derive: true }],
    });
    const own = await queue(s.vid, removed);
    const [reservation] = await ctx.services.sql<
      { artifactId: string; files: { objectKey: string }[] }[]
    >`select artifact_id,files from creative_variant_jobs where id=${own.id}`;
    const deleting = vi.spyOn(ctx.services.store, "put").mockImplementationOnce(async (...args) => {
      await ctx.services.sql`delete from accounts where email=${removed.user.email} and tenant_id is null`;
      return original(...args);
    });
    try {
      await work();
    } finally {
      deleting.mockRestore();
    }
    await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
    expect(await ctx.services.sql`select id from creative_variant_jobs where id=${own.id}`).toHaveLength(0);
    expect(await ctx.services.sql`select id from creative_artifacts where id=${reservation!.artifactId}`).toHaveLength(
      0,
    );
    expect(await ctx.services.store.size(reservation!.files[0]!.objectKey)).toBeNull();
  });
  it("rejects corrupt source bytes and keeps copy reservations in storage and draft quotas", async () => {
    const s = await source();
    const actor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(peer.token));
    const quota = () =>
      withCreative(
        ctx.services.sql,
        actor,
        async (tx) =>
          (
            await tx<
              { bytes: string; count: number }[]
            >`select creative_storage_bytes(${space.id}) as bytes,creative_draft_count(${space.id}) as count`
          )[0]!,
      );
    const before = await quota(),
      job = await queue(s.vid),
      reserved = await quota();
    expect(Number(reserved.bytes)).toBe(Number(before.bytes) + 5);
    expect(reserved.count).toBe(before.count + 1);
    const [asset] = await ctx.services.sql<
      { objectKey: string }[]
    >`select object_key from creative_assets where id=${s.asset.id}`;
    await ctx.services.store.put(asset!.objectKey, Buffer.from("wrong"));
    await work();
    expect(await getJob(job.id)).toMatchObject({ state: "failed", errorCode: "integrity" });
    await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
    const after = await quota();
    expect(after.count).toBe(before.count);
    expect(Number(after.bytes)).toBe(Number(before.bytes));
    await ctx.services.store.put(asset!.objectKey, Buffer.from("fixed"));
  });
  it("serializes a student copy and normal draft creation against the same personal slot limit", async () => {
    const s = await source(),
      actor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(peer.token));
    await withCreative(ctx.services.sql, actor, async (tx) => {
      const [count] = await tx<{ n: number }[]>`select creative_draft_count(${space.id}) as n`;
      for (let n = count!.n; n < 99; n++)
        await tx`insert into creative_artifacts(space_id,owner_id,kind,title,content)
        values(${space.id},${peerId},'document','Quota fixture','{"text":""}'::jsonb)`;
    });
    try {
      const results = await Promise.all([
        call(peer, "POST", base() + "/reviews/" + s.vid + "/variants", {
          requestId: crypto.randomUUID(),
          title: "Last slot variant",
        }),
        call(peer, "POST", base() + "/artifacts", { title: "Last slot draft", kind: "document" }),
      ]);
      expect(results.filter((r) => r.statusCode === 409)).toHaveLength(1);
      expect(results.filter((r) => r.statusCode === 201 || r.statusCode === 202)).toHaveLength(1);
      expect(
        (
          await withCreative(
            ctx.services.sql,
            actor,
            (tx) => tx<{ n: number }[]>`select creative_draft_count(${space.id}) as n`,
          )
        )[0]!.n,
      ).toBe(100);
    } finally {
      await ctx.services.sql`delete from creative_artifacts where space_id=${space.id} and title='Quota fixture'`;
    }
  });
});
