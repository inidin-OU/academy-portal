/** Pairing the learning app with a code from the web app, and the person's paired devices. */
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { refuseLmsGuest } from "../../auth/lms-guests.js";
import { isIP } from "node:net";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  ClaimPairingRequest,
  ConfirmPairingRequest,
  LEARNING_APP_CLIENT_ID,
  LEARNING_APP_PAIR_PATH,
  type DevicePairingStart,
  type DevicePairingState,
  type DevicePlatform,
  type PairedDevice,
} from "@academy/contracts";
import { verifyProof } from "../../auth/dpop.js";
import { platformAudit } from "../../auth/platform.js";
import { limit } from "../../auth/ratelimit.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import { ownApiUrls } from "../../config-host-move.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import type { Locale } from "@academy/contracts";

/**
 * Pairing the learning app from the portal (ADR 0363). The person, signed in to the web app, asks for a
 * pairing: a 128-bit code (in a QR code's link) and an 8-character short code for the same pairing, both
 * valid 120 s and once. The app claims the code with its own key (DPoP) and gets a two-digit number; the
 * person types that number on the page, and only then does the app's token request (the device-pairing
 * grant at /v1/oauth/token) give it tokens bound to its key.
 *
 * The code is made where the person is already signed in, never on the new device: the device-code
 * phishing of RFC 8628 (a code an attacker made, approved by the victim) has nothing to work with.
 *
 * State lives in Redis only; a device row exists once tokens were issued.
 */

/** How long a pairing code works, in seconds. */
export const PAIRING_SECONDS = 120;
/** How long a claimed pairing waits for the person's number, in seconds. */
export const CLAIM_SECONDS = 300;
/** How often the app asks whether the pairing was confirmed, in seconds. */
export const POLL_INTERVAL_SECONDS = 3;
/** A paired device stays connected this long without contact; each refresh starts it again. */
export const DEVICE_REFRESH_DAYS = 90;

/** Whose pairing it is: as a connection (ADR 0342), a person in an organisation or a platform account. */
export type Owner = { kind: "user"; tenantId: string; userId: string } | { kind: "account"; accountId: string };
/** The pairing owner of a session, or null when it has none. */
export const ownerOf = (user: { tid: string; sub: string; acc?: string; kind?: "account" }): Owner | null =>
  user.tid && user.kind !== "account"
    ? { kind: "user", tenantId: user.tid, userId: user.sub }
    : user.acc
      ? { kind: "account", accountId: user.acc }
      : null;
const sameOwner = (a: Owner, b: Owner) =>
  a.kind === "user"
    ? b.kind === "user" && a.tenantId === b.tenantId && a.userId === b.userId
    : b.kind === "account" && a.accountId === b.accountId;

interface ClaimedDevice {
  name: string;
  platform: DevicePlatform;
  appVersion: string;
}
interface Pairing {
  id: string;
  owner: Owner;
  status: "waiting" | "claimed" | "confirmed" | "issued" | "denied";
  /** The network of the browser that asked, never stored beyond the pairing. */
  net: string;
  /** Epoch ms: waiting ends; after the claim: confirming and fetching end. */
  until: number;
  claim?: { jkt: string; device: ClaimedDevice; matchNumber: string; sameNetwork: boolean; lastPollAt: number };
}

const sha = (s: string) => createHash("sha256").update(s).digest("base64url");
const key = {
  pairing: (id: string) => `pair:p:${id}`,
  code: (code: string) => `pair:c:${sha(code)}`,
  short: (code: string) => `pair:s:${code}`,
  claim: (claimId: string) => `pair:k:${sha(claimId)}`,
  failed: (net: string) => `pair:fail:${net}`,
};

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** `length` characters of `alphabet` (32 letters: 5 bits each) from fresh randomness. */
function randomString(alphabet: string, length: number): string {
  let out = "";
  const bytes = randomBytes(length);
  for (let i = 0; i < length; i++) out += alphabet[bytes[i]! & 31];
  return out;
}

/**
 * The network an address is in: IPv4 /24, IPv6 /64 (also the bucket for the claim's limits). Only for
 * telling "same network as the browser" and for counting; never stored.
 */
