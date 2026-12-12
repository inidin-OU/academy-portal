/** Assigns sessions to relay nodes, manages their short-lived tickets and books usage after they end. */
import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import {
  newTicket,
  RELAY_CREDENTIAL_MAX,
  RELAY_MODES,
  RELAY_PATH,
  seal,
  sealedLength,
  fullKey,
  type RelayCredential,
  type RelayProvider,
} from "@academy/relay-protocol";
import { recordAudio } from "../ai/audio.js";
import type { ChainLink } from "../ai/connections.js";
import type { AiRouter } from "../ai/resolver.js";
import { accountIdOf } from "../auth/accounts.js";
import type { Claims } from "../auth/plugin.js";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { spendVoice, voiceKey, type VoiceMinutes } from "../modules/voice/minutes.js";
import { personDayKey } from "../time/person.js";
import { platformTimeZone } from "../time/platform-zone.js";

/**
 * The API's side of the live relay (ADR 0334). Browsers never connect to a live provider: the API
 * mints the provider's short-lived session (as before), picks a healthy relay node, seals the
 * session's secret to that node and writes a `relay_sessions` row; the browser gets only the node's
 * address and a one-time ticket, valid for a minute. The node takes the row and connects to the
 * provider itself. The gates (ADR 0311 approval, the minors' and restriction rules) run before this.
 */

/** A node that beat within this is healthy (nodes beat every 15 seconds). */
export const NODE_FRESH_SECONDS = 45;
/** How long the browser has to connect with its ticket. */
export const CONNECT_SECONDS = 60;
/** Relayed sessions open at once per person (across nodes and memberships), tickets not yet used included. */
export const MAX_OPEN_PER_USER = 5;
/** Rows are kept this long (counts and durations only), then deleted. */
export const KEEP_DAYS = 30;

export interface RelayTicket {
  /** The node's WebSocket address for this session. */
  url: string;
  /** Sent as the first message; once. */
  ticket: string;
  /** Until when the ticket can be used. */
  connectBy: string;
}

/**
 * How a relayed session is booked once the node ended it (ADR 0358): the person's minutes and the
 * cost record, from the seconds the node recorded. Live avatars have none: they count their own minutes.
 */
export interface RelayCharge {
  /** "realtime": real-time recognition; "agent": a live conversation. */
  kind: "realtime" | "agent";
  /** The platform's AI (its own learners), else the organisation's. */
  platform: boolean;
  /** The model the session was made with: its price is recorded. */
  model: string | null;
  /** Whose minutes (from `voiceMinutes`). */
  minutes: VoiceMinutes;
}

/** What a row's `charge` holds: ids and numbers only. */
interface StoredCharge {
  kind: "realtime" | "agent";
  platform: boolean;
  model: string | null;
  scope: string | null;
  daily: number | null;
  owner: VoiceMinutes["owner"];
  /** The counter of the person's day the session began on (ADR 0535, stage 2); missing on rows from before. */
  key?: string;
}

/** A sealed credential beyond what a row takes (a long presenter deck): a clear answer, not a failed insert. */
export const credentialTooLarge = () =>
  new HttpError(
    422,
    "live_session_too_large",
    "this presentation's scripts are too long for a live session; shorten them or split the presentation",
  );

/** Whether a credential of this many UTF-8 bytes, sealed, fits a `relay_sessions` row. */
export const credentialFits = (bytes: number) => sealedLength(bytes) <= RELAY_CREDENTIAL_MAX;

interface NodeRow {
  id: string;
  publicUrl: string;
  publicKey: string;
}

/**
 * A healthy node with room: the cell's region first, then the least loaded (ties at random). Only a node
 * with the post-quantum key (v2, ADR 0610) whose ML-KEM key is in relay_node_kem_keys: its full public key.
 */
export async function pickNode(sql: Sql | Tx, region: string | null): Promise<NodeRow | null> {
  const [node] = await sql<(NodeRow & { kemKey: string | null })[]>`
    select n.id, n.public_url, n.public_key, k.public_key as kem_key from relay_nodes n
    join relay_node_kem_keys k on k.hash = split_part(n.public_key, '.', 3)
    where n.enabled and n.public_key like 'v2.%'
      and n.last_seen_at > statement_timestamp() - make_interval(secs => ${NODE_FRESH_SECONDS}) and n.active_sessions < n.capacity
    order by (n.region = ${region ?? ""}) desc, n.active_sessions::float / n.capacity, random()
    limit 1
  `;
  if (!node) return null;
  return { id: node.id, publicUrl: node.publicUrl, publicKey: fullKey(node.publicKey, node.kemKey) };
}

/** Whether the platform has a relay node at all (in the console), busy or not: none means it isn't set up. */
export async function relaySetUp(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ ok: number }[]>`select 1 as ok from relay_nodes where enabled limit 1`;
  return Boolean(row);
}

