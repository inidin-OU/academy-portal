// The preview server of lab sessions: one host name per session, a ticket turned into a cookie, a tunnel to its port.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type Server,
  type ServerResponse,
} from "node:http";
import type { Duplex } from "node:stream";
import { pipeline } from "node:stream";
import type { Config } from "../config.js";
import type { PurposeKey } from "../crypto/purpose-keys.js";
import type { Sql } from "../db/client.js";
import type { LabSessions, SessionRow } from "./sessions.js";
import { debugIgnored } from "../logging/ignored.js";

interface Logger {
  error(obj: unknown, msg?: string): void;
}

/**
 * The preview of lab sessions (ADR 0186): every running session has a host name of its own under
 * the preview domain (`s-<label>.preview.academy…`), served here, never by the platform's own
 * address, so the learner's page can't reach the platform's storage. The lab hands out a ticket
 * for a minute; this server turns it into a cookie for that host alone, then passes requests (and
 * WebSockets, for development servers) through a tunnel to the session's port on its node.
 */

/** The lab preview server's settings: its domain, port, keys and certificates. */
export interface PreviewConfig {
  /** e.g. preview.academy.example.org; preview.localhost in development. */
  domain: string;
  port: number;
  /** https and __Host- cookies in production. */
  secure: boolean;
  /** Signs the tickets and cookies (ADR 0619's lab preview key). */
  secret: PurposeKey;
  /** Names the projects' preview hosts (projectPreviewLabel); never changes. */
  hostSecret: string;
  /** Origins of the web app that may show the preview in a frame. */
  frameAncestors: string[];
  /** Where its certificates come from; with `single` each project has one host and its own certificate (ADR 0186 addendum). */
  certificates: "wildcard-manual" | "wildcard-auto" | "single";
  certSocket: string;
}

/** The preview's settings, when a preview domain is set. Its keys come from the server's purpose keys (ADR 0619). */
export function previewConfigOf(config: Config): PreviewConfig | null {
  const preview = config.labs.preview;
  if (!preview) return null;
  return {
    domain: preview.domain,
    port: preview.port,
    secure: config.env === "production",
    secret: config.keys.labPreview,
    hostSecret: config.keys.labPreviewHosts,
    frameAncestors: config.corsOrigins,
    certificates: preview.certificates ?? "wildcard-manual",
    certSocket: preview.certSocket ?? "/run/academy-preview/certs.sock",
  };
}

/** A session's host (`s-`), or with single certificates a project's (`p-`, ADR 0186 addendum). */
export const PREVIEW_LABEL = /^[sp]-[0-9a-f]{16}$/;
export const newPreviewLabel = () => `s-${randomBytes(8).toString("hex")}`;
const TICKET_SECONDS = 60;
const COOKIE_SECONDS = 4 * 60 * 60;
const TICKET_PARAM = "academy-ticket";
const TOUCH_MS = 30_000;

const mac = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest("base64url");
const cookieName = (secure: boolean) => (secure ? "__Host-academy_preview" : "academy_preview");

function signed(
  kind: "ticket" | "cookie",
  secret: PurposeKey,
  sessionId: string,
  seconds: number,
  now = Date.now(),
): string {
  const exp = Math.floor(now / 1000) + seconds;
  return `${exp}.${mac(secret.key, `${kind}:${sessionId}:${exp}`)}`;
}

/** True when the value was made for this session with this kind and is still valid. */
export function checkSigned(
  kind: "ticket" | "cookie",
  secret: PurposeKey,
  value: string | undefined,
  sessionId: string,
  now = Date.now(),
): boolean {
  const [exp, given] = (value ?? "").split(".");
  if (!exp || !given || Number(exp) * 1000 < now) return false;
  const got = Buffer.from(given);
  // The preview key, and the old one while the switch's overlap lasts (ADR 0619).
  return secret.accepted(now).some((key) => {
    const expected = Buffer.from(mac(key, `${kind}:${sessionId}:${exp}`));
    return expected.length === got.length && timingSafeEqual(expected, got);
  });
}

/** The address the lab opens: the session's own host, with a ticket for a minute. */
export function previewUrl(config: PreviewConfig, label: string, sessionId: string, path = "/"): string {
  const origin = `${config.secure ? "https" : "http"}://${label}.${config.domain}${config.secure ? "" : `:${config.port}`}`;
  return `${origin}${path}?${TICKET_PARAM}=${signed("ticket", config.secret, sessionId, TICKET_SECONDS)}`;
}

function cookies(header: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0) out.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
  }
  return out;
}

/** The request's headers for the session's server: its own host, without the preview's cookie. */
function forwarded(req: IncomingMessage, port: number, name: string): OutgoingHttpHeaders {
  const headers: OutgoingHttpHeaders = { ...req.headers, host: `127.0.0.1:${port}` };
  const rest = [...cookies(req.headers.cookie)].filter(([k]) => k !== name).map(([k, v]) => `${k}=${v}`);
  if (rest.length) headers.cookie = rest.join("; ");
  else delete headers.cookie;
  return headers;
}

/**
 * The session's policy with the platform's frame rule: the session's own `frame-ancestors` are dropped, in
 * every policy of the header. A browser takes the first of two such directives and warns about the
 * second, so a session's `frame-ancestors *` (the workplace app's) would have won.
 */