export function networkOf(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  const addr = mapped ? mapped[1]! : ip;
  if (isIP(addr) === 4) return `${addr.split(".").slice(0, 3).join(".")}.0/24`;
  if (isIP(addr) !== 6) return `other:${addr}`;
  const [head, tail = ""] = addr.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const t = addr.includes("::") && tail ? tail.split(":") : [];
  const groups = addr.includes("::") ? [...h, ...Array(8 - h.length - t.length).fill("0"), ...t] : h;
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

async function load(redis: Redis, id: string): Promise<Pairing | null> {
  const raw = await redis.get(key.pairing(id));
  return raw ? (JSON.parse(raw) as Pairing) : null;
}
async function save(redis: Redis, p: Pairing): Promise<void> {
  const ttl = Math.max(1, Math.ceil((p.until - Date.now()) / 1000) + 60);
  await redis.set(key.pairing(p.id), JSON.stringify(p), "EX", ttl);
}

/** What the page shows. */
function stateOf(p: Pairing | null): DevicePairingState {
  if (!p) return { status: "expired" };
  const device = p.claim ? { ...p.claim.device, sameNetwork: p.claim.sameNetwork } : undefined;
  if (p.status === "denied") return { status: "denied", ...(device ? { device } : {}) };
  if (p.status === "confirmed" || p.status === "issued") return { status: "connected", ...(device ? { device } : {}) };
  if (Date.now() > p.until) return { status: "expired", ...(device ? { device } : {}) };
  return p.status === "claimed" ? { status: "claimed", device: device! } : { status: "waiting" };
}

/** The token grant's view of a claim (RFC 8628 §3.5 answers). */
export type PairingPoll =
  | { state: "pending" | "slow_down" | "denied" | "expired" | "invalid" }
  | { state: "ready"; owner: Owner; jkt: string; device: ClaimedDevice; pairingId: string };

/**
 * One token request with a claim id and a checked proof's key. Only the key that claimed may ask, and
 * only once does "ready" come back: the claim key is taken atomically then.
 */
export async function pollPairing(redis: Redis, claimId: string, jkt: string): Promise<PairingPoll> {
  const id = await redis.get(key.claim(claimId));
  if (!id) return { state: "invalid" };
  const p = await load(redis, id);
  if (!p?.claim || p.claim.jkt !== jkt) return { state: "invalid" };
  if (p.status === "denied") return { state: "denied" };
  if (Date.now() > p.until) return { state: "expired" };
  const now = Date.now();
  const tooSoon = now - p.claim.lastPollAt < (POLL_INTERVAL_SECONDS - 1) * 1000;
  p.claim.lastPollAt = now;
  if (p.status === "claimed") {
    await save(redis, p);
    return { state: tooSoon ? "slow_down" : "pending" };
  }
  if (p.status !== "confirmed") return { state: "invalid" };
  // Exactly one request gets the tokens.
  if (!(await redis.getdel(key.claim(claimId)))) return { state: "invalid" };
  p.status = "issued";
  await save(redis, p);
  return { state: "ready", owner: p.owner, jkt, device: p.claim.device, pairingId: p.id };
}

/** Ends a device: it and every token it holds; the person's other devices and agents stay. */
export async function revokeDevice(sql: Sql, owner: Owner, deviceId: string): Promise<boolean> {
  if (owner.kind === "account") {
    const ended = await sql.begin(async (tx) => {
      const rows =
        await tx`update app_devices set revoked_at = now() where id = ${deviceId} and account_id = ${owner.accountId} and revoked_at is null returning id`;
      await tx`update account_access_tokens set revoked_at = now() where device_id = ${deviceId} and account_id = ${owner.accountId} and revoked_at is null`;
      await tx`update oauth_refresh_tokens set revoked_at = now() where device_id = ${deviceId} and account_id = ${owner.accountId} and revoked_at is null`;
      return rows.length > 0;
    });
    // An account has no organisation's log: the platform's own keeps it, as for a membership.
    if (ended)
      await platformAudit(sql, {
        actorId: owner.accountId,
        action: "device.disconnected",
        target: `app_device:${deviceId}`,
      });
    return ended;
  }
  return withTenant(sql, { tenantId: owner.tenantId }, async (tx) => {
    const rows =
      await tx`update app_devices set revoked_at = now() where id = ${deviceId} and user_id = ${owner.userId} and revoked_at is null returning id`;
    await tx`update access_tokens set revoked_at = now() where device_id = ${deviceId} and user_id = ${owner.userId} and revoked_at is null`;
    await tx`update oauth_refresh_tokens set revoked_at = now() where device_id = ${deviceId} and user_id = ${owner.userId} and revoked_at is null`;
    if (rows.length)
      await audit(tx, {
        tenantId: owner.tenantId,
        actorId: owner.userId,
        action: "device.disconnected",
        target: `app_device:${deviceId}`,
      });
    return rows.length > 0;
  });
}

/** A new device row for the tokens about to be issued; the person is told by email. */
export async function createDevice(
  sql: Sql,
  owner: Owner,
  clientId: string,
  jkt: string,
  device: ClaimedDevice,
): Promise<string> {
  if (owner.kind === "account") {
    const [row] = await sql<{ id: string }[]>`
      insert into app_devices (account_id, client_id, name, platform, app_version, dpop_jkt, last_seen_at)
      select a.id, ${clientId}, ${device.name}, ${device.platform}, ${device.appVersion}, ${jkt}, now()
      from accounts a where a.id = ${owner.accountId} and a.tenant_id is null
      returning id
    `;
    if (!row) throw new HttpError(400, "invalid_grant", "the account can no longer be paired");
    await platformAudit(sql, {
      actorId: owner.accountId,
      action: "device.paired",
      target: `app_device:${row.id}`,
      details: { platform: device.platform },
    });
    return row.id;
  }
  return withTenant(sql, { tenantId: owner.tenantId }, async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      insert into app_devices (tenant_id, user_id, client_id, name, platform, app_version, dpop_jkt, last_seen_at)
      select ${owner.tenantId}, u.id, ${clientId}, ${device.name}, ${device.platform}, ${device.appVersion}, ${jkt}, now()
      from users u where u.id = ${owner.userId} and u.erased_at is null and u.suspended_at is null
      returning id
    `;
    if (!row) throw new HttpError(400, "invalid_grant", "the person can no longer be paired");
    await audit(tx, {
      tenantId: owner.tenantId,
      actorId: owner.userId,
      action: "device.paired",
      target: `app_device:${row.id}`,
      details: { name: device.name, platform: device.platform },
    });
    return row.id;
  });
}

/** "A new device was connected", to the account's address. Never fails the pairing. */
export async function tellNewDevice(
  deps: { sql: Sql; mailer: Mailer; webUrl: string; siteName: string; log?: { warn: (o: object, m: string) => void } },
  owner: Owner,
  device: ClaimedDevice,
): Promise<void> {
  try {
    const [who] =
      owner.kind === "account"
        ? await deps.sql<
            {
              name: string;
              email: string;
              locale: Locale | null;
              organisation: string | null;
              tenantId: string | null;
            }[]
          >`
            select a.name, a.email, a.locale, null as organisation, null as tenant_id from accounts a where a.id = ${owner.accountId}`
        : await deps.sql<
            {
              name: string;
              email: string;
              locale: Locale | null;
              organisation: string | null;
              tenantId: string | null;
            }[]
          >`
            select u.name, coalesce(a.email, u.email) as email, a.locale, t.name as organisation, u.tenant_id
            from users u join tenants t on t.id = u.tenant_id left join accounts a on a.id = u.account_id where u.id = ${owner.userId}`;
    if (!who) return;
    const mail = renderMail("device_paired", who.locale, who.email, {
      name: who.name,
      organisation: who.organisation ?? deps.siteName,
      topic: `${device.name} (${device.platform})`,
      link: `${deps.webUrl.replace(/\/+$/, "")}/account#devices`,
      ...(who.tenantId ? { tenantId: who.tenantId } : {}),
    });
    await deps.mailer.send(mail);
  } catch (err) {
    deps.log?.warn({ err }, "mail about a newly paired device not sent");
  }
}