/** Whether a live session could be relayed now (for what the browser is offered). */
export async function relayAvailable(sql: Sql): Promise<boolean> {
  const [row] = await sql<{ ok: number }[]>`
    select 1 as ok from relay_nodes where enabled and last_seen_at > now() - make_interval(secs => ${NODE_FRESH_SECONDS}) and active_sessions < capacity limit 1
  `;
  return Boolean(row);
}

export const relayUnavailable = () =>
  new HttpError(
    503,
    "relay_unavailable",
    "live connections aren't available right now; the conversation goes on turn by turn",
  );

/**
 * Writes the session for a node and returns the browser's ticket. `credential` holds the
 * provider's endpoint and its short-lived session secret: it goes to the node sealed, never to the
 * browser. Throws 503 without a healthy node and 429 when the person has too many sessions open.
 */
export async function openRelaySession(
  sql: Sql,
  input: {
    user: Claims;
    provider: RelayProvider;
    credential: RelayCredential;
    maxSeconds: number;
    region: string | null;
    /** Booked from the node's seconds once it ended (ADR 0358); none for live avatars. */
    charge?: RelayCharge;
    /** The live tutor's or presenter's own session it belongs to: ending that one stops this (ADR 0358). */
    ref?: string;
    /** A tutor replacement exchanges the earlier tickets in the transaction that records the new tutor. */
    replacing?: { tx: Tx; refs: string[] };
  },
): Promise<RelayTicket & { sessionId: string }> {
  const { user, provider, credential, charge } = input;
  const tenantId = user.kind === "account" || !user.tid ? null : user.tid;
  const id = randomUUID();
  const plaintext = JSON.stringify(credential);
  if (!credentialFits(Buffer.byteLength(plaintext))) throw credentialTooLarge();
  const stored: StoredCharge | null = charge
    ? {
        kind: charge.kind,
        platform: charge.platform,
        model: charge.model,
        scope: charge.platform ? null : user.tid || null,
        daily: charge.minutes.daily,
        owner: charge.minutes.owner,
        key: charge.minutes.key,
      }
    : null;
  // Per person, not per membership: a person in two organisations still has five (ADR 0334, rule 6).
  const accountId = await accountIdOf(sql, user);
  const book = async (tx: Tx) => {
    // One person's starts go one after another (ADR 0358): the count and the insert can't interleave.
    await tx`select pg_advisory_xact_lock(hashtextextended(${`relay_open:${accountId ?? user.sub}`}, 0))`;
    if (input.replacing) await stopRelayRows(tx, input.replacing.refs);
    const person = accountId
      ? tx`(user_id = ${user.sub} or user_id = ${accountId} or user_id in (select id from users where account_id = ${accountId}))`
      : tx`user_id = ${user.sub}`;
    const [open] = await tx<{ n: number }[]>`
      select count(*)::int as n from relay_sessions
      where ${person} and ended_at is null and (connected_at is not null or connect_by > statement_timestamp())
        and created_at > statement_timestamp() - interval '3 hours'
    `;
    if ((open?.n ?? 0) >= MAX_OPEN_PER_USER)
      throw new HttpError(429, "relay_busy", "you have several live sessions open; end one first");
    const node = await pickNode(tx, input.region);
    if (!node) throw relayUnavailable();
    const { ticket, hash } = newTicket(id);
    const sealed = seal(node.publicKey, plaintext, id);
    const [row] = await tx<{ connectBy: Date }[]>`
      insert into relay_sessions (id, node_id, tenant_id, user_id, person_id, provider, mode, upstream_host, ticket_hash, credential, created_at, connect_by, max_seconds, charge, minutes_owner, ref_id)
      values (${id}, ${node.id}, ${tenantId}, ${user.sub}, ${accountId ?? user.sub}, ${provider}, ${RELAY_MODES[provider]}, ${new URL(credential.url).host}, ${hash}, ${sealed},
              statement_timestamp(), statement_timestamp() + make_interval(secs => ${CONNECT_SECONDS}), ${Math.max(1, Math.min(7200, Math.round(input.maxSeconds)))},
              ${stored ? tx.json(stored as never) : null}, ${charge ? charge.minutes.who : null}, ${input.ref ?? null})
      returning connect_by
    `;
    return {
      url: `${node.publicUrl.replace(/\/$/, "")}${RELAY_PATH}`,
      ticket,
      connectBy: row!.connectBy.toISOString(),
    };
  };
  // Only the API role owns relay rows. A failed savepoint restores both the tenant role and its earlier tickets.
  const ticket = input.replacing
    ? await input.replacing.tx.savepoint(async (tx) => {
        await tx`set local role none`;
        const result = await book(tx);
        await tx`set local role academy_app`;
        return result;
      })
    : await sql.begin(book);
  return { ...ticket, sessionId: id };
}

