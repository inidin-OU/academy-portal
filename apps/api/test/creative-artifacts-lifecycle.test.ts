// The end of private Creative drafts: file clean-up, erasure with the account, permanent deletion, the event relay
// and an archived room. One part of the draft tests (see creative-artifacts.test.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, CreativeArtifactDetail, CreativeSpace } from "@academy/contracts";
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
import { relayCreativeEvents, sweepCreativeAssets } from "../src/modules/creative/maintenance.js";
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
/* oxlint-disable vitest/no-standalone-expect -- a copy of the hook in creative-artifacts.test.ts, which reports its expects once. */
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
/* oxlint-enable vitest/no-standalone-expect */
afterAll(async () => {
  if (ctx && admin) await admin.creative(false);
  await ctx?.close();
});
describe("private Creative drafts", () => {
  it("retains a published file when compensation encounters an uncertain database commit", async () => {
    const d = await create(),
      url = base() + "/artifacts/" + d.artifact.id;
    const uploaded = await ctx.app.inject({
      method: "POST",
      url: url + "/assets",
      headers: {
        ...bearer(student.token),
        "content-type": "application/octet-stream",
        "x-file-name": "ready.txt",
        "x-file-size": "5",
        "x-creative-revision": "1",
      },
      payload: Buffer.from("ready"),
    });
    expect(uploaded.statusCode, uploaded.body).toBe(201);
    const [asset] = await ctx.services.sql<
      { objectKey: string }[]
    >`select object_key from creative_assets where artifact_id=${d.artifact.id}`;
    await ctx.services.sql`insert into creative_asset_cleanup(object_key,bytes) values(${asset!.objectKey},5)`;
    await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
    expect(await ctx.services.store.size(asset!.objectKey)).toBe(5);
    expect(
      await ctx.services.sql`select object_key from creative_asset_cleanup where object_key=${asset!.objectKey}`,
    ).toHaveLength(0);
  });
  it("erases unshared private work with its account and anonymises intentionally shared work", async () => {
    const author = await participant();
    await invite(author);
    const privateDraft = await create(author),
      sharedDraft = await create(author);
    const sharedUrl = base() + "/artifacts/" + sharedDraft.artifact.id;
    expect((await call(author, "PUT", sharedUrl + "/sharing", { revision: 1, visibility: "space" })).statusCode).toBe(
      200,
    );
    expect((await call(author, "POST", sharedUrl + "/versions", { revision: 2 })).statusCode).toBe(201);
    await ctx.services.sql`delete from accounts where email=${author.user.email} and tenant_id is null`;
    expect(await ctx.services.sql`select id from creative_artifacts where id=${privateDraft.artifact.id}`).toHaveLength(
      0,
    );
    const shared = await call(trainer, "GET", sharedUrl);
    expect(shared.statusCode, shared.body).toBe(200);
    expect(shared.json().artifact).toMatchObject({ ownerId: null, ownerName: null });
    expect((await call(trainer, "GET", sharedUrl + "/versions")).json().versions).toHaveLength(1);
  });

  it("lets only the owner permanently delete a shared draft, its versions and stored files", async () => {
    let d = await create();
    const url = base() + "/artifacts/" + d.artifact.id;
    const uploaded = await ctx.app.inject({
      method: "POST",
      url: url + "/assets",
      headers: {
        ...bearer(student.token),
        "content-type": "application/octet-stream",
        "x-file-name": "erase.txt",
        "x-file-size": "5",
        "x-creative-revision": "1",
      },
      payload: Buffer.from("erase"),
    });
    expect(uploaded.statusCode, uploaded.body).toBe(201);
    d = uploaded.json();
    await call(student, "POST", url + "/versions", { revision: d.artifact.revision });
    const [stored] = await ctx.services.sql<
      { objectKey: string }[]
    >`select object_key from creative_assets where artifact_id=${d.artifact.id}`;
    d = (
      await call(student, "PUT", url + "/sharing", {
        revision: d.artifact.revision,
        visibility: "space",
        spaceRole: "editor",
      })
    ).json();
    expect((await call(peer, "DELETE", url, { revision: d.artifact.revision })).statusCode).toBe(403);
    expect((await call(student, "DELETE", url, { revision: 1 })).statusCode).toBe(409);
    const actor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(student.token));
    const capacity = async () =>
      Number(
        (
          await withCreative(
            ctx.services.sql,
            actor,
            (tx) => tx<{ bytes: string }[]>`select creative_storage_bytes(${space.id}) as bytes`,
          )
        )[0]!.bytes,
      );
    // Files earlier cases left for the clean-up go first: the room's figure below then changes by this draft's only.
    await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
    const beforeDelete = await capacity();
    expect((await call(student, "DELETE", url, { revision: d.artifact.revision })).statusCode).toBe(204);
    expect(await capacity()).toBe(beforeDelete); // Pending cleanup still consumes capacity.
    expect((await call(student, "GET", url)).statusCode).toBe(404);
    expect((await call(peer, "GET", url)).statusCode).toBe(404);
    // In the owner's trash (ADR 0326) with its versions and files; deleting it there deletes them for good.
    expect(await ctx.services.sql`select id from creative_versions where artifact_id=${d.artifact.id}`).toHaveLength(1);
    const [entry] = await ctx.services.sql<{ id: string }[]>`select id from trash_items where item_id=${d.artifact.id}`;
    expect((await call(peer, "DELETE", "/v1/trash/" + entry!.id)).statusCode).toBe(404);
    expect((await call(student, "DELETE", "/v1/trash/" + entry!.id)).statusCode).toBe(200);
    expect(await ctx.services.sql`select id from creative_versions where artifact_id=${d.artifact.id}`).toHaveLength(0);
    expect(await ctx.services.sql`select id from creative_assets where artifact_id=${d.artifact.id}`).toHaveLength(0);
    await sweepCreativeAssets(ctx.services.sql, ctx.services.store);
    expect(await ctx.services.store.get(stored!.objectKey)).toBeNull();
    expect(await capacity()).toBe(beforeDelete - 5);
  });
  it("retries durable invalidations after a publisher failure without exposing private metadata", async () => {
    while (await relayCreativeEvents(ctx.services.sql, { publish: async () => 1 })) {
      /* relays what the cases before left, until nothing is left */
    }
    const draft = await create();
    const [event] = await ctx.services.sql<
      { id: string }[]
    >`select id from creative_events where data->>'targetId'=${draft.artifact.id} and type='artifact.created'`;
    await expect(
      relayCreativeEvents(ctx.services.sql, {
        publish: async () => {
          throw new Error("offline");
        },
      }),
    ).rejects.toThrow("offline");
    const [pending] = await ctx.services.sql<
      { processedAt: Date | null }[]
    >`select processed_at from creative_events where id=${event!.id}`;
    expect(pending!.processedAt).toBeNull();
    const messages: string[] = [];
    expect(
      await relayCreativeEvents(ctx.services.sql, {
        publish: async (_channel, message) => {
          messages.push(message);
          return 1;
        },
      }),
    ).toBeGreaterThan(0);
    expect(messages.map((m) => JSON.parse(m))).toContainEqual({ kind: "creative.changed", spaceId: space.id });
    expect(messages.join("")).not.toContain(draft.artifact.id);
    expect(messages.join("")).not.toContain(draft.artifact.title);
    expect(await relayCreativeEvents(ctx.services.sql, { publish: async () => 1 })).toBe(0);
  });
  it("permits privacy revocation while the room is archived and rejects active links", async () => {
    const d = await create();
    const url = base() + "/artifacts/" + d.artifact.id;
    await call(student, "PUT", url + "/sharing", { revision: 1, visibility: "space", spaceRole: "editor" });
    expect((await call(trainer, "PATCH", base(), { status: "archived" })).statusCode).toBe(200);
    const actor = await creativeActor(ctx.services.sql, ctx.app.jwt.verify<Claims>(student.token));
    const access = await withCreative(
      ctx.services.sql,
      actor,
      (tx) =>
        tx`select creative_artifact_access(${d.artifact.id},null) as nullable,creative_artifact_access(${d.artifact.id},false) as reading`,
    );
    expect(access[0]).toMatchObject({ nullable: false, reading: true });
    expect((await call(peer, "GET", url)).statusCode).toBe(200);
    expect((await call(student, "PATCH", url, { revision: 2, content: { text: "No" } })).statusCode).toBe(403);
    expect((await call(student, "POST", url + "/versions", { revision: 2 })).statusCode).toBe(403);
    expect((await call(student, "PUT", url + "/sharing", { revision: 2, visibility: "private" })).statusCode).toBe(200);
    expect((await call(peer, "GET", url)).statusCode).toBe(404);
    await call(trainer, "PATCH", base(), { status: "active" });
    const link = await create(student, "link");
    expect(
      (
        await call(student, "PATCH", base() + "/artifacts/" + link.artifact.id, {
          revision: 1,
          content: { url: "javascript:alert(1)" },
        })
      ).statusCode,
    ).toBe(400);
  });
});
