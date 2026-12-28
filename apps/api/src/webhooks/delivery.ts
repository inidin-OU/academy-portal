// Webhook delivery: signed events sent to an organisation's subscriptions, retried until they arrive.
import { createHmac, randomBytes } from "node:crypto";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import type { Locale, WebhookFormat } from "@academy/contracts";
import type { Config } from "../config.js";
import type { Keyring } from "../crypto/keyring.js";
import { withTenant, type Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { isPrivateAddress } from "../integrations/http.js";
import type { Mailer } from "../mail/mailer.js";
import { renderMail } from "../mail/templates.js";
import { channelMessage, channelNames, slackBody, teamsBody } from "./channels.js";
import { zoneOfTenant } from "../time/zones.js";
import { debugIgnored } from "../logging/ignored.js";

/** Field of the encrypted signing secret (`webhook_subscriptions.secret`). */
export const F_WEBHOOK_SECRET = "webhook_subscriptions.secret";

/** A new signing secret in the Standard Webhooks format: `whsec_` and 24 random bytes in base64. */
export const newWebhookSecret = () => `whsec_${randomBytes(24).toString("base64")}`;

/**
 * Standard Webhooks signature (https://www.standardwebhooks.com): HMAC-SHA256 over
 * `id.timestamp.body` with the secret's bytes, as `v1,<base64>`.
 */
export function signWebhook(secret: string, id: string, timestamp: number, body: string): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return `v1,${createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64")}`;
}

/** Private addresses are allowed outside production only (local receivers in development and tests). */
const allowPrivate = (config: Config) => config.env !== "production";

/**
 * Checks an address when it is saved: a valid http(s) URL without login or fragment, https in
 * production, and a name that resolves to public addresses only. Delivery checks again, at
 * connect time, so a name that later points inward is still refused.
 */
export async function checkWebhookUrl(raw: string, config: Config): Promise<string> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, "webhook_url_invalid", "the address isn't a valid URL");
  }
  if (url.username || url.password || url.hash || !url.hostname)
    throw new HttpError(400, "webhook_url_invalid", "give the address without login or fragment");
  const local = allowPrivate(config);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    throw new HttpError(400, "webhook_url_insecure", "the address must start with https://");
  if (!local) {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(host)
      ? [host]
      : await new Promise<string[]>((resolve) =>
          dnsLookup(host, { all: true }, (err, list) => resolve(err ? [] : list.map((a) => a.address))),
        );
    if (!addresses.length)
      throw new HttpError(400, "webhook_url_unreachable", "the server's name could not be resolved");
    if (addresses.some(isPrivateAddress))
      throw new HttpError(400, "webhook_url_private", "the server must be reachable on the internet");
  }
  return url.toString();
}

export interface PostResult {
  /** The receiver's HTTP status; 0 when it could not be reached. */
  status: number;
  error: string | null;
}

/**
 * One POST to a receiver. The name is resolved here and every address checked before connecting
 * (no DNS rebinding into the platform's network); redirects are not followed; the answer is read
 * to at most 4 KiB and then dropped.
 */
