import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { scopeOfRequest } from "../src/modules/mcp/scopes.js";
import { SYNC_QUOTA_BYTES, sweepSync, syncPrefix } from "../src/companion/sync-relay.js";
import { eraseAccountContent } from "../src/compliance/erasure-files.js";
import {
  authHeaders,
  bearer,
  createTestApp,
  pairLearningApp,
  platformAccountSession,
  type TestContext,
} from "./helpers.js";

/** The learning app's sync relay between a person's devices (ADR 0389). */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

type Device = Awaited<ReturnType<typeof pairLearningApp>>;
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

async function call(device: Device, method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: Buffer | object) {
  const binary = Buffer.isBuffer(body);
  return ctx.app.inject({
    method,
    url,
    headers: {
      ...(await authHeaders(device.access_token, method, url)),
      ...(binary ? { "content-type": "application/octet-stream" } : {}),
    },
    ...(body !== undefined ? { payload: body as Buffer } : {}),
  });
}

async function twoDevices(): Promise<{ person: AuthResponse; phone: Device; laptop: Device }> {
  const person = await platformAccountSession(ctx);
  return {
    person,
    phone: await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, person),
    laptop: await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, person),
  };
}

describe("the sync relay", () => {
  it("is the paired device's only, never a web session's", async () => {
    for (const [method, url, scope] of [
      ["GET", "/v1/app/sync", "learn:read"],
      ["POST", "/v1/app/sync", "learn:write"],
      ["PUT", "/v1/app/sync/ops/:seq", "learn:write"],
      ["GET", "/v1/app/sync/ops/:author/:seq", "learn:read"],
      ["PUT", "/v1/app/sync/snapshot", "learn:write"],
      ["POST", "/v1/app/sync/envelopes", "learn:write"],
      ["DELETE", "/v1/app/sync/envelopes/:id", "learn:write"],
    ] as const) {
      expect(scopeOfRequest(method, url, "app"), `${method} ${url}`).toBe(scope);
    }
    const person = await platformAccountSession(ctx);
    // A web session (and any token that names no paired device) is refused by the relay itself.
    const web = await ctx.app.inject({ method: "POST", url: "/v1/app/sync", headers: bearer(person.token) });
    expect(web.json().error).toBe("device_only");
  });

  it("keeps each device's operations in order, takes a retry once, and serves them to the other device", async () => {
    const { phone, laptop } = await twoDevices();
    const made = await call(phone, "POST", "/v1/app/sync");
    expect(made.statusCode, made.body).toBe(201);
    expect((await call(laptop, "POST", "/v1/app/sync")).statusCode).toBe(200); // the same vault
    const one = randomBytes(300);
    const two = randomBytes(500);

    expect((await call(phone, "PUT", "/v1/app/sync/ops/2", randomBytes(10))).json().error).toBe("seq_gap");
    expect((await call(phone, "PUT", "/v1/app/sync/ops/1", one)).statusCode).toBe(201);
    // A retry of the same operation is fine; other content under the same number is not.
    expect((await call(phone, "PUT", "/v1/app/sync/ops/1", one)).json()).toEqual({ seq: 1, stored: false });
    expect((await call(phone, "PUT", "/v1/app/sync/ops/1", randomBytes(300))).json().error).toBe("seq_taken");
    expect((await call(phone, "PUT", "/v1/app/sync/ops/2", two)).statusCode).toBe(201);
    // The laptop's own numbering starts at one.
    expect((await call(laptop, "PUT", "/v1/app/sync/ops/1", randomBytes(40))).statusCode).toBe(201);

    const list = (await call(laptop, "GET", "/v1/app/sync/ops?after=0")).json();
    expect(list.ops.map((o: { author: string; seq: number }) => [o.author, o.seq])).toEqual([
      [phone.device_id, 1],
      [phone.device_id, 2],
      [laptop.device_id, 1],
    ]);
    expect(list.ops[0].sha256).toBe(sha(one));
    const got = await call(laptop, "GET", `/v1/app/sync/ops/${phone.device_id}/2`);
    expect(got.statusCode).toBe(200);
    expect(got.rawPayload.equals(two)).toBe(true);
    expect(got.headers["x-content-sha256"]).toBe(sha(two));
    // After the cursor: only what is new.
    const after = (await call(laptop, "GET", `/v1/app/sync/ops?after=${list.ops[1].n}`)).json();
    expect(after.ops).toHaveLength(1);

    const vault = (await call(laptop, "GET", "/v1/app/sync")).json().vault;
    expect(vault.heads).toEqual({ [phone.device_id]: 2, [laptop.device_id]: 1 });
    expect(vault.bytes).toBe(840);
    expect(vault.devices.map((d: { id: string; self: boolean }) => [d.id, d.self])).toEqual([
      [phone.device_id, false],
      [laptop.device_id, true],
    ]);
  });

  it("replaces the snapshot only from the generation it read, and drops the operations it covers", async () => {
    const { phone, laptop } = await twoDevices();
    await call(phone, "POST", "/v1/app/sync");
    for (const seq of [1, 2, 3]) await call(phone, "PUT", `/v1/app/sync/ops/${seq}`, randomBytes(100));
    const snapshot = randomBytes(2000);
    const put = await call(laptop, "PUT", `/v1/app/sync/snapshot?previous=0&covers=${phone.device_id}:2`, snapshot);
    expect(put.statusCode, put.body).toBe(201);
    expect(put.json()).toMatchObject({ generation: 1, dropped: 2 });
    // Someone who read an older generation can't overwrite it.
    expect((await call(phone, "PUT", "/v1/app/sync/snapshot?previous=0", randomBytes(10))).json().error).toBe(
      "snapshot_changed",
    );

    const got = await call(phone, "GET", "/v1/app/sync/snapshot");
    expect(got.rawPayload.equals(snapshot)).toBe(true);
    expect(got.headers["x-sync-generation"]).toBe("1");
    expect((await call(phone, "GET", `/v1/app/sync/ops/${phone.device_id}/1`)).statusCode).toBe(410);
    expect((await call(phone, "GET", `/v1/app/sync/ops/${phone.device_id}/3`)).statusCode).toBe(200);
    // The numbering goes on after the snapshot.
    expect((await call(phone, "PUT", "/v1/app/sync/ops/4", randomBytes(10))).statusCode).toBe(201);
    expect((await call(phone, "GET", "/v1/app/sync")).json().vault.bytes).toBe(100 + 10 + 2000);
  });

  it("refuses an operation larger than a megabyte", async () => {
    const { phone } = await twoDevices();
    await call(phone, "POST", "/v1/app/sync");
    const big = await call(phone, "PUT", "/v1/app/sync/ops/1", randomBytes(1024 * 1024 + 10));
    expect([413]).toContain(big.statusCode);
    expect((await call(phone, "GET", "/v1/app/sync")).json().vault.heads).toEqual({});
  });

  it("keeps the winner's blob when two devices write the same snapshot or operation at once", async () => {
    const { phone, laptop } = await twoDevices();
    await call(phone, "POST", "/v1/app/sync");
    for (const seq of [1, 2]) await call(phone, "PUT", `/v1/app/sync/ops/${seq}`, randomBytes(100));
    const a = randomBytes(3000);
    const b = randomBytes(3000);
    const both = await Promise.all([
      call(phone, "PUT", `/v1/app/sync/snapshot?previous=0&covers=${phone.device_id}:2`, a),
      call(laptop, "PUT", `/v1/app/sync/snapshot?previous=0&covers=${phone.device_id}:2`, b),
    ]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const got = await call(laptop, "GET", "/v1/app/sync/snapshot");
    expect(got.statusCode, got.body).toBe(200);
    expect(sha(got.rawPayload)).toBe(got.headers["x-content-sha256"]);
    expect(got.rawPayload.equals(both[0]!.statusCode === 201 ? a : b)).toBe(true);

    // The same operation number with other content from two requests at once: the row's hash is the blob's.
    const ops = await Promise.all([
      call(laptop, "PUT", "/v1/app/sync/ops/1", randomBytes(500)),
      call(laptop, "PUT", "/v1/app/sync/ops/1", randomBytes(500)),
    ]);
    expect(ops.some((r) => r.statusCode === 201)).toBe(true);
    const op = await call(phone, "GET", `/v1/app/sync/ops/${laptop.device_id}/1`);
    expect(op.statusCode).toBe(200);
    expect(sha(op.rawPayload)).toBe(op.headers["x-content-sha256"]);
  });

  it("holds the sizes the route says, also on a retry, and the vault's quota for operations and snapshots", async () => {
    const { phone } = await twoDevices();
    await call(phone, "POST", "/v1/app/sync");
    expect((await call(phone, "PUT", "/v1/app/sync/ops/1", randomBytes(100))).statusCode).toBe(201);
    // A "retry" of operation 1 that is larger than any operation: refused by its length, not read to the end.
    const retry = await call(phone, "PUT", "/v1/app/sync/ops/1", randomBytes(1024 * 1024 + 10));
    expect(retry.statusCode, retry.body).toBe(413);
    expect(retry.json().error).toBe("op_too_large");
    // Just below the quota: an operation that would pass it is refused, and so is a snapshot.
    await ctx.services
      .sql`update app_sync_vaults set bytes = ${SYNC_QUOTA_BYTES - 10} where account_id = (select account_id from app_devices where id = ${phone.device_id})`;
    const op = await call(phone, "PUT", "/v1/app/sync/ops/2", randomBytes(100));
    expect(op.statusCode, op.body).toBe(507);
    const snap = await call(phone, "PUT", "/v1/app/sync/snapshot?previous=0", randomBytes(100));
    expect(snap.statusCode, snap.body).toBe(507);
    const vault = (await call(phone, "GET", "/v1/app/sync")).json().vault;
    expect(vault).toMatchObject({ bytes: SYNC_QUOTA_BYTES - 10, snapshot: null, heads: { [phone.device_id]: 1 } });
  });

  it("hands an envelope from one of the person's devices to another, to nobody else", async () => {
    const { phone, laptop } = await twoDevices();
    const stranger = (await twoDevices()).phone;
    await call(phone, "POST", "/v1/app/sync");
    await call(stranger, "POST", "/v1/app/sync");
    const wrapped = randomBytes(200);
    const sent = await call(phone, "POST", "/v1/app/sync/envelopes", {
      toDevice: laptop.device_id,
      body: wrapped.toString("base64url"),
    });
    expect(sent.statusCode, sent.body).toBe(201);
    expect(
      (await call(phone, "POST", "/v1/app/sync/envelopes", { toDevice: stranger.device_id, body: "AAAA" })).statusCode,
    ).toBe(404);
    expect(
      (await call(phone, "POST", "/v1/app/sync/envelopes", { toDevice: phone.device_id, body: "AAAA" })).json().error,
    ).toBe("to_self");

    const box = (await call(laptop, "GET", "/v1/app/sync/envelopes")).json().envelopes;
    expect(box).toHaveLength(1);
    expect(Buffer.from(box[0].body, "base64url").equals(wrapped)).toBe(true);
    expect(box[0].fromDevice).toBe(phone.device_id);
    expect((await call(phone, "GET", "/v1/app/sync/envelopes")).json().envelopes).toHaveLength(0);
    expect((await call(stranger, "DELETE", `/v1/app/sync/envelopes/${box[0].id}`)).statusCode).toBe(404);
    expect((await call(laptop, "DELETE", `/v1/app/sync/envelopes/${box[0].id}`)).statusCode).toBe(200);
  });

  it("keeps people apart, is deleted on request, and goes after a year unused", async () => {
    const { phone } = await twoDevices();
    const other = (await twoDevices()).phone;
    await call(phone, "POST", "/v1/app/sync");
    await call(phone, "PUT", "/v1/app/sync/ops/1", randomBytes(50));
    // Another person sees their own vault, never this one.
    expect((await call(other, "GET", "/v1/app/sync")).json().vault).toBeNull();
    expect((await call(other, "GET", `/v1/app/sync/ops/${phone.device_id}/1`)).statusCode).toBe(404);

    expect((await call(phone, "DELETE", "/v1/app/sync")).json()).toEqual({ deleted: true });
    expect((await call(phone, "GET", "/v1/app/sync")).json().vault).toBeNull();

    await call(other, "POST", "/v1/app/sync");
    await ctx.services
      .sql`update app_sync_vaults set last_used_at = now() - interval '400 days' where account_id = (select account_id from app_devices where id = ${other.device_id})`;
    const swept = await sweepSync(ctx.services.sql, ctx.services.store);
    expect(swept.vaults).toBeGreaterThanOrEqual(1);
    expect((await call(other, "GET", "/v1/app/sync")).json().vault).toBeNull();
  });

  it("names the vault in the person's export without its content", async () => {
    const { person, phone } = await twoDevices();
    await call(phone, "POST", "/v1/app/sync");
    await call(phone, "PUT", "/v1/app/sync/ops/1", randomBytes(70));
    const data = (await ctx.app.inject({ method: "GET", url: "/v1/me/export", headers: bearer(person.token) })).json();
    expect(data.learningAppSync).toMatchObject({ bytes: "70", operations: "1" });
    // The devices on the person's account, with their push address (ADR 0363, 0386 §5).
    await ctx.services
      .sql`insert into app_device_push (device_id, endpoint, p256dh, auth) values (${phone.device_id}, 'https://push.example.org/abc', ${"B".repeat(87)}, ${"a".repeat(22)}) on conflict do nothing`;
    const again = (await ctx.app.inject({ method: "GET", url: "/v1/me/export", headers: bearer(person.token) })).json();
    expect(again.accountDevices).toHaveLength(2);
    expect(again.accountDevices).toContainEqual(
      expect.objectContaining({ platform: expect.any(String), pushEndpoint: "https://push.example.org/abc" }),
    );
  });

  it("leaves no stored operation behind when the account is erased", async () => {
    const { phone } = await twoDevices();
    const vaultId = (await call(phone, "POST", "/v1/app/sync")).json().vault.id as string;
    const [row] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from app_devices where id = ${phone.device_id}`;
    const accountId = row!.accountId;
    const keys = await ctx.services.sql.begin((tx) => eraseAccountContent(tx, accountId));
    expect(keys).toContain(syncPrefix(vaultId));
  });
});