/** Registers the pairing page, the app's claim and the My devices routes. */
export async function pairingRoutes(app: FastifyInstance, deps: { sql: Sql; redis: Redis; config: Config }) {
  const ctx = pairingContext(app, deps);
  registerPairingPage(app, ctx);
  registerPairingClaim(app, ctx);
  registerMyDevices(app, ctx);
}

/** The session guard and the owner checks, built once per registration. */
function pairingContext(app: FastifyInstance, { sql, redis, config }: { sql: Sql; redis: Redis; config: Config }) {
  const webUrl = config.webUrl.replace(/\/+$/, "");
  const authed = { preHandler: [app.authenticateAccount] };

  /** Only the person's own web session pairs devices: no access token, no agent, no app. */
  const pagesOwner = (user: {
    via?: string;
    scp?: unknown;
    tid: string;
    sub: string;
    acc?: string;
    kind?: "account";
  }): Owner => {
    if (user.via === "access_token" || user.scp)
      throw new HttpError(403, "forbidden", "pair devices in the web app, signed in");
    const owner = ownerOf(user);
    if (!owner) throw new HttpError(403, "no_organisation", "switch to an organisation first");
    return owner;
  };
  const ownPairing = async (owner: Owner, id: string) => {
    if (!z.uuid().safeParse(id).success) throw notFound("pairing");
    const p = await load(redis, id);
    if (p && !sameOwner(p.owner, owner)) throw notFound("pairing");
    return p;
  };
  return { sql, redis, config, webUrl, authed, pagesOwner, ownPairing };
}