function framedPolicy(csp: string | string[] | undefined, frameAncestors: string[]): string {
  const ancestors = `frame-ancestors ${frameAncestors.join(" ") || "'none'"}`;
  const own = (Array.isArray(csp) ? csp.join(", ") : (csp ?? ""))
    .split(",")
    .map((policy) =>
      policy
        .split(";")
        .map((d) => d.trim())
        .filter((d) => d && !/^frame-ancestors(\s|$)/i.test(d))
        .join("; "),
    )
    .filter(Boolean);
  if (!own.length) return ancestors;
  own[own.length - 1] = `${own[own.length - 1]}; ${ancestors}`;
  return own.join(", ");
}

/** The session's answer, made safe: its cookies stay on its host, and only the lab may frame it. */
function answered(headers: IncomingMessage["headers"], frameAncestors: string[]): OutgoingHttpHeaders {
  const out: OutgoingHttpHeaders = { ...headers };
  const set = headers["set-cookie"];
  if (set) out["set-cookie"] = set.map((c) => c.replace(/;\s*domain=[^;]*/gi, ""));
  delete out["x-frame-options"];
  out["content-security-policy"] = framedPolicy(headers["content-security-policy"], frameAncestors);
  return out;
}

const page = (res: ServerResponse, status: number, text: string) => {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
  res.end(text);
};

/** Makes the preview server: a session's web app reached by its own host name, through the person's cookie. */
export function previewServer(deps: { sql: Sql; sessions: LabSessions; config: PreviewConfig; log: Logger }): Server {
  const { sql, sessions, config } = deps;
  const name = cookieName(config.secure);
  const touched = new Map<string, number>();

  async function sessionOf(hostHeader: string | undefined): Promise<SessionRow | null | undefined> {
    const host = (hostHeader ?? "").split(":")[0]!.toLowerCase();
    if (!host.endsWith(`.${config.domain}`)) return null;
    const label = host.slice(0, -(config.domain.length + 1));
    if (!PREVIEW_LABEL.test(label)) return null;
    const [s] = await sql<
      SessionRow[]
    >`select * from lab_sessions where preview_host = ${label} and status = 'running'`;
    return s;
  }
  const portOf = (s: SessionRow) => (s.spec as unknown as { preview?: { port?: number } }).preview?.port;
  const touch = (s: SessionRow) => {
    if (Date.now() - (touched.get(s.id) ?? 0) < TOUCH_MS) return;
    touched.set(s.id, Date.now());
    void sessions
      .touch(s.id)
      .catch(debugIgnored("labs.session-touch", "a session not touched now is touched with the next request"));
  };

  const server = createServer((req, res) => {
    void (async () => {
      const session = await sessionOf(req.headers.host);
      if (session === null) return page(res, 404, "not found");
      if (!session) return page(res, 404, "This preview is closed. Start the session in the lab again.");
      const url = new URL(req.url ?? "/", "http://preview");
      const ticket = url.searchParams.get(TICKET_PARAM);
      if (ticket !== null) {
        if (!checkSigned("ticket", config.secret, ticket, session.id))
          return page(res, 401, "This link has expired. Open the preview from the lab again.");
        url.searchParams.delete(TICKET_PARAM);
        const value = signed("cookie", config.secret, session.id, COOKIE_SECONDS);
        res.writeHead(302, {
          location: `${url.pathname}${url.search}`,
          "set-cookie": `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_SECONDS}${config.secure ? "; Secure" : ""}`,
          "cache-control": "no-store",
        });
        return res.end();
      }
      if (!checkSigned("cookie", config.secret, cookies(req.headers.cookie).get(name), session.id))
        return page(res, 401, "Open the preview from the lab.");
      const port = portOf(session);
      if (!port) return page(res, 404, "This environment has no preview.");
      touch(session);
      let tunnel: Duplex;
      try {
        tunnel = await sessions.tunnel(session, port);
      } catch (err) {
        deps.log.error({ err, session: session.id }, "preview tunnel failed");
        return page(res, 502, "The session's server doesn't answer yet. Start it with its button, then reload.");
      }
      const headers = forwarded(req, port, name);
      // One request per tunnel: the session's server closes it after answering.
      headers.connection = "close";
      const upstream = httpRequest({
        method: req.method,
        path: `${url.pathname}${url.search}`,
        headers,
        createConnection: () => tunnel as never,
      });
      upstream.on("response", (answer) => {
        res.writeHead(answer.statusCode ?? 502, answered(answer.headers, config.frameAncestors));
        pipeline(answer, res, () => tunnel.destroy());
      });
      upstream.on("error", () => {
        tunnel.destroy();
        if (!res.headersSent)
          page(res, 502, "The session's server doesn't answer yet. Start it with its button, then reload.");
        else res.destroy();
      });
      pipeline(req, upstream, () => {});
    })().catch((err: unknown) => {
      deps.log.error({ err }, "preview request failed");
      if (!res.headersSent) page(res, 500, "The preview failed.");
    });
  });

  // WebSockets of development servers (Vite's reloading): the upgrade goes through as it is.
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    void (async () => {
      const session = await sessionOf(req.headers.host);
      const port = session ? portOf(session) : undefined;
      if (!session || !port || !checkSigned("cookie", config.secret, cookies(req.headers.cookie).get(name), session.id))
        return socket.destroy();
      touch(session);
      const tunnel = await sessions.tunnel(session, port);
      const headers = forwarded(req, port, name);
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (const [k, v] of Object.entries(headers))
        for (const value of Array.isArray(v) ? v : [v]) if (value !== undefined) lines.push(`${k}: ${value}`);
      tunnel.write(`${lines.join("\r\n")}\r\n\r\n`);
      if (head.length) tunnel.write(head);
      pipeline(socket, tunnel, socket, () => socket.destroy());
    })().catch(() => socket.destroy());
  });
  return server;
}
