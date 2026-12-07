import { connect } from "node:net";
import type { Sql } from "../db/client.js";
import type { Config } from "../config.js";
import type { PlatformKms } from "../crypto/kms.js";
import type { TurnServer } from "../modules/live/turn.js";

type IceServer = Config["iceServers"][number];
import { LiveKitRooms, type LiveKitConfig } from "./livekit.js";

/**
 * The RTC targets the console sets (ADR 0477, the console's ADR 0010 part 2): LiveKit media servers (one server or a
 * cluster behind one address), our own TURN server and fixed TURN entries, in the console's `platform.rtc_targets`.
 * The portal only reads them, every minute, and writes back what its probe saw.
 *
 * Until the console has them (`platform_settings 'rtcTargets'`), the servers of this API's environment stay in use
 * (LIVEKIT_*, TURN_URLS and TURN_SECRET, ICE_SERVERS), as before. From then on only the console's rows count: a kind
 * without an active row means none.
 *
 * `config.livekit`, `config.turn` and `config.iceServers` are kept to what new work uses (the LiveKit target with the
 * fewest rooms at its last probe), so every caller that reads them goes on as it was; a live session's own target, pinned
 * when its first media token is made, is `livekitFor`.
 */

export interface LiveKitTarget extends LiveKitConfig {
  /** The console's row, or null for the environment's server. */
  id: string | null;
  name: string;
  state: "active" | "draining";
  rooms: number | null;
}

interface Row {
  id: string;
  kind: "livekit" | "turn" | "ice";
  name: string;
  urls: string[];
  apiUrl: string | null;
  apiKey: string | null;
  username: string | null;
  secret: Buffer | null;
  state: "active" | "draining";
  probeRooms: number | null;
}

/** The setting that says the console has the targets. */
export const RTC_SETTING = "rtcTargets";
const PROBE_MS = 5_000;

export class RtcTargets {
  /** What the environment gave at the start: the fallback until the console has the targets. */
  private readonly env: { livekit: LiveKitConfig | null; turn: TurnServer | null; iceServers: IceServer[] };
  private targets: LiveKitTarget[] = [];
  private probes: { id: string; kind: Row["kind"]; urls: string[]; livekit: LiveKitConfig | null }[] = [];
  /** Whether the console's rows decide (its setting is there). */
  managed = false;

  constructor(private readonly deps: { sql: Sql; kms: PlatformKms; config: Config }) {
    const { config } = deps;
    this.env = { livekit: config.livekit ?? null, turn: config.turn ?? null, iceServers: config.iceServers };
    if (config.livekit)
      this.targets = [{ ...config.livekit, id: null, name: "environment", state: "active", rooms: null }];
  }