type PairingCtx = ReturnType<typeof pairingContext>;

/** The web app's pairing page: start, state, confirm, cancel. */
function registerPairingPage(app: FastifyInstance, ctx: PairingCtx) {
  const { sql, redis, webUrl, authed, pagesOwner, ownPairing } = ctx;
  // ── The page in the web app ──────────────────────────────────────────────

  app.post("/v1/me/devices/pairings", authed, async (req, reply): Promise<DevicePairingStart> => {
    await refuseLmsGuest(sql, req.user, "pair the learning app");
    const owner = pagesOwner(req.user);
    await limit(redis, `pair-start:${owner.kind === "user" ? owner.userId : owner.accountId}`, 20, 900);
    const id = randomUUID();
    const code = randomString(BASE32, 26);
    const shortCode = randomString(CROCKFORD, 8);
    const until = Date.now() + PAIRING_SECONDS * 1000;
    const pairing: Pairing = { id, owner, status: "waiting", net: networkOf(req.ip), until };
    await save(redis, pairing);
    await redis.set(key.code(code), id, "EX", PAIRING_SECONDS);
    // A short code taken already (one in a trillion): simply none for this pairing's notebook path.
    const shortSet = await redis.set(key.short(shortCode), id, "EX", PAIRING_SECONDS, "NX");
    const link = `${webUrl}${LEARNING_APP_PAIR_PATH}#v=1&c=${code}`;
    void reply.status(201).header("cache-control", "no-store");
    // The web app draws the QR code of the link itself.
    return {
      pairingId: id,
      code,
      shortCode: shortSet === "OK" ? shortCode : "",
      link,
      expiresAt: new Date(until).toISOString(),
    };
  });

  app.get("/v1/me/devices/pairings/:id", authed, async (req, reply): Promise<DevicePairingState> => {
    const owner = pagesOwner(req.user);
    const p = await ownPairing(owner, (req.params as { id: string }).id);
    void reply.header("cache-control", "no-store");
    return stateOf(p);
  });

  app.post("/v1/me/devices/pairings/:id/confirm", authed, async (req): Promise<DevicePairingState> => {
    await refuseLmsGuest(sql, req.user, "pair the learning app");
    const owner = pagesOwner(req.user);
    const body = parseBody(ConfirmPairingRequest, req.body);
    await limit(redis, `pair-confirm:${owner.kind === "user" ? owner.userId : owner.accountId}`, 10, 900);
    const p = await ownPairing(owner, (req.params as { id: string }).id);
    if (!p || p.status !== "claimed" || !p.claim || Date.now() > p.until)
      throw new HttpError(409, "not_claimed", "no device is waiting for this pairing");
    if (body.matchNumber !== p.claim.matchNumber) {
      // One try: a stranger's device shows its number only to the stranger.
      p.status = "denied";
      await save(redis, p);
      throw new HttpError(400, "wrong_number", "the number does not match the device's; start again");
    }
    p.status = "confirmed";
    await save(redis, p);
    return stateOf(p);
  });

  app.delete("/v1/me/devices/pairings/:id", authed, async (req) => {
    const owner = pagesOwner(req.user);
    const p = await ownPairing(owner, (req.params as { id: string }).id);
    if (p && (p.status === "waiting" || p.status === "claimed")) {
      p.status = "denied";
      await save(redis, p);
    }
    return { ok: true };
  });
}

