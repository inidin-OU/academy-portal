import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, chown, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { connect, createServer, type Server, type Socket } from "node:net";
import { dirname, join } from "node:path";

/**
 * Certificates for single preview hosts (ADR 0186, addendum): with
 * PREVIEW_CERTIFICATES=single every project's preview host gets a certificate of its own over
 * HTTP-01, instead of one wildcard certificate.
 *
 * The API stays without rights (ADR 0265). A small root service, academy-preview-certs, holds
 * certbot for it on a socket of the API's group and does exactly one thing: get the certificate of
 * one host `p-<16 hex>.<preview domain>`, nothing else.
 * - certbot keeps it in /etc/letsencrypt, so certbot's own timer renews it.
 * - Its deploy hook (deploy/preview-cert-copy.sh) copies it to a folder nginx's workers can read.
 * - nginx picks the certificate per handshake by the host's name, so new hosts need no reload.
 *
 * Let's Encrypt allows 50 certificates a week for the whole registered domain, shared with every
 * other host of it. So:
 * - a project keeps one host for all its sessions;
 * - a certificate is asked for once and then only renewed;
 * - the service stops at its own weekly budget (PREVIEW_CERT_WEEKLY);
 * - after a refusal or a rate limit it waits before it asks for that host again.
 * Until a host's certificate is there, the lab gets "pending" or "failed"; the session runs on.
 */

/** A project's preview host in mode `single`: the same for all its sessions, not guessable. */
export const PROJECT_LABEL = /^p-[0-9a-f]{16}$/;
export const projectPreviewLabel = (secret: string, projectId: string) =>
  `p-${createHmac("sha256", secret).update(`preview-host:${projectId}`).digest("hex").slice(0, 16)}`;

export type CertificateState =
  | { state: "ready" }
  | { state: "pending" }
  | { state: "failed"; reason: "budget" | "rate_limited" | "refused" | "invalid"; retryAfter: string | null };