  /** Reads the targets again (on start and every minute) and sets what new work uses. */
  async refresh(): Promise<void> {
    const { sql } = this.deps;
    const [there] = await sql<{ table: boolean; set: boolean }[]>`
      select to_regclass('platform.rtc_targets') is not null as table,
        exists (select from platform_settings where key = ${RTC_SETTING}) as set`;
    this.managed = Boolean(there?.table && there.set);
    if (!this.managed) {
      const { livekit, turn, iceServers } = this.env;
      this.targets = livekit ? [{ ...livekit, id: null, name: "environment", state: "active", rooms: null }] : [];
      this.probes = [];
      return this.apply(livekit ?? undefined, turn, iceServers);
    }
    const rows = await sql<Row[]>`
      select id, kind, name, urls, api_url, api_key, username, secret, state, probe_rooms
      from platform.rtc_targets where state <> 'off' order by name`;
    this.targets = rows.flatMap((r) => this.livekit(r));
    this.probes = rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      urls: r.urls,
      livekit: this.targets.find((l) => l.id === r.id) ?? null,
    }));
    const active = rows.filter((r) => r.state === "active");
    const open = (b: Buffer) => this.deps.kms.openSecret(b);
    // Our TURN server signs each person's credentials: the first active one by name.
    const turn = active.find((r) => r.kind === "turn" && r.secret);
    const ice: IceServer[] = active
      .filter((r) => r.kind === "ice")
      .map((r) => ({
        urls: r.urls,
        ...(r.username ? { username: r.username } : {}),
        ...(r.secret ? { credential: open(r.secret) } : {}),
      }));
    const next = this.pick();
    this.apply(next ? strip(next) : undefined, turn ? { urls: turn.urls, secret: open(turn.secret!) } : null, ice);
  }

  private livekit(r: Row): LiveKitTarget[] {
    if (r.kind !== "livekit" || !r.apiKey || !r.secret) return [];
    const url = r.urls[0]!.replace(/\/$/, "");
    return [
      {
        id: r.id,
        name: r.name,
        state: r.state,
        rooms: r.probeRooms,
        url,
        apiUrl: (r.apiUrl ?? url.replace(/^ws/, "http")).replace(/\/$/, ""),
        apiKey: r.apiKey,
        apiSecret: this.deps.kms.openSecret(r.secret),
      },
    ];
  }

  private apply(livekit: LiveKitConfig | undefined, turn: TurnServer | null, iceServers: IceServer[]) {
    const { config } = this.deps;
    config.livekit = livekit;
    config.turn = turn;
    config.iceServers = iceServers;
  }

  /** The target a new live session goes to: an active one, the one with the fewest rooms at its last probe. */
  pick(): LiveKitTarget | null {
    const active = this.targets.filter((t) => t.state === "active");
    return active.sort((a, b) => (a.rooms ?? 0) - (b.rooms ?? 0) || a.name.localeCompare(b.name))[0] ?? null;
  }

  /** A session's pinned target while it is in use (active or draining); null: pin it anew. */
  pinned(id: string | null | undefined): LiveKitTarget | null {
    if (!id) return null;
    return this.targets.find((t) => t.id === id) ?? null;
  }

  /** The target whose key signed a webhook (its `iss`), active or draining. */
  byApiKey(apiKey: string): LiveKitConfig | null {
    const t = this.targets.find((x) => x.apiKey === apiKey);
    return t ? strip(t) : null;
  }

  /** Every LiveKit target in use (the maintenance lock closes their rooms; the CSP lets browsers reach them). */
  all(): LiveKitTarget[] {
    return [...this.targets];
  }

  /** Probes every target in use and writes what it saw (the console's page and attention show it). */
  async probe(): Promise<void> {
    if (!this.managed) return;
    for (const p of this.probes) {
      const started = Date.now();
      let ok = false;
      let error: string | null = null;
      let rooms: number | null = null;
      let participants: number | null = null;
      try {
        if (p.livekit) ({ rooms, participants } = await new LiveKitRooms(p.livekit).load());
        else await reach(p.urls[0]!);
        ok = true;
      } catch (err) {
        error = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      }
      await this.deps.sql`
        update platform.rtc_targets set probed_at = now(), probe_ok = ${ok}, probe_ms = ${Date.now() - started},
          probe_error = ${error}, probe_rooms = ${rooms}, probe_participants = ${participants}
        where id = ${p.id}`;
    }
  }
}

const made = new WeakMap<object, RtcTargets>();

/** The RTC targets of an API's services, made once per process (jobs/settings.ts reads and probes them every minute). */
export function rtcOf(services: { sql: Sql; kms: PlatformKms }, config: Config): RtcTargets {
  let rtc = made.get(services);
  if (!rtc) made.set(services, (rtc = new RtcTargets({ sql: services.sql, kms: services.kms, config })));
  return rtc;
}

/** Where browsers reach the media servers in use (the web app's connect-src). */
export const rtcUrls = (services: { sql: Sql; kms: PlatformKms }, config: Config) =>
  rtcOf(services, config)
    .all()
    .map((t) => t.url);

const strip = (t: LiveKitTarget): LiveKitConfig => ({
  url: t.url,
  apiUrl: t.apiUrl,
  apiKey: t.apiKey,
  apiSecret: t.apiSecret,
});

/** Whether a TURN address answers a TCP connection on its port (turns: 5349, turn: 3478 unless it names one). */
export function reach(url: string, timeoutMs = PROBE_MS): Promise<void> {
  const m = /^turns?:(\[[^\]]+\]|[^:?]+)(?::(\d+))?/.exec(url);
  if (!m) return Promise.reject(new Error(`not a TURN address: ${url}`));
  const host = m[1]!.replace(/^\[|\]$/g, "");
  const port = Number(m[2] ?? (url.startsWith("turns:") ? 5349 : 3478));
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port, timeout: timeoutMs }, () => {
      socket.end();
      resolve();
    });
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error(`no answer from ${host}:${port} within ${timeoutMs} ms`));
    });
    socket.on("error", (err) => reject(err));
  });
}