/** The app claims a code, with its DPoP key. */
function registerPairingClaim(app: FastifyInstance, ctx: PairingCtx) {
  const { redis, config } = ctx;
  // ── The app claims a code ───────────────────────────────────────────────

  app.post("/v1/devices/pairings/claim", async (req, reply) => {
    const net = networkOf(req.ip);
    await limit(redis, `pair-claim:${net}`, 20, 900);
    if (Number(await redis.get(key.failed(net))) >= 5)
      throw new HttpError(429, "too_many_attempts", "too many wrong codes; wait 15 minutes");
    const parsed = ClaimPairingRequest.safeParse(req.body);
    if (!parsed.success || parsed.data.clientId !== LEARNING_APP_CLIENT_ID)
      throw new HttpError(
        400,
        "invalid_request",
        "clientId, one of code and shortCode, deviceName, platform and appVersion are required",
      );
    const body = parsed.data;
    const jkt = await verifyProof(redis, {
      proof: req.headers.dpop,
      method: "POST",
      url: ownApiUrls(config, "/v1/devices/pairings/claim"),
    });
    // Both keys of the pairing go at once: a code works once, whichever of the two was used.
    const id = body.code ? await redis.getdel(key.code(body.code)) : await redis.getdel(key.short(body.shortCode!));
    const p = id ? await load(redis, id) : null;
    if (!p || p.status !== "waiting" || Date.now() > p.until) {
      const n = await redis.incr(key.failed(net));
      if (n === 1) await redis.expire(key.failed(net), 900);
      throw new HttpError(400, "invalid_code", "the code is unknown, expired or was already used");
    }
    const claimId = randomBytes(32).toString("base64url");
    p.status = "claimed";
    p.until = Date.now() + CLAIM_SECONDS * 1000;
    p.claim = {
      jkt,
      device: { name: body.deviceName, platform: body.platform, appVersion: body.appVersion },
      matchNumber: String(randomInt(10, 100)),
      sameNetwork: networkOf(req.ip) === p.net,
      lastPollAt: 0,
    };
    await save(redis, p);
    await redis.set(key.claim(claimId), p.id, "EX", CLAIM_SECONDS + 60);
    void reply.header("cache-control", "no-store");
    return { claimId, matchNumber: p.claim.matchNumber, interval: POLL_INTERVAL_SECONDS, expiresIn: CLAIM_SECONDS };
  });
}

/** The person's paired devices, and removing one. */
function registerMyDevices(app: FastifyInstance, ctx: PairingCtx) {
  const { sql, authed, pagesOwner } = ctx;
  // ── My devices ─────────────────────────────────────────────────────────

  type Row = {
    id: string;
    name: string;
    platform: DevicePlatform;
    appVersion: string;
    createdAt: Date;
    lastSeenAt: Date | null;
  };
  app.get("/v1/me/devices", authed, async (req): Promise<{ devices: PairedDevice[] }> => {
    const owner = pagesOwner(req.user);
    const rows =
      owner.kind === "account"
        ? await sql<Row[]>`select id, name, platform, app_version, created_at, last_seen_at from app_devices
            where account_id = ${owner.accountId} and revoked_at is null order by created_at desc`
        : await withTenant(
            sql,
            { tenantId: owner.tenantId },
            (tx) => tx<Row[]>`
            select id, name, platform, app_version, created_at, last_seen_at from app_devices
            where user_id = ${owner.userId} and revoked_at is null order by created_at desc`,
          );
    return {
      devices: rows.map((r) => ({
        id: r.id,
        name: r.name,
        platform: r.platform,
        appVersion: r.appVersion,
        connectedAt: r.createdAt.toISOString(),
        lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
      })),
    };
  });

  app.delete("/v1/me/devices/:id", authed, async (req) => {
    const owner = pagesOwner(req.user);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    if (!(await revokeDevice(sql, owner, id))) throw notFound("device");
    return { ok: true };
  });
}
