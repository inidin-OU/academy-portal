// Web push for the learning app: the platform's VAPID key, devices' registrations and wake-ups after changes.
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { JWK } from "jose";
import type { PlatformKms } from "../crypto/kms.js";
import type { Sql } from "../db/client.js";
import { HttpError, parseBody } from "../errors.js";
import { outboundFetch } from "../integrations/http.js";
import { encryptForDevice, newVapidKey, vapidAuthorization } from "./webpush.js";
import { debugIgnored, ignoreCancelFailure } from "../logging/ignored.js";

/** At most one wake-up per device in this time: the app loads everything at once anyway. */
export const WAKE_EVERY_MS = 60_000;
/** A registration that failed this often in a row is dropped. */
const MAX_FAILURES = 10;
/** What every wake-up says, encrypted: nothing but "load". */
const WAKE = Buffer.from(JSON.stringify({ t: "wake" }));

export const PushRegistration = z
  .object({
    endpoint: z
      .string()
      .url()
      .max(1000)
      .refine((u) => u.startsWith("https://"), "https only"),
    keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/) }),
  })
  .strict();

/** The portal's VAPID key, made once (sealed by the platform's key service). */
export async function vapidKey(sql: Sql, kms: PlatformKms): Promise<{ privateJwk: JWK; publicKey: string }> {
  const read = async () =>
    (await sql<{ privateKey: Buffer; publicKey: string }[]>`select private_key, public_key from app_push_vapid`)[0];
  let row = await read();
  if (!row) {
    const k = newVapidKey();
    await sql`insert into app_push_vapid (private_key, public_key) values (${kms.sealSecret(JSON.stringify(k.privateJwk))}, ${k.publicKey}) on conflict do nothing`;
    row = await read();
  }
  return { privateJwk: JSON.parse(kms.openSecret(row!.privateKey)) as JWK, publicKey: row!.publicKey };
}

/** The device's own registration routes (ADR 0386): only a paired device, for itself. */
export async function appPushRoutes(app: FastifyInstance, { sql, kms }: { sql: Sql; kms: PlatformKms }) {
  const device = (dev: string | undefined) => {
    if (!dev) throw new HttpError(400, "device_only", "only a paired device of the learning app registers for push");
    return dev;
  };
  app.get("/v1/app/push/vapid", { preHandler: [app.authenticateAccount] }, async () => ({
    publicKey: (await vapidKey(sql, kms)).publicKey,
  }));
  app.put("/v1/app/push", { preHandler: [app.authenticateAccount] }, async (req) => {
    const id = device(req.user.dev);
    const body = parseBody(PushRegistration, req.body);
    await sql`
      insert into app_device_push (device_id, endpoint, p256dh, auth) values (${id}, ${body.endpoint}, ${body.keys.p256dh}, ${body.keys.auth})
      on conflict (device_id) do update set endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, updated_at = now(), failures = 0
    `;
    return { registered: true };
  });
  app.delete("/v1/app/push", { preHandler: [app.authenticateAccount] }, async (req) => {
    await sql`delete from app_device_push where device_id = ${device(req.user.dev)}`;
    return { registered: false };
  });
}

export interface Target {
  deviceId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** The registered, connected devices of whoever a realtime topic belongs to: a membership (and its account) or an account. */
export async function devicesOfTopic(sql: Sql, topic: string): Promise<Target[]> {
  const user = /^tenant:[0-9a-f-]{36}\/user:([0-9a-f-]{36})$/.exec(topic)?.[1];
  const account = /^account:([0-9a-f-]{36})$/.exec(topic)?.[1];
  if (user) {
    return sql<Target[]>`
      select p.device_id, p.endpoint, p.p256dh, p.auth
      from app_device_push p join app_devices d on d.id = p.device_id
      where d.revoked_at is null and (d.user_id = ${user} or d.account_id = (select account_id from users where id = ${user}))
    `;
  }
  if (account) {
    return sql<Target[]>`
      select p.device_id, p.endpoint, p.p256dh, p.auth
      from app_device_push p join app_devices d on d.id = p.device_id
      where d.revoked_at is null and (d.account_id = ${account} or d.user_id in (select id from users where account_id = ${account}))
    `;
  }
  return [];
}

export interface WakerDeps {
  sql: Sql;
  kms: PlatformKms;
  /** The VAPID subject: the operator's web address (no person's email). */
  subject: string;
  log: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
  allowPrivate?: boolean;
  fetchImpl?: typeof outboundFetch;
}

/** Sends one wake-up to one device, unless it had one within WAKE_EVERY_MS; drops endpoints that are gone. */
export async function wake(deps: WakerDeps, t: Target): Promise<"sent" | "skipped" | "gone" | "failed"> {
  const [due] = await deps.sql`
    update app_device_push set last_sent_at = now()
    where device_id = ${t.deviceId} and (last_sent_at is null or last_sent_at < now() - make_interval(secs => ${WAKE_EVERY_MS / 1000}))
    returning device_id
  `;
  if (!due) return "skipped";
  try {
    const key = await vapidKey(deps.sql, deps.kms);
    const res = await (deps.fetchImpl ?? outboundFetch)(t.endpoint, {
      method: "POST",
      headers: {
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        ttl: "300",
        urgency: "normal",
        authorization: await vapidAuthorization(t.endpoint, key, deps.subject),
      },
      body: new Uint8Array(encryptForDevice(WAKE, t)),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      ...(deps.allowPrivate === undefined ? {} : { allowPrivate: deps.allowPrivate }),
    });
    await res.body?.cancel().catch(ignoreCancelFailure);
    if (res.status === 404 || res.status === 410) {
      await deps.sql`delete from app_device_push where device_id = ${t.deviceId}`;
      return "gone";
    }
    if (!res.ok) throw new Error(`push service answered ${res.status}`);
    await deps.sql`update app_device_push set failures = 0 where device_id = ${t.deviceId}`;
    return "sent";
  } catch (err) {
    deps.log.warn({ err, device: t.deviceId }, "push wake-up failed");
    const [f] = await deps.sql<
      { failures: number }[]
    >`update app_device_push set failures = failures + 1 where device_id = ${t.deviceId} returning failures`;
    if (f && f.failures >= MAX_FAILURES) await deps.sql`delete from app_device_push where device_id = ${t.deviceId}`;
    return "failed";
  }
}

/** Follows every person's realtime topics and wakes their registered devices (ADR 0386). */
export async function startWaker(deps: WakerDeps & { sub: Redis }): Promise<() => Promise<void>> {
  const onMessage = (_pattern: string, channel: string) => {
    const topic = channel.slice("rt:".length);
    void devicesOfTopic(deps.sql, topic)
      .then((targets) => Promise.all(targets.map((t) => wake(deps, t))))
      .catch((err: unknown) => deps.log.error({ err }, "push wake-ups failed"));
  };
  deps.sub.on("pmessage", onMessage);
  await deps.sub.psubscribe("rt:tenant:*/user:*", "rt:account:*");
  return async () => {
    deps.sub.off("pmessage", onMessage);
    await deps.sub
      .punsubscribe()
      .catch(
        debugIgnored(
          "companion.punsubscribe",
          "unsubscribing fails once Redis is gone; the listener is stopped anyway",
        ),
      );
  };
}
