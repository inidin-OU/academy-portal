/**
 * The settings of live sessions (TURN, LiveKit), of the media proxy and of the content and docs hosts, with their
 * start checks: one part of `Config`.
 */
import { z } from "zod";

/** The settings of live sessions, media and the content hosts, as config.ts has parsed them. */
interface LiveEnv {
  NODE_ENV: "development" | "test" | "production";
  ICE_SERVERS: string;
  TURN_URLS?: string;
  TURN_SECRET?: string;
  MEDIA_PROXY_HOSTS?: string;
  SCORM_CONTENT_URL?: string;
  DOCS_SITE_URL?: string;
  MAINTENANCE_GUARD?: "on" | "off";
  LIVEKIT_URL?: string;
  LIVEKIT_API_URL?: string;
  LIVEKIT_API_KEY?: string;
  LIVEKIT_API_SECRET?: string;
}

/** LiveKit comes with its API key and secret, our TURN server with its secret. */
export function checkLive(parsed: LiveEnv) {
  if (parsed.LIVEKIT_URL && (!parsed.LIVEKIT_API_KEY || !parsed.LIVEKIT_API_SECRET)) {
    throw new Error("LIVEKIT_API_KEY and LIVEKIT_API_SECRET are required with LIVEKIT_URL");
  }
  if (Boolean(parsed.TURN_URLS) !== Boolean(parsed.TURN_SECRET))
    throw new Error("TURN_URLS and TURN_SECRET go together (our own TURN server and its static-auth-secret)");
}

/** `iceServers` to `livekit`: live sessions' relays and media server, the media proxy, content and docs hosts. */
export function liveSettings(parsed: LiveEnv) {
  return {
    /** Fixed TURN entries (ICE_SERVERS, turn: and turns: only) and our TURN server with short-lived credentials (ADR 0334). */
    iceServers: parseIceServers(parsed.ICE_SERVERS),
    turn:
      parsed.TURN_URLS && parsed.TURN_SECRET
        ? { urls: parseTurnUrls(parsed.TURN_URLS), secret: parsed.TURN_SECRET }
        : null,
    /**
     * Providers' preview pictures and sounds through the API (ADR 0336): hosts beyond the built-in
     * ones. allowHttp/allowPrivate are for tests with local fake providers only, never from settings.
     */
    mediaProxy: {
      hosts: (parsed.MEDIA_PROXY_HOSTS ?? "")
        .split(",")
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean),
      allowHttp: false,
      allowPrivate: false,
    },
    scorm: {
      contentUrl: parsed.SCORM_CONTENT_URL ? parsed.SCORM_CONTENT_URL.replace(/\/$/, "") : (null as string | null),
    },
    docs: { siteUrl: parsed.DOCS_SITE_URL ? parsed.DOCS_SITE_URL.replace(/\/$/, "") : (null as string | null) },
    maintenance: { guard: (parsed.MAINTENANCE_GUARD ?? (parsed.NODE_ENV === "test" ? "off" : "on")) === "on" },
    livekit: parsed.LIVEKIT_URL
      ? {
          url: parsed.LIVEKIT_URL.replace(/\/$/, ""),
          apiUrl: (parsed.LIVEKIT_API_URL ?? parsed.LIVEKIT_URL.replace(/^ws/, "http")).replace(/\/$/, ""),
          apiKey: parsed.LIVEKIT_API_KEY!,
          apiSecret: parsed.LIVEKIT_API_SECRET!,
        }
      : undefined,
  };
}

const IceServers = z.array(
  z.object({
    urls: z.union([z.string(), z.array(z.string())]),
    username: z.string().optional(),
    credential: z.string().optional(),
  }),
);

/** A TURN address: turn: or turns:, nothing else (no STUN: the browser takes relayed connections only). */
const isTurnUrl = (u: string) => /^turns?:[^\s]+$/i.test(u);

/** The TURN entries of ICE_SERVERS; STUN addresses are left out (ADR 0334). */
function parseIceServers(raw: string) {
  let parsed: z.infer<typeof IceServers>;
  try {
    parsed = IceServers.parse(JSON.parse(raw));
  } catch {
    throw new Error("ICE_SERVERS must be a JSON array of {urls, username?, credential?}");
  }
  return parsed
    .map((s) => ({ ...s, urls: (Array.isArray(s.urls) ? s.urls : [s.urls]).filter(isTurnUrl) }))
    .filter((s) => s.urls.length > 0);
}

function parseTurnUrls(raw: string): string[] {
  const urls = raw
    .split(",")
    .map((u) => u.trim())
    .filter(Boolean);
  if (!urls.length || !urls.every(isTurnUrl))
    throw new Error("TURN_URLS must be turn: or turns: addresses of our own TURN server, comma-separated");
  return urls;
}
