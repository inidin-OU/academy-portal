// An organisation's own portal domain at the edge: its nginx or Caddy site, and the check that it answers.
import { promises as fs } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { request } from "node:https";
import { isIP } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { PortalHostname } from "@academy/contracts";
import type { PortalEdge } from "./portal-provision.js";
import { debugIgnored, warnIgnored } from "../../logging/ignored.js";
const run = promisify(execFile);
const command = async (bin: string, args: string[]) => {
  return (await run(bin, args, { timeout: 150_000, maxBuffer: 128 * 1024 })).stdout;
};
const exists = async (p: string) =>
  fs.access(p).then(
    () => true,
    () => false,
  );
/**
 * An organisation's own portal domain: the web app, and the API under `/v1/` on the same domain
 * (ADR 0371). The web app then calls its own origin, so its session cookie is a first-party cookie
 * there too; on another site than the API it would be a third-party cookie, which browsers block.
 * TLS 1.3 with the post-quantum hybrid first, plain X25519 for clients without it (ADR 0610).
 */
export function nginxPortalConfig(host: string, cert: boolean, port = 3000, apiPort = 4000, hybrid = true) {
  PortalHostname.parse(host);
  const site = `server_name ${host};
    location /.well-known/acme-challenge/ { root /var/lib/academy/portal-acme; }
    location /v1/ { proxy_pass http://127.0.0.1:${apiPort}; proxy_set_header Host ${host}; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto $scheme; proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection "upgrade"; proxy_read_timeout 3600s; client_max_body_size 2048m; }
    location / { proxy_pass http://127.0.0.1:${port}; proxy_set_header Host ${host}; proxy_set_header X-Forwarded-Host ${host};
      proxy_set_header X-Forwarded-Proto $scheme; proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection "upgrade"; proxy_read_timeout 3600s; client_max_body_size 0; }`;
  return cert
    ? `server { listen 80; listen [::]:80; server_name ${host}; location /.well-known/acme-challenge/ { root /var/lib/academy/portal-acme; } location / { return 308 https://${host}$request_uri; } }
server { listen 443 ssl; listen [::]:443 ssl; ${site}
 ssl_certificate /etc/letsencrypt/live/${host}/fullchain.pem; ssl_certificate_key /etc/letsencrypt/live/${host}/privkey.pem;
 ssl_protocols TLSv1.3; ${hybrid ? "ssl_ecdh_curve X25519MLKEM768:X25519:secp256r1:secp384r1;" : "ssl_ecdh_curve X25519:secp256r1:secp384r1;"} }
`
    : `server { listen 80; listen [::]:80; ${site} }\n`;
}
/** The Caddy site of an organisation's own portal domain: TLS 1.3, the post-quantum hybrid first (ADR 0610). */
export function caddyPortalConfig(host: string, port = 3000, apiPort = 4000) {
  PortalHostname.parse(host);
  return `${host} {\n tls {\n  protocols tls1.3\n  curves x25519mlkem768 x25519 secp256r1 secp384r1\n }\n handle /v1/* {\n  reverse_proxy 127.0.0.1:${apiPort}\n }\n handle {\n  reverse_proxy 127.0.0.1:${port} {\n   header_up Host ${host}\n  }\n }\n}\n`;
}
/** Pinned public IP; no redirect or proxy; certificate must match the original hostname. */
export async function verifyPortalHttps(
  host: string,
  proof: string,
  addresses: string[],
  tls?: { port: number; ca: string },
) {
  for (const ip of addresses)
    await new Promise<void>((resolve, reject) => {
      const req = request(
        {
          hostname: host,
          port: tls?.port ?? 443,
          ca: tls?.ca,
          path: "/.well-known/academy-portal",
          method: "GET",
          servername: host,
          agent: false,
          family: isIP(ip),
          signal: AbortSignal.timeout(15_000),
          lookup: ((_h: string, o: { all?: boolean }, cb: (...args: unknown[]) => void) =>
            o.all ? cb(null, [{ address: ip, family: isIP(ip) }]) : cb(null, ip, isIP(ip))) as never,
          timeout: 15_000,
        },
        (res) => {
          let body = "";
          res.on("data", (chunk: Buffer) => {
            body += chunk.toString();
            if (body.length > 2048) req.destroy(new Error("oversize probe"));
          });
          res.on("end", () => {
            try {
              if (res.statusCode !== 200 || JSON.parse(body).proof !== proof) throw new Error("wrong portal");
              resolve();
            } catch (e) {
              reject(e);
            }
          });
        },
      );
      req.on("timeout", () => req.destroy(new Error("TLS probe timeout")));
      req.on("error", reject);
      req.end();
    });
}
/** Caddy obtains certificates in the background after reload. Keep the verified site
 * configured while issuance finishes, but never declare it ready without a valid probe. */
