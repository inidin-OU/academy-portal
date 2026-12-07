/**
 * What a relay node may connect to (ADR 0334). The node opens only the provider endpoint the API
 * sealed into the session, and only when its host is one of the provider's own hosts below (or one
 * the operator added for that node, RELAY_PROVIDER_HOSTS): never a URL from the browser, so the relay
 * is no open proxy, and never a host inside our network.
 */
export type RelayProvider = "openai" | "mistral" | "liveavatar";
export type RelayMode = "live_conversation" | "live_transcription" | "live_avatar";

/**
 * The mode each provider is relayed for. `live_avatar` (ADR 0335): the live tutor and the presenter.
 * The node holds the conversation with OpenAI Realtime (hearing and the voice) and feeds that voice to
 * LiveAvatar for the lip-sync; the avatar's picture and sound go into our own LiveKit room.
 */
export const RELAY_MODES: Record<RelayProvider, RelayMode> = {
  openai: "live_conversation",
  mistral: "live_transcription",
  liveavatar: "live_avatar",
};

/**
 * The providers' own hosts (host[:port], lower case). `*.` at the start: the hosts below that domain
 * (LiveAvatar names the address of each session's avatar server when the session starts).
 */
export const PROVIDER_HOSTS: Record<RelayProvider, readonly string[]> = {
  openai: ["api.openai.com"],
  mistral: ["api.mistral.ai"],
  liveavatar: ["api.liveavatar.com", "*.liveavatar.com"],
};

/** Whether `host` is one of `allowed`: exactly, or below a `*.` domain (then without a port). */
export function hostListed(host: string, allowed: readonly string[]): boolean {
  return allowed.some((a) =>
    a.startsWith("*.") ? !host.includes(":") && host.length > a.length - 1 && host.endsWith(a.slice(1)) : a === host,
  );
}

/** host[:port] of a URL as the allowlist writes it (no default port). */
export function hostOf(url: URL): string {
  return url.host.toLowerCase();
}

/** Hosts an operator added per provider (RELAY_PROVIDER_HOSTS="openai:eu.api.openai.com,mistral:…"). */
export type ExtraHosts = Partial<Record<RelayProvider, readonly string[]>>;

/** Reads RELAY_PROVIDER_HOSTS: `provider:host[:port]` or `provider:*.domain`, separated by commas; anything else is left out. */
export function parseExtraHosts(raw: string | undefined): ExtraHosts {
  const out: Partial<Record<RelayProvider, string[]>> = {};
  for (const entry of (raw ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean)) {
    const at = entry.indexOf(":");
    const provider = entry.slice(0, at) as RelayProvider;
    const host = entry
      .slice(at + 1)
      .trim()
      .toLowerCase();
    const ok = /^[a-z0-9.-]+(:\d{1,5})?$/.test(host) || /^\*\.[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host);
    if (at > 0 && Object.hasOwn(PROVIDER_HOSTS, provider) && ok) (out[provider] ??= []).push(host);
  }
  return out;
}

/**
 * Whether a node may open `raw` for `provider`: wss only (ws only with `insecure`, for tests and a
 * server without TLS), no user name or password in it, and a host of that provider (its own, or one
 * the operator added for it). `scheme: "http"`: the same for the provider's HTTPS API (LiveAvatar's
 * session start and stop).
 */
export function upstreamAllowed(
  provider: RelayProvider,
  raw: string,
  extraHosts: ExtraHosts = {},
  insecure = false,
  scheme: "ws" | "http" = "ws",
): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  const [secure, plain] = scheme === "ws" ? ["wss:", "ws:"] : ["https:", "http:"];
  if (url.protocol !== secure && !(insecure && url.protocol === plain)) return false;
  if (url.username || url.password) return false;
  return hostListed(hostOf(url), [...(PROVIDER_HOSTS[provider] ?? []), ...(extraHosts[provider] ?? [])]);
}

/** What the API seals for the node: where to connect, with which short-lived secret, and a few settings. */
export interface RelayCredential {
  /** The provider's WebSocket endpoint. */
  url: string;
  /** The provider's short-lived session secret (OpenAI `ek_…`, Mistral `rt_…`): never the account's key. */
  secret: string;
  /** Mistral: the language recognised. */
  language?: string;
  /** `live_avatar`: the avatar's LITE session (ADR 0335); `url` and `secret` are then OpenAI Realtime's. */
  avatar?: AvatarCredential;
}

/**
 * The avatar's side of a `live_avatar` session (ADR 0335). The API made a LITE session at LiveAvatar
 * with the organisation's key, its picture going into our own LiveKit room; the node gets only that
 * session's token (it starts, keeps alive and stops this one session) and the texts the avatar may
 * say word for word.
 */
export interface AvatarCredential {
  /** LiveAvatar's API base, e.g. https://api.liveavatar.com. */
  api: string;
  /** LiveAvatar's id of the session. */
  sessionId: string;
  /** LiveAvatar's token for this one session. */
  sessionToken: string;
  /** The first words: that an AI speaks (ADR 0321). */
  opening: string;
  /** The presenter's scripts by slide (frame id): the browser has one said by naming its slide, never by sending text. */
  scripts?: Record<string, string>;
}

/** The path browsers connect to on a node. */
export const RELAY_PATH = "/v1/session";

/**
 * Close codes of a relayed session (4000–4999 are the application's). The browser falls back to turn
 * by turn on any of them.
 */
export const RELAY_CLOSE = {
  /** Done (by either side). */
  normal: 1000,
  /** The first message wasn't a ticket, or a message broke the protocol. */
  protocol: 4400,
  /** The ticket is unknown, expired, for another node, or was used before. */
  ticket: 4401,
  /** The session reached its time. */
  time: 4408,
  /** The node is full, or the person has too many sessions open. */
  busy: 4429,
  /** The provider's host isn't allowed here, or the provider couldn't be reached. */
  upstream: 4502,
  /** The node is shutting down. */
  shutdown: 4503,
} as const;

/** Sample rates of the audio the browser sends: OpenAI Realtime takes 24 kHz PCM16, Mistral 16 kHz. */
export const RELAY_SAMPLE_RATE: Record<RelayProvider, number> = { openai: 24_000, mistral: 16_000, liveavatar: 24_000 };

/** How much of a node's capacity a session takes: a live avatar holds two provider connections. */
export const RELAY_WEIGHT: Record<RelayMode, number> = { live_conversation: 1, live_transcription: 1, live_avatar: 2 };