export function postWebhook(
  target: string,
  body: string,
  headers: Record<string, string>,
  opts: { allowPrivate: boolean; timeoutMs?: number },
): Promise<PostResult> {
  return new Promise((resolve) => {
    let url: URL;
    try {
      url = new URL(target);
    } catch {
      return resolve({ status: 0, error: "invalid address" });
    }
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!opts.allowPrivate && isIP(host) && isPrivateAddress(host))
      return resolve({ status: 0, error: "private address refused" });
    const lookup = (hostname: string, options: { all?: boolean }, cb: (...args: unknown[]) => void) =>
      dnsLookup(hostname, { all: true }, (err, list: LookupAddress[]) => {
        if (err) return cb(err);
        if (!opts.allowPrivate && list.some((a) => isPrivateAddress(a.address))) {
          return cb(Object.assign(new Error("private address refused"), { code: "EPRIVATE" }));
        }
        if (options.all) return cb(null, list);
        cb(null, list[0]!.address, list[0]!.family);
      });
    const client = url.protocol === "https:" ? https : http;
    const req = client.request(
      url,
      {
        method: "POST",
        // A socket inactivity timeout does not bound DNS or a slow response that keeps
        // sending bytes. This deadline covers the entire request, and each connection
        // must run the checked lookup rather than reuse a pooled socket.
        agent: false,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
        headers: {
          "content-type": "application/json",
          "user-agent": "Academy-Webhooks/1",
          ...headers,
          "content-length": Buffer.byteLength(body),
        },
        lookup: lookup as never,
        timeout: opts.timeoutMs ?? 10_000,
      },
      (res) => {
        let read = 0;
        res.on("data", (chunk: Buffer) => {
          read += chunk.length;
          if (read > 4096) res.destroy();
        });
        const done = () => {
          const status = res.statusCode ?? 0;
          resolve({ status, error: status >= 200 && status < 300 ? null : `HTTP ${status}` });
        };
        res.on("end", done);
        res.on("close", done);
      },
    );
    req.on("timeout", () => req.destroy(Object.assign(new Error("timed out"), { code: "ETIMEDOUT" })));
    req.on("error", (err: NodeJS.ErrnoException) =>
      resolve({
        status: 0,
        error: err.code === "EPRIVATE" ? "private address refused" : (err.code ?? err.message).slice(0, 200),
      }),
    );
    req.end(body);
  });
}

/** Waits after the n-th failed try (1-based); a delivery is given up three days after it was queued. */
const RETRY_SECONDS = [60, 300, 1800, 7200, 21_600, 43_200, 86_400];
export const retryDelaySeconds = (attempt: number) => RETRY_SECONDS[Math.min(attempt, RETRY_SECONDS.length) - 1]!;
const GIVE_UP_MS = 3 * 24 * 3600_000;
/** Deliveries are kept for 35 days: longer than the 30-day window of `training.expiring`, so none is sent twice. */
const KEEP_DAYS = 35;

interface Claimed {
  id: string;
  tenantId: string;
  subscriptionId: string;
  eventId: string;
  payload: unknown;
  attempts: number;
  createdAt: Date;
}

export interface DeliveryOutcome {
  status: "delivered" | "pending" | "failed";
  lastStatus: number | null;
  lastError: string | null;
}

/**
 * Sends queued webhook deliveries: claims due ones with a lease (several API processes may run
 * side by side), signs and posts them, and plans the next try. A subscription whose deliveries
 * fail for three days, without any success meanwhile, or whose receiver answers 410 Gone, is
 * paused, and the organisation's administrators get an email.
 */
export class WebhookDispatcher {
  private timer: NodeJS.Timeout | undefined;
  private stopped = true;
  private inFlight: Promise<unknown> = Promise.resolve();
  private lastCleanup = 0;

  constructor(
    private readonly deps: {
      sql: Sql;
      keyring: Keyring;
      mailer: Mailer;
      config: Config;
      log: { error(obj: unknown, msg?: string): void };
    },
  ) {}