/**
 * The live tutor's or presenter's sessions ended (a new start, the end route): their relayed sessions
 * stop (ADR 0358). One not connected yet ends at once and loses its ticket; a running one is marked,
 * and its node ends it within a few seconds, LiveAvatar's session included.
 */
export async function stopRelayed(sql: Sql, refs: string[]): Promise<void> {
  return stopRelayRows(sql, refs);
}

async function stopRelayRows(sql: Sql | Tx, refs: string[]): Promise<void> {
  if (!refs.length) return;
  await sql`
    update relay_sessions set ticket_hash = null, credential = null, ended_at = statement_timestamp(), end_reason = 'stopped'
    where ref_id in ${sql(refs)} and connected_at is null and ended_at is null
  `;
  await sql`
    update relay_sessions set stop_requested_at = statement_timestamp()
    where ref_id in ${sql(refs)} and connected_at is not null and ended_at is null and stop_requested_at is null
  `;
}

/**
 * Books relayed live sessions the node ended (ADR 0358), every half minute: the node's own seconds
 * (at most what the API allowed) go on the person's minutes, and the cost is recorded against the
 * model the session was made with. Each row is booked once (`charged_at` is set before booking),
 * also with several API processes.
 */
export async function chargeRelaySessions(deps: {
  sql: Sql;
  redis: Redis;
  router: AiRouter;
  log?: { warn(o: object, m: string): void };
}): Promise<number> {
  const { sql, redis, router } = deps;
  const rows = await sql<
    {
      id: string;
      tenantId: string | null;
      userId: string;
      seconds: number | null;
      maxSeconds: number;
      charge: StoredCharge;
      minutesOwner: string;
    }[]
  >`
    update relay_sessions r set charged_at = now()
    from (
      select id from relay_sessions
      where charge is not null and charged_at is null and ended_at is not null
      order by ended_at limit 200
      for update skip locked
    ) due
    where r.id = due.id
    returning r.id, r.tenant_id, r.user_id, r.seconds, r.max_seconds, r.charge, r.minutes_owner
  `;
  for (const r of rows) {
    const seconds = Math.min(Math.max(0, r.seconds ?? 0), r.maxSeconds);
    if (seconds <= 0) continue;
    try {
      const c = r.charge;
      await spendVoice(
        sql,
        redis,
        {
          limit: null,
          used: 0,
          // The person's day the session began on; a row from before takes the day the person is on now.
          key: c.key ?? voiceKey(r.minutesOwner, await personDayKey(redis, r.minutesOwner, platformTimeZone())),
          who: r.minutesOwner,
          daily: c.daily,
          owner: c.owner,
        },
        seconds,
      );
      // An organisation's people get a cost record, as with the browser's report before; the platform's own accounts none.
      if (!r.tenantId) continue;
      const purpose = c.kind === "agent" ? "voice.agent" : "transcription.realtime";
      const links = await router.audioLinks(c.scope, purpose);
      const link: ChainLink | undefined = links.find((l) => l.model === c.model) ?? links[0];
      if (!link) continue;
      await recordAudio(sql, {
        tenantId: r.tenantId,
        userId: r.userId,
        feature: c.kind === "agent" ? "voice_agent" : "voice_realtime",
        purpose,
        platform: c.platform,
        served: {
          modelId: link.modelId,
          connectionId: link.connectionId,
          inputPrice: link.inputPrice,
          outputPrice: link.outputPrice,
          model: link.model,
          vendor: link.vendor,
          costEur: link.inputPrice === null ? null : (seconds / 60) * link.inputPrice,
          seconds,
        },
      });
    } catch (err) {
      deps.log?.warn({ err, session: r.id }, "relay: a session's minutes were not booked");
    }
  }
  return rows.length;
}

/**
 * Housekeeping, every few minutes: a ticket nobody used loses its sealed secret once it expired; a
 * session a node never ended (a node that stopped) is closed; rows older than 30 days go.
 */
export async function sweepRelaySessions(sql: Sql): Promise<void> {
  await sql`
    update relay_sessions set ticket_hash = null, credential = null, ended_at = now(), end_reason = 'not_connected'
    where connected_at is null and ended_at is null and connect_by < now()
  `;
  await sql`
    update relay_sessions set ended_at = now(), seconds = max_seconds, end_reason = 'node_lost'
    where connected_at is not null and ended_at is null and connected_at + make_interval(secs => max_seconds + 600) < now()
  `;
  await sql`delete from relay_sessions where created_at < now() - make_interval(days => ${KEEP_DAYS})`;
}

/** The nodes' public addresses, for the web app's Content Security Policy (connect-src). */
export async function relayOrigins(sql: Sql): Promise<string[]> {
  const rows = await sql<{ publicUrl: string }[]>`select distinct public_url from relay_nodes where enabled`;
  return rows.map((r) => r.publicUrl);
}