export interface CertGateOptions {
  socket: string;
  /** The API's group, which may connect (the socket is 0660 root:group). */
  gid?: number;
  /** The preview domain; only `p-<16 hex>.<domain>` is asked for. */
  domain: string;
  /** The certbot command (with arguments before `certonly`, for tests). */
  certbot: string | string[];
  /** Where certbot puts the HTTP-01 answers, served by nginx on port 80. */
  webroot: string;
  /** Where the deploy hook copies each host's certificate: <tls>/<host>/fullchain.pem. */
  tls: string;
  /** certbot's deploy hook. */
  hook: string;
  /** The service's own record: what was asked for when, and the waits. */
  state: string;
  email?: string | null;
  /** New certificates a week at most (Let's Encrypt's 50 are shared with every other host). */
  weekly: number;
  now?: () => number;
  log?: { info?(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };
}

interface Record_ {
  issued: { host: string; at: number }[];
  wait: Record<string, { until: number; reason: "rate_limited" | "refused" }>;
}

const WEEK = 7 * 24 * 3600_000;
const REFUSED_WAIT = 3600_000;
const RATE_LIMIT_WAIT = 24 * 3600_000;
const CERTBOT_TIMEOUT_MS = 5 * 60_000;
const MAX_LINE = 512;

async function readRecord(path: string): Promise<Record_> {
  try {
    const r = JSON.parse(await readFile(path, "utf8")) as Partial<Record_>;
    return {
      issued: Array.isArray(r.issued) ? r.issued : [],
      wait: r.wait && typeof r.wait === "object" ? r.wait : {},
    };
  } catch {
    return { issued: [], wait: {} };
  }
}

async function writeRecord(path: string, r: Record_): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.new`, JSON.stringify(r));
  await rename(`${path}.new`, path);
}

/** Runs certbot for one host; the exit code and the end of what it said. */
function certbot(opts: CertGateOptions, host: string): Promise<{ code: number | null; said: string }> {
  const [command, ...before] = typeof opts.certbot === "string" ? [opts.certbot] : opts.certbot;
  const args = [
    ...before,
    "certonly",
    "--webroot",
    "-w",
    opts.webroot,
    "-d",
    host,
    "--cert-name",
    host,
    "--non-interactive",
    "--agree-tos",
    "--keep-until-expiring",
    "--deploy-hook",
    opts.hook,
    ...(opts.email ? ["-m", opts.email] : []),
  ];
  return new Promise((done) => {
    const proc = spawn(command!, args, { stdio: ["ignore", "pipe", "pipe"] });
    let said = "";
    const keep = (c: Buffer) => (said = (said + c.toString()).slice(-4000));
    proc.stdout.on("data", keep);
    proc.stderr.on("data", keep);
    const timer = setTimeout(() => proc.kill("SIGKILL"), CERTBOT_TIMEOUT_MS);
    proc.on("error", (err) => {
      clearTimeout(timer);
      done({ code: null, said: err.message });
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      done({ code, said });
    });
  });
}

/** Starts the service (as root, from preview-certs-cli.ts). */
export async function startCertGate(opts: CertGateOptions): Promise<Server> {
  const now = opts.now ?? Date.now;
  const running = new Set<string>();
  // One certbot at a time: certbot itself takes a lock, and the budget is counted in order.
  let queue: Promise<unknown> = Promise.resolve();
  const ready = (host: string) =>
    existsSync(join(opts.tls, host, "fullchain.pem")) && existsSync(join(opts.tls, host, "privkey.pem"));

  const issue = (host: string) => {
    running.add(host);
    queue = queue.then(async () => {
      try {
        const r = await certbot(opts, host);
        const record = await readRecord(opts.state);
        if (r.code === 0 && ready(host)) {
          record.issued.push({ host, at: now() });
          delete record.wait[host];
          opts.log?.info?.({ host }, "preview certificate issued");
        } else {
          const limited = /too many (certificates|failed authorizations|new orders)|rate ?limit/i.test(r.said);
          record.wait[host] = {
            until: now() + (limited ? RATE_LIMIT_WAIT : REFUSED_WAIT),
            reason: limited ? "rate_limited" : "refused",
          };
          opts.log?.warn({ host, code: r.code, said: r.said.slice(-600) }, "preview certificate refused");
        }
        record.issued = record.issued.filter((i) => i.at > now() - WEEK);
        await writeRecord(opts.state, record);
      } finally {
        running.delete(host);
      }
    });
  };

  const answer = async (line: string): Promise<CertificateState> => {
    let label: unknown;
    try {
      label = (JSON.parse(line) as { label?: unknown }).label;
    } catch {
      label = undefined;
    }
    if (typeof label !== "string" || !PROJECT_LABEL.test(label))
      return { state: "failed", reason: "invalid", retryAfter: null };
    const host = `${label}.${opts.domain}`;
    if (ready(host)) return { state: "ready" };
    if (running.has(host)) return { state: "pending" };
    const record = await readRecord(opts.state);
    const wait = record.wait[host];
    if (wait && wait.until > now())
      return { state: "failed", reason: wait.reason, retryAfter: new Date(wait.until).toISOString() };
    const week = record.issued.filter((i) => i.at > now() - WEEK).sort((a, b) => a.at - b.at);
    const asked = running.size;
    if (week.length + asked >= opts.weekly) {
      const first = week[0]?.at ?? now();
      return { state: "failed", reason: "budget", retryAfter: new Date(first + WEEK).toISOString() };
    }
    issue(host);
    return { state: "pending" };
  };

  const server = createServer((socket: Socket) => {
    let line = "";
    socket.setTimeout(10_000, () => socket.destroy());
    socket.on("error", () => {});
    socket.on("data", (c: Buffer) => {
      line += c.toString("utf8");
      if (line.length > MAX_LINE) return void socket.destroy();
      const end = line.indexOf("\n");
      if (end < 0) return;
      socket.removeAllListeners("data");
      void answer(line.slice(0, end)).then(
        (r) => socket.end(JSON.stringify(r) + "\n"),
        (err: unknown) => {
          opts.log?.warn({ err: err instanceof Error ? err.message : err }, "preview certificate service failed");
          socket.end(JSON.stringify({ state: "failed", reason: "refused", retryAfter: null }) + "\n");
        },
      );
    });
  });
  if (process.platform !== "win32") await rm(opts.socket, { force: true });
  await new Promise<void>((done, failed) => server.once("error", failed).listen(opts.socket, () => done()));
  if (process.platform !== "win32") {
    await chmod(opts.socket, 0o660);
    if (opts.gid !== undefined) await chown(opts.socket, 0, opts.gid);
  }
  return Object.assign(server, { settled: () => queue });
}

/** Asks the service about a project's host (from the API). Unreachable: failed, nothing breaks. */
export function certificateFor(socketPath: string, label: string, timeoutMs = 5000): Promise<CertificateState> {
  return new Promise((done) => {
    const socket = connect({ path: socketPath });
    let data = "";
    const fail = () => {
      socket.destroy();
      done({ state: "failed", reason: "refused", retryAfter: null });
    };
    socket.setTimeout(timeoutMs, fail);
    socket.on("error", fail);
    socket.on("connect", () => socket.write(JSON.stringify({ label }) + "\n"));
    socket.on("data", (c: Buffer) => (data += c.toString("utf8")));
    socket.on("end", () => {
      try {
        done(JSON.parse(data.trim()) as CertificateState);
      } catch {
        fail();
      }
    });
  });
}