export async function waitForPortalHttps(check: () => Promise<void>, waitMs = 90_000, intervalMs = 3000) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      await check();
      return;
    } catch (e) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw e;
      await delay(Math.min(intervalMs, remaining));
    }
  }
}
/** Whether the system's OpenSSL, which nginx uses, knows the hybrid: 3.5 or newer ("OpenSSL 3.5.1 1 Jul 2025"). */
export function opensslHasHybrid(version: string): boolean {
  const [, major = 0, minor = 0] = (/^OpenSSL (\d+)\.(\d+)/.exec(version) ?? []).map(Number);
  return major > 3 || (major === 3 && minor >= 5);
}
/** `port`: where the web app listens locally (PORTAL_WEB_PORT); `apiPort`: the API's (PORT). */
export async function localPortalEdge(port = 3000, apiPort = 4000): Promise<PortalEdge> {
  const caddy = await exists("/etc/caddy/Caddyfile");
  const dir = caddy ? "/etc/caddy/academy-portals" : "/etc/nginx/conf.d";
  await fs.mkdir(dir, { recursive: true });
  const ext = caddy ? "caddy" : "conf";
  const path = (host: string) => dir + "/academy-portal-" + PortalHostname.parse(host) + "." + ext;
  const reload = async () => {
    if (caddy) {
      await command("caddy", ["validate", "--config", "/etc/caddy/Caddyfile"]);
      await command("systemctl", ["reload", "caddy"]);
    } else {
      await command("nginx", ["-t"]);
      await command("systemctl", ["reload", "nginx"]);
    }
  };
  const write = async (host: string, content: string) => {
    const file = path(host),
      old = await fs
        .readFile(file, "utf8")
        .catch(debugIgnored("organisation.edge-old", "a site file that isn't there yet has nothing to restore", null));
    if (old === content) return;
    const tmp = file + ".tmp";
    await fs.writeFile(tmp, content, { mode: 0o644 });
    await fs.rename(tmp, file);
    try {
      await reload();
    } catch (e) {
      if (old !== null) await fs.writeFile(file, old);
      else await fs.unlink(file);
      await reload().catch(
        warnIgnored("organisation.edge-reload", "the web server's reload after a restored site file failed"),
      );
      throw e;
    }
  };
  return {
    async provision(host, proof, addresses) {
      if (caddy) await write(host, caddyPortalConfig(host, port, apiPort));
      else {
        await fs.mkdir("/var/lib/academy/portal-acme", { recursive: true });
        const hybrid = opensslHasHybrid(
          await command("openssl", ["version"]).catch(
            debugIgnored(
              "portal-edge.openssl-version",
              "OpenSSL's version can't be read: the site is written without the hybrid groups",
              "",
            ),
          ),
        );
        let cert = await exists("/etc/letsencrypt/live/" + host + "/fullchain.pem");
        await write(host, nginxPortalConfig(host, cert, port, apiPort, hybrid));
        if (!cert) {
          await command("certbot", [
            "certonly",
            "--webroot",
            "-w",
            "/var/lib/academy/portal-acme",
            "--cert-name",
            host,
            "-d",
            host,
            "--non-interactive",
            "--agree-tos",
            "--register-unsafely-without-email",
            "--keep-until-expiring",
          ]);
          cert = true;
          await write(host, nginxPortalConfig(host, cert, port, apiPort, hybrid));
        }
      }
      const check = () => verifyPortalHttps(host, proof, addresses);
      if (caddy) await waitForPortalHttps(check);
      else await check();
    },
    async retain(hosts) {
      const allowed = new Set(hosts.map((h) => path(h)));
      let changed = false;
      for (const name of await fs.readdir(dir)) {
        if (!name.startsWith("academy-portal-") || !name.endsWith("." + ext)) continue;
        const host = name.slice(15, -(ext.length + 1));
        if (!PortalHostname.safeParse(host).success) continue;
        const file = dir + "/" + name;
        if (!allowed.has(file)) {
          await fs.unlink(file);
          changed = true;
        }
      }
      if (changed) await reload();
    },
  };
}
