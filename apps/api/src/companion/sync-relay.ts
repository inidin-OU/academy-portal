/**
 * The sync relay (ADR 0389): a dumb store for what the learning app's devices of one person encrypt end
 * to end. The portal never has the key. It keeps an append-only log of operations per device, one
 * snapshot, and envelopes from one of the person's devices to another; it checks who may write, the
 * order and the sizes, nothing else.
 */

import { createHash, randomUUID } from "node:crypto";
import { Transform, type Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { Sql } from "../db/client.js";
import { accountIdOf } from "../auth/accounts.js";
import { limit } from "../auth/ratelimit.js";
import { HttpError, notFound, parseBody } from "../errors.js";
import { TooLargeError, type ObjectStore } from "../storage/store.js";
import { pipeOn } from "../storage/streams.js";

/** What one person's vault may hold, operations and snapshot together. */
export const SYNC_QUOTA_BYTES = 512 * 1024 * 1024;
/** The largest one operation may be. */
export const OP_MAX_BYTES = 1024 * 1024;
/** The largest a snapshot may be. */
export const SNAPSHOT_MAX_BYTES = 64 * 1024 * 1024;
/** The largest an envelope may be. */
export const ENVELOPE_MAX_BYTES = 64 * 1024;
/** Waiting envelopes per receiving device. */
const ENVELOPES_PER_DEVICE = 20;
/** A vault none of the person's devices read or wrote for this long is deleted (ADR 0389). */
export const SYNC_IDLE_DAYS = 365;

/** The object-store prefix of a vault (also for erasure). */
export const syncPrefix = (vaultId: string) => `app-sync/${vaultId}`;
// The fixed keys of rows written before migration 0461; since then each attempt writes to a key of its
// own (`<seq>.<attempt>`, `<generation>.<attempt>`) and the row names it.
const opKey = (vaultId: string, author: string, seq: number | string) => `${syncPrefix(vaultId)}/ops/${author}/${seq}`;
const snapshotKey = (vaultId: string, generation: number) => `${syncPrefix(vaultId)}/snapshot/${generation}`;
const attempt = (key: string) => `${key}.${randomUUID()}`;

const Uuid = z.uuid();
const Seq = z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const OpParams = z.object({ seq: Seq });
const OpRef = z.object({ author: Uuid, seq: Seq });
const OpsQuery = z.object({
  after: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});
/** `covers`: per author device, the last operation in the snapshot ("<device>:<seq>,…"); `previous`: the generation it replaces. */
const SnapshotQuery = z.object({
  previous: z.coerce.number().int().min(0),
  covers: z.string().max(20_000).default(""),
});
const Envelope = z
  .object({
    toDevice: Uuid,
    body: z
      .string()
      .min(1)
      .max(Math.ceil((ENVELOPE_MAX_BYTES * 4) / 3) + 4)
      .regex(/^[A-Za-z0-9_-]+$/),
  })
  .strict();

interface VaultRow {
  id: string;
  bytes: string;
  snapshotGeneration: number;
  snapshotBytes: number | null;
  snapshotSha256: string | null;
  snapshotCovers: Record<string, number>;
  snapshotKey: string | null;
  createdAt: Date;
  lastWriteAt: Date;
}

function parseCovers(raw: string): Record<string, number> {
  const covers: Record<string, number> = {};
  for (const part of raw.split(",").filter(Boolean)) {
    const m = /^([0-9a-f-]{36}):([1-9][0-9]{0,15})$/.exec(part);
    if (!m || !Uuid.safeParse(m[1]).success)
      throw new HttpError(400, "invalid_covers", "covers is <device id>:<seq>, comma-separated");
    covers[m[1]!] = Number(m[2]);
  }
  return covers;
}

/** Counts and hashes a body while the store writes it; past `max` bytes the stream fails with TooLargeError. */
function measured(body: Readable, max = Number.MAX_SAFE_INTEGER) {
  const hash = createHash("sha256");
  let bytes = 0;
  const stream = pipeOn(
    body,
    new Transform({
      transform(chunk: Buffer, _enc, cb) {
        bytes += chunk.length;
        if (bytes > max) {
          body.unpipe();
          body.resume();
          return cb(new TooLargeError(max));
        }
        hash.update(chunk);
        cb(null, chunk);
      },
    }),
  );
  let digest: string | undefined;
  return { stream, done: () => ({ bytes, sha256: (digest ??= hash.digest("hex")) }) };
}

const isStream = (body: unknown): body is Readable => !!body && typeof (body as Readable).pipe === "function";

/**
 * The raw-body parser bypasses Fastify's bodyLimit: a body that says it is larger than
 * the route takes is refused before a byte is read; one without a length is counted while it streams.
 */
function declaredLength(req: FastifyRequest, max: number, code: string, what: string): number | null {
  const raw = req.headers["content-length"];
  if (raw === undefined) return null;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new HttpError(400, "invalid_length", "content-length is not a number of bytes");
  if (n > max) throw new HttpError(413, code, `${what} is at most ${max} bytes`);
  return n;
}

const full = () => new HttpError(507, "sync_full", "the vault is full; write a snapshot to make room");
class SeqTaken extends Error {}
class QuotaExceeded extends Error {}

/** What the sync routes share: the database, Redis and the store, and the helpers built on them once. */
interface SyncDeps {
  sql: Sql;
  redis: Redis;
  store: ObjectStore;
}

/** The sync routes' shared helpers, built once per registration. */
function syncContext({ sql, redis, store }: SyncDeps) {
  /** Only a paired device of the learning app, for its own person. */
  async function me(req: FastifyRequest): Promise<{ accountId: string; deviceId: string }> {
    const deviceId = req.user.dev;
    if (!deviceId)
      throw new HttpError(400, "device_only", "only a paired device of the learning app uses the sync relay");
    const accountId = await accountIdOf(sql, req.user);
    if (!accountId) throw new HttpError(403, "no_account", "this sign-in has no account");
    return { accountId, deviceId };
  }

  async function vaultOf(accountId: string): Promise<VaultRow> {
    const [v] = await sql<VaultRow[]>`
    update app_sync_vaults set last_used_at = now() where account_id = ${accountId}
    returning id, bytes, snapshot_generation, snapshot_bytes, snapshot_sha256, snapshot_covers, snapshot_key, created_at, last_write_at
  `;
    if (!v) throw notFound("vault");
    return v;
  }

  /** The person's connected devices: on their account and in their memberships. */
  const devicesOf = (accountId: string) => sql<{ id: string; name: string; platform: string }[]>`
  select id, name, platform from app_devices
  where revoked_at is null and (account_id = ${accountId} or user_id in (select id from users where account_id = ${accountId}))
  order by created_at
`;

  const view = async (v: VaultRow, deviceId: string, accountId: string) => {
    const heads = await sql<
      { author: string; head: string }[]
    >`select author, max(seq) as head from app_sync_ops where vault_id = ${v.id} group by author`;
    return {
      vault: {
        id: v.id,
        bytes: Number(v.bytes),
        quotaBytes: SYNC_QUOTA_BYTES,
        heads: Object.fromEntries(heads.map((h) => [h.author, Number(h.head)])),
        snapshot: v.snapshotGeneration
          ? {
              generation: v.snapshotGeneration,
              bytes: v.snapshotBytes,
              sha256: v.snapshotSha256,
              covers: v.snapshotCovers,
            }
          : null,
        createdAt: v.createdAt,
        lastWriteAt: v.lastWriteAt,
        devices: (await devicesOf(accountId)).map((d) => ({ ...d, self: d.id === deviceId })),
      },
    };
  };

  const writing = (vaultId: string) => limit(redis, `app-sync-write:${vaultId}`, 600, 60);

  return { sql, store, me, vaultOf, devicesOf, view, writing };
}

/** The sync routes' shared context. */
type SyncContext = ReturnType<typeof syncContext>;
/** The routes' sign-in check: a paired device's account. */
type Authed = { preHandler: FastifyInstance["authenticateAccount"][] };

/** The vault: read, made, deleted. */
function vaultRoutes(scope: FastifyInstance, ctx: SyncContext, authed: Authed): void {
  const { sql, store, me, vaultOf, view } = ctx;
  scope.get("/v1/app/sync", authed, async (req) => {
    const { accountId, deviceId } = await me(req);
    const [v] = await sql`select id from app_sync_vaults where account_id = ${accountId}`;
    return v ? view(await vaultOf(accountId), deviceId, accountId) : { vault: null };
  });

  scope.post("/v1/app/sync", authed, async (req, reply) => {
    const { accountId, deviceId } = await me(req);
    const [made] =
      await sql`insert into app_sync_vaults (account_id) values (${accountId}) on conflict (account_id) do nothing returning id`;
    return reply.status(made ? 201 : 200).send(await view(await vaultOf(accountId), deviceId, accountId));
  });

  scope.delete("/v1/app/sync", authed, async (req) => {
    const { accountId } = await me(req);
    const [gone] = await sql<
      { id: string }[]
    >`delete from app_sync_vaults where account_id = ${accountId} returning id`;
    if (gone) await store.deletePrefix(syncPrefix(gone.id));
    return { deleted: !!gone };
  });
}

/** Storing one operation of this device. */
function opWriteRoute(scope: FastifyInstance, ctx: SyncContext, authed: Authed): void {
  const { sql, store, me, vaultOf, writing } = ctx;
  // One operation of this device, in order: seq is one above its last, or the same again (a retry).
  scope.put("/v1/app/sync/ops/:seq", { ...authed, bodyLimit: OP_MAX_BYTES + 1 }, async (req, reply) => {
    const { accountId, deviceId } = await me(req);
    const { seq } = OpParams.parse(req.params);
    if (!isStream(req.body))
      throw new HttpError(415, "octet_stream_only", "send the encrypted operation as application/octet-stream");
    const declared = declaredLength(req, OP_MAX_BYTES, "op_too_large", "an operation");
    const v = await vaultOf(accountId);
    await writing(v.id);
    const [last] = await sql<
      { head: string | null }[]
    >`select max(seq) as head from app_sync_ops where vault_id = ${v.id} and author = ${deviceId}`;
    const head = Number(last?.head ?? 0);
    if (seq <= head) {
      const [same] = await sql<
        { sha256: string }[]
      >`select sha256 from app_sync_ops where vault_id = ${v.id} and author = ${deviceId} and seq = ${seq}`;
      const m = measured(req.body, OP_MAX_BYTES);
      try {
        for await (const _chunk of m.stream) {
          /* read to the end for the hash */
        }
      } catch (err) {
        if (err instanceof TooLargeError)
          throw new HttpError(413, "op_too_large", `an operation is at most ${OP_MAX_BYTES} bytes`);
        throw err;
      }
      if (same && same.sha256 === m.done().sha256) return reply.status(200).send({ seq, stored: false });
      throw new HttpError(
        409,
        "seq_taken",
        `operation ${seq} of this device is stored already with other content; the next is ${head + 1}`,
      );
    }
    if (seq !== head + 1) throw new HttpError(409, "seq_gap", `the next operation of this device is ${head + 1}`);
    if (Number(v.bytes) + (declared ?? 1) > SYNC_QUOTA_BYTES) throw full();
    const key = attempt(opKey(v.id, deviceId, seq));
    const m = measured(req.body);
    try {
      await store.put(key, m.stream, { maxBytes: OP_MAX_BYTES });
    } catch (err) {
      if (err instanceof TooLargeError)
        throw new HttpError(413, "op_too_large", `an operation is at most ${OP_MAX_BYTES} bytes`);
      throw err;
    }
    const { bytes, sha256 } = m.done();
    if (!bytes) {
      await store.deletePrefix(key);
      throw new HttpError(400, "empty_op", "an operation is never empty");
    }
    // The row and the vault's size together: within the quota, or neither (and the blob goes again).
    const stored = await sql
      .begin(async (tx) => {
        const [room] =
          await tx`update app_sync_vaults set bytes = bytes + ${bytes}, last_write_at = now() where id = ${v.id} and bytes + ${bytes} <= ${SYNC_QUOTA_BYTES} returning id`;
        if (!room) return "full" as const;
        const [row] = await tx<{ n: string }[]>`
        insert into app_sync_ops (vault_id, author, seq, bytes, sha256, object_key) values (${v.id}, ${deviceId}, ${seq}, ${bytes}, ${sha256}, ${key})
        on conflict (vault_id, author, seq) do nothing returning n
      `;
        if (!row) throw new SeqTaken();
        return row;
      })
      .catch((err: unknown) => {
        if (err instanceof SeqTaken) return "taken" as const;
        throw err;
      });
    if (stored === "full" || stored === "taken") {
      // Only this request's own blob: another request's stays where its row says.
      await store.deletePrefix(key);
      if (stored === "full") throw full();
      throw new HttpError(409, "seq_taken", "another request stored this operation at the same time");
    }
    return reply.status(201).send({ seq, stored: true, n: Number(stored.n) });
  });
}

/** Listing the operations and reading one. */
function opReadRoutes(scope: FastifyInstance, ctx: SyncContext, authed: Authed): void {
  const { sql, store, me, vaultOf } = ctx;
  // The operations after a cursor, in the order they arrived; those in the snapshot are marked.
  scope.get("/v1/app/sync/ops", authed, async (req) => {
    const { accountId } = await me(req);
    const q = OpsQuery.parse(req.query ?? {});
    const v = await vaultOf(accountId);
    const rows = await sql<
      { n: string; author: string; seq: string; bytes: number; sha256: string; pruned: boolean }[]
    >`
      select n, author, seq, bytes, sha256, pruned from app_sync_ops where vault_id = ${v.id} and n > ${q.after} order by n limit ${q.limit + 1}
    `;
    const page = rows.slice(0, q.limit);
    return {
      ops: page.map((r) => ({
        n: Number(r.n),
        author: r.author,
        seq: Number(r.seq),
        bytes: r.bytes,
        sha256: r.sha256,
        inSnapshot: r.pruned,
      })),
      nextCursor: page.length ? Number(page[page.length - 1]!.n) : q.after,
      hasMore: rows.length > q.limit,
    };
  });

  scope.get("/v1/app/sync/ops/:author/:seq", authed, async (req, reply) => {
    const { accountId } = await me(req);
    const { author, seq } = OpRef.parse(req.params);
    const v = await vaultOf(accountId);
    const [op] = await sql<
      { pruned: boolean; sha256: string; objectKey: string | null }[]
    >`select pruned, sha256, object_key from app_sync_ops where vault_id = ${v.id} and author = ${author} and seq = ${seq}`;
    if (!op) throw notFound("operation");
    if (op.pruned) throw new HttpError(410, "in_snapshot", "this operation is in the snapshot");
    const body = await store.get(op.objectKey ?? opKey(v.id, author, seq));
    if (!body) throw notFound("operation");
    return reply
      .header("content-type", "application/octet-stream")
      .header("cache-control", "private, no-store")
      .header("x-content-sha256", op.sha256)
      .send(body);
  });
}

/** Writing and reading the snapshot. */
function snapshotRoutes(scope: FastifyInstance, ctx: SyncContext, authed: Authed): void {
  const { sql, store, me, vaultOf, writing } = ctx;
  // The snapshot replaces the one before (generation `previous`); the operations it covers are dropped.
  scope.put("/v1/app/sync/snapshot", { ...authed, bodyLimit: SNAPSHOT_MAX_BYTES + 1 }, async (req, reply) => {
    const { accountId } = await me(req);
    const q = SnapshotQuery.parse(req.query ?? {});
    const covers = parseCovers(q.covers);
    if (!isStream(req.body))
      throw new HttpError(415, "octet_stream_only", "send the encrypted snapshot as application/octet-stream");
    declaredLength(req, SNAPSHOT_MAX_BYTES, "snapshot_too_large", "a snapshot");
    const v = await vaultOf(accountId);
    await writing(v.id);
    if (q.previous !== v.snapshotGeneration)
      throw new HttpError(409, "snapshot_changed", `the snapshot is at generation ${v.snapshotGeneration}`);
    const generation = v.snapshotGeneration + 1;
    const key = attempt(snapshotKey(v.id, generation));
    const m = measured(req.body);
    try {
      await store.put(key, m.stream, { maxBytes: SNAPSHOT_MAX_BYTES });
    } catch (err) {
      if (err instanceof TooLargeError)
        throw new HttpError(413, "snapshot_too_large", `a snapshot is at most ${SNAPSHOT_MAX_BYTES} bytes`);
      throw err;
    }
    const { bytes, sha256 } = m.done();
    const dropped = await sql
      .begin(async (tx) => {
        const [moved] = await tx`
        update app_sync_vaults set snapshot_generation = ${generation}, snapshot_bytes = ${bytes}, snapshot_sha256 = ${sha256},
          snapshot_covers = ${tx.json(covers)}, snapshot_key = ${key}, last_write_at = now()
        where id = ${v.id} and snapshot_generation = ${v.snapshotGeneration} returning id
      `;
        if (!moved) return "changed" as const;
        const pruned: { author: string; seq: string; bytes: number; objectKey: string | null }[] = [];
        for (const [author, upTo] of Object.entries(covers)) {
          pruned.push(
            ...(await tx<{ author: string; seq: string; bytes: number; objectKey: string | null }[]>`
          update app_sync_ops set pruned = true where vault_id = ${v.id} and author = ${author} and seq <= ${upTo} and not pruned
          returning author, seq, bytes, object_key
        `),
          );
        }
        const freed = pruned.reduce((n, p) => n + p.bytes, 0);
        // The snapshot counts against the quota like the operations it replaces.
        const [room] =
          await tx`update app_sync_vaults set bytes = greatest(0, bytes - ${freed} + ${bytes} - ${v.snapshotBytes ?? 0}) where id = ${v.id}
        and greatest(0, bytes - ${freed} + ${bytes} - ${v.snapshotBytes ?? 0}) <= ${SYNC_QUOTA_BYTES} returning id`;
        if (!room) throw new QuotaExceeded();
        return pruned;
      })
      .catch((err: unknown) => {
        if (err instanceof QuotaExceeded) return "full" as const;
        throw err;
      });
    if (dropped === "changed" || dropped === "full") {
      // Only this request's own blob: the snapshot another device wrote stays.
      await store.deletePrefix(key);
      if (dropped === "full") throw full();
      throw new HttpError(409, "snapshot_changed", "another device wrote a snapshot at the same time");
    }
    for (const p of dropped) await store.deletePrefix(p.objectKey ?? opKey(v.id, p.author, p.seq));
    if (v.snapshotGeneration) await store.deletePrefix(v.snapshotKey ?? snapshotKey(v.id, v.snapshotGeneration));
    return reply.status(201).send({ generation, bytes, sha256, dropped: dropped.length });
  });

  scope.get("/v1/app/sync/snapshot", authed, async (req, reply) => {
    const { accountId } = await me(req);
    const v = await vaultOf(accountId);
    if (!v.snapshotGeneration) throw notFound("snapshot");
    const body = await store.get(v.snapshotKey ?? snapshotKey(v.id, v.snapshotGeneration));
    if (!body) throw notFound("snapshot");
    return reply
      .header("content-type", "application/octet-stream")
      .header("cache-control", "private, no-store")
      .header("x-sync-generation", String(v.snapshotGeneration))
      .header("x-content-sha256", v.snapshotSha256 ?? "")
      .send(body);
  });
}

/** Envelopes between the person's devices: sent, collected, deleted. */
function envelopeRoutes(scope: FastifyInstance, ctx: SyncContext, authed: Authed): void {
  const { sql, me, vaultOf, devicesOf, writing } = ctx;
  // An envelope to another of the person's devices: the vault's key, wrapped for the new device.
  scope.post("/v1/app/sync/envelopes", authed, async (req, reply) => {
    const { accountId, deviceId } = await me(req);
    const body = parseBody(Envelope, req.body);
    const bytes = Buffer.from(body.body, "base64url");
    if (!bytes.length || bytes.length > ENVELOPE_MAX_BYTES)
      throw new HttpError(413, "envelope_too_large", `an envelope is at most ${ENVELOPE_MAX_BYTES} bytes`);
    if (body.toDevice === deviceId) throw new HttpError(400, "to_self", "an envelope goes to another device");
    const v = await vaultOf(accountId);
    await writing(v.id);
    if (!(await devicesOf(accountId)).some((d) => d.id === body.toDevice)) throw notFound("device");
    const [waiting] = await sql<
      { n: string }[]
    >`select count(*) as n from app_sync_envelopes where to_device = ${body.toDevice} and expires_at > now()`;
    if (Number(waiting?.n ?? 0) >= ENVELOPES_PER_DEVICE)
      throw new HttpError(
        429,
        "envelopes_waiting",
        "that device has envelopes waiting; it collects them when it opens",
      );
    const [row] = await sql<{ id: string; expiresAt: Date }[]>`
      insert into app_sync_envelopes (vault_id, to_device, from_device, body) values (${v.id}, ${body.toDevice}, ${deviceId}, ${bytes})
      returning id, expires_at
    `;
    return reply.status(201).send({ id: row!.id, expiresAt: row!.expiresAt });
  });

  scope.get("/v1/app/sync/envelopes", authed, async (req) => {
    const { accountId, deviceId } = await me(req);
    const v = await vaultOf(accountId);
    const rows = await sql<{ id: string; fromDevice: string; body: Buffer; createdAt: Date; expiresAt: Date }[]>`
      select id, from_device, body, created_at, expires_at from app_sync_envelopes
      where vault_id = ${v.id} and to_device = ${deviceId} and expires_at > now() order by created_at
    `;
    return {
      envelopes: rows.map((r) => ({
        id: r.id,
        fromDevice: r.fromDevice,
        body: r.body.toString("base64url"),
        createdAt: r.createdAt,
        expiresAt: r.expiresAt,
      })),
    };
  });

  scope.delete("/v1/app/sync/envelopes/:id", authed, async (req) => {
    const { deviceId } = await me(req);
    const id = Uuid.parse((req.params as { id: string }).id);
    const [gone] = await sql`delete from app_sync_envelopes where id = ${id} and to_device = ${deviceId} returning id`;
    if (!gone) throw notFound("envelope");
    return { deleted: true };
  });
}

/** The learning app's sync relay routes, registered in their own scope for the raw-body parser. */
export async function appSyncRoutes(
  app: FastifyInstance,
  { sql, redis, store }: { sql: Sql; redis: Redis; store: ObjectStore },
) {
  const ctx = syncContext({ sql, redis, store });

  await app.register(async (scope) => {
    // The bodies are the devices' ciphertext: passed through to the store as they come, never parsed.
    scope.addContentTypeParser(
      "application/octet-stream",
      (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
    );
    const authed = { preHandler: [scope.authenticateAccount] };

    vaultRoutes(scope, ctx, authed);
    opWriteRoute(scope, ctx, authed);
    opReadRoutes(scope, ctx, authed);
    snapshotRoutes(scope, ctx, authed);
    envelopeRoutes(scope, ctx, authed);
  });
}

/** Daily: envelopes past their week, and vaults none of the person's devices used for a year (ADR 0389). */
export async function sweepSync(sql: Sql, store: ObjectStore): Promise<{ envelopes: number; vaults: number }> {
  const envelopes = await sql`delete from app_sync_envelopes where expires_at <= now() returning id`;
  const idle = await sql<
    { id: string }[]
  >`delete from app_sync_vaults where last_used_at < now() - make_interval(days => ${SYNC_IDLE_DAYS}) returning id`;
  for (const v of idle) await store.deletePrefix(syncPrefix(v.id));
  return { envelopes: envelopes.length, vaults: idle.length };
}