  start(intervalMs = 5000): void {
    this.stopped = false;
    const tick = async () => {
      if (this.stopped) return;
      let delay = intervalMs;
      try {
        const run = this.runOnce();
        this.inFlight = run;
        if ((await run) > 0) delay = 0;
      } catch (err) {
        this.deps.log.error({ err }, "webhook delivery failed");
      }
      if (!this.stopped) this.timer = setTimeout(tick, delay);
    };
    this.timer = setTimeout(tick, 0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.inFlight.catch(
      debugIgnored("webhooks.stop", "stopping waits for the round at work; its failure was said by the round"),
    );
  }

  /** Sends up to 20 subscriptions' next due delivery; immediately drains further batches. */
  async runOnce(): Promise<number> {
    const { sql } = this.deps;
    const claimed = await sql<Claimed[]>`
      update webhook_deliveries d set leased_until = now() + interval '2 minutes', attempts = d.attempts + 1
      where d.id in (
        select d2.id from webhook_deliveries d2 join webhook_subscriptions s on s.id = d2.subscription_id
        where d2.status = 'pending' and d2.next_attempt_at <= now() and (d2.leased_until is null or d2.leased_until < now()) and s.active
          -- Nothing goes out for an organisation whose contract ended (organisation/contract-end.ts).
          and not exists (select 1 from organisation_restrictions r where r.tenant_id = d2.tenant_id and r.kind = 'termination' and r.lifted_at is null and r.effective_at <= now())
          and not exists (select 1 from organisation_switch_requests w where w.tenant_id = d2.tenant_id and w.withdrawn_at is null and w.transition_until <= now())
          and not exists (
            select 1 from webhook_deliveries busy where busy.subscription_id=d2.subscription_id
              and busy.status='pending' and busy.leased_until >= now()
          )
          and not exists (
            select 1 from webhook_deliveries earlier where earlier.subscription_id=d2.subscription_id
              and earlier.status='pending' and earlier.next_attempt_at <= now()
              and (earlier.leased_until is null or earlier.leased_until < now())
              and (earlier.next_attempt_at,earlier.id) < (d2.next_attempt_at,d2.id)
          )
        order by d2.next_attempt_at, d2.id
        limit 20
        for update of d2 skip locked
      )
      returning d.id, d.tenant_id, d.subscription_id, d.event_id, d.payload, d.attempts, d.created_at
    `;
    await Promise.all(
      claimed.map((d) =>
        this.send(d).catch((err) => this.deps.log.error({ err, delivery: d.id }, "webhook delivery failed")),
      ),
    );
    if (Date.now() - this.lastCleanup > 3600_000) {
      this.lastCleanup = Date.now();
      await sql`delete from webhook_deliveries where created_at < now() - make_interval(days => ${KEEP_DAYS})`;
    }
    return claimed.length;
  }

  /** Sends one delivery right away (test event, sending again by hand), whatever its schedule. */
  async deliverNow(tenantId: string, deliveryId: string): Promise<DeliveryOutcome | null> {
    const [d] = await this.deps.sql<Claimed[]>`
      update webhook_deliveries set leased_until = now() + interval '2 minutes', attempts = attempts + 1, status = 'pending'
      where id = ${deliveryId} and tenant_id = ${tenantId} and (leased_until is null or leased_until < now())
      returning id, tenant_id, subscription_id, event_id, payload, attempts, created_at
    `;
    if (!d) return null;
    return this.send(d, { manual: true });
  }

  private async send(d: Claimed, opts: { manual?: boolean } = {}): Promise<DeliveryOutcome> {
    const { sql, keyring, config } = this.deps;
    // Lock in the same order as configuration changes: subscription, delivery.
    // A confirmed pause/delete/rotation cannot be followed by an old in-flight
    // send. The HTTP deadline bounds how long configuration waits on this lock.
    const outcome = await withTenant<DeliveryOutcome & { notify?: { organisation: string; url: string } }>(
      sql,
      { tenantId: d.tenantId },
      async (tx) => {
        const [s] = await tx<{ url: string; secret: string; active: boolean; format: WebhookFormat; locale: Locale }[]>`
        select url, secret, active, format, locale from webhook_subscriptions where id = ${d.subscriptionId} for update
      `;
        if (!s) return { status: "failed", lastStatus: null, lastError: "subscription removed" };
        // The attempt counter is a fencing token: a reclaimed lease invalidates
        // an older worker, including while it waited for the subscription lock.
        const [current] = await tx<{ payload: unknown }[]>`
        select payload from webhook_deliveries where id=${d.id} and subscription_id=${d.subscriptionId}
          and attempts=${d.attempts} and status='pending' for update
      `;
        if (!current)
          return { status: "pending", lastStatus: null, lastError: "delivery already reclaimed or completed" };
        if (!s.active && !opts.manual) {
          await tx`update webhook_deliveries set leased_until=null where id=${d.id}`;
          return { status: "pending", lastStatus: null, lastError: "subscription paused" };
        }
        const secret = await keyring.decrypt(tx, d.tenantId, F_WEBHOOK_SECRET, s.secret);
        // Read the current payload under the lock as erasure may have scrubbed it
        // after this delivery was claimed. Channel rendering remains shared.
        let body: string | null = JSON.stringify(current.payload);
        if (s.format !== "json") {
          const event = current.payload as { type: string; data: Record<string, unknown> };
          const message = channelMessage(
            event,
            await channelNames(tx, d.tenantId, event.data ?? {}),
            s.locale,
            config.webUrl,
            await zoneOfTenant(tx, d.tenantId),
          );
          body = message ? JSON.stringify(s.format === "teams" ? teamsBody(message) : slackBody(message)) : null;
        }
        if (body === null) {
          await tx`update webhook_deliveries set status='delivered', delivered_at=now(), last_error='not shown in channels', leased_until=null where id=${d.id}`;
          return { status: "delivered", lastStatus: null, lastError: "not shown in channels" };
        }
        const timestamp = Math.floor(Date.now() / 1000);
        const result = await postWebhook(
          s.url,
          body,
          {
            "webhook-id": d.eventId,
            "webhook-timestamp": String(timestamp),
            "webhook-signature": signWebhook(secret, d.eventId, timestamp, body),
          },
          { allowPrivate: allowPrivate(config) },
        );
        if (!result.error) {
          await tx`update webhook_deliveries set status='delivered', delivered_at=now(), last_status=${result.status}, last_error=null, leased_until=null where id=${d.id}`;
          await tx`update webhook_subscriptions set last_success_at=now() where id=${d.subscriptionId}`;
          return { status: "delivered", lastStatus: result.status, lastError: null };
        }
        const gone = result.status === 410;
        const giveUp = gone || (!opts.manual && Date.now() - d.createdAt.getTime() >= GIVE_UP_MS);
        const status = giveUp ? "failed" : "pending";
        await tx`
        update webhook_deliveries set status=${status}, last_status=${result.status || null}, last_error=${result.error}, leased_until=null,
          next_attempt_at=now() + make_interval(secs => ${retryDelaySeconds(d.attempts)})
        where id = ${d.id}
      `;
        await tx`update webhook_subscriptions set last_failure_at=now() where id=${d.subscriptionId}`;
        const [paused] = giveUp
          ? await tx<{ organisation: string }[]>`
        update webhook_subscriptions s set active=false, paused_reason='failing', updated_at=now()
        from tenants t where s.id=${d.subscriptionId} and t.id=s.tenant_id and s.active
          and (${gone} or s.last_success_at is null or s.last_success_at < ${d.createdAt})
        returning t.name as organisation
      `
          : [];
        return {
          status,
          lastStatus: result.status || null,
          lastError: result.error,
          ...(paused ? { notify: { organisation: paused.organisation, url: s.url } } : {}),
        };
      },
    );
    if (outcome.notify) await this.notifyPaused(d.tenantId, outcome.notify);
    return { status: outcome.status, lastStatus: outcome.lastStatus, lastError: outcome.lastError };
  }

  /** Send the existing administrative alert only after the pause is committed. */
  private async notifyPaused(tenantId: string, paused: { organisation: string; url: string }): Promise<void> {
    const { sql, mailer, config } = this.deps;
    const admins = await sql<{ name: string; email: string; locale: Locale | null }[]>`
      select name, email, locale from users
      where tenant_id = ${tenantId} and erased_at is null and suspended_at is null and roles_can(roles, 'manageOrg') and email not like '%.invalid'
    `;
    const topic = new URL(paused.url).host;
    for (const a of admins) {
      await mailer
        .send(
          renderMail("webhook_paused", a.locale, a.email, {
            name: a.name,
            organisation: paused.organisation,
            link: `${config.webUrl}/admin/integrations#developers`,
            topic,
          }),
        )
        .catch((err) => this.deps.log.error({ err }, "webhook pause mail failed"));
    }
  }
}
