#!/usr/bin/env node
// Post-quantum TLS everywhere (portal ADR 0610): TLS 1.3 with the hybrid X25519MLKEM768.
//
//   node scripts/tls-check.mjs        check (part of `pnpm lint`, so CI runs it)
//
// It fails when
// - code outside packages/pq-tls sets a TLS version or key-exchange group itself (minVersion,
//   maxVersion, ecdhCurve, Node's TLS defaults, a "TLSv1.2"), instead of ownPeerTls / thirdPartyTls /
//   postgresTls from @academy/pq-tls;
// - a source file opens TLS with options of its own (tls.connect, an https.Agent, ldapts' tlsOptions,
//   nodemailer, a CA or certificate check) without taking them from @academy/pq-tls;
// - an entry point of the API, the relay or a connector process doesn't set the process's defaults
//   first (pq-tls-boot / applyPqTlsDefaults), so a library's own connections would keep Node's;
// - an nginx or Caddy template that serves TLS (deploy/, the custom-domain edge in portal-edge.ts)
//   lacks TLS 1.3 only and the hybrid groups, or still names TLSv1.2.
// Tests are left out: their servers may speak anything.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
const read = (f) => readFileSync(join(root, f), "utf8");
const problems = [];

/** Source files that run in production: the apps', packages' and connectors' src, without tests. */
const sources = tracked.filter(
  (f) =>
    /^(?:apps\/(?:api|relay|connector-host)|packages\/[^/]+|connectors\/[^/]+)\/src\/.*\.(?:ts|mts|js|mjs)$/.test(f) &&
    !/\.test\.|\/test\/|^packages\/pq-tls\//.test(f),
);

/** Setting a version or a group by hand. */
const HAND_SET = [
  /\b(?:minVersion|maxVersion|ecdhCurve)\s*:/,
  /\bDEFAULT_(?:MIN|MAX)_VERSION\b|\bDEFAULT_ECDH_CURVE\b/,
  /["'`]TLSv1(?:\.[012])?["'`]/,
  /\bsecureProtocol\s*:/,
];
/** Opening TLS with options of its own. */
const OPENS_TLS = [
  /\btls\.connect\(/,
  /\bnew https\.Agent\(/,
  /\btlsOptions\b/,
  /\bnodemailer\.createTransport\(/,
  /\brejectUnauthorized\s*:/,
  /\bcreateSecureContext\(/,
];
/** Server-side TLS (a server's own settings, not an outgoing connection): only these files. */
const SERVERS = new Set([]);
const PQ_IMPORT = /from ["']@academy\/pq-tls["']/;

for (const f of sources) {
  const text = read(f);
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (/^\s*(?:\/\/|\*)/.test(line)) return;
    if (HAND_SET.some((re) => re.test(line)))
      problems.push(`${f}:${i + 1}: TLS version or group set by hand; use @academy/pq-tls`);
  });
  if (SERVERS.has(f) || PQ_IMPORT.test(text)) continue;
  for (const re of OPENS_TLS)
    if (re.test(text)) {
      problems.push(`${f}: opens TLS (${re.source}) without @academy/pq-tls's options`);
      break;
    }
}

// Entry points: the process's defaults are set before anything connects.
const apiEntries = [...read("apps/api/tsup.config.ts").matchAll(/"(src\/[^"]+\.ts)"/g)]
  .map((m) => `apps/api/${m[1]}`)
  // The table reader reads one local file and opens no connection (ADR 0473).
  .filter((f) => !f.endsWith("/reader-cli.ts"));
for (const f of apiEntries)
  if (
    !/^import "[./]+(?:commons\/)?pq-tls-boot\.js";$/m.test(read(f)) &&
    !/import "\.\/commons\/pq-tls-boot\.js"/.test(read(f))
  )
    problems.push(`${f}: an entry point of the API without import "…/commons/pq-tls-boot.js"`);
for (const f of ["apps/relay/src/main.ts", "apps/connector-host/src/main.ts", "packages/connector-sdk/src/run.ts"])
  if (!/applyPqTlsDefaults\(/.test(read(f))) problems.push(`${f}: an entry point without applyPqTlsDefaults()`);

// The edge: nginx and Caddy that serve TLS.
const NGINX_PROTOCOLS = /^\s*ssl_protocols TLSv1\.3;/m;
// Our own peers' door (lab nodes) may leave the fallbacks out; the public edges keep the NIST curves for
// callers that offer nothing else (Microsoft's services, webhooks).
const NGINX_GROUPS = /^\s*ssl_ecdh_curve X25519MLKEM768(?::X25519:secp256r1:secp384r1)?;/m;
const nginx = tracked.filter((f) => /^deploy\/.*nginx[^/]*\.conf(?:\.template)?$/.test(f));
// The http context's file (deploy/edge-tls.sh installs it) covers the sites certbot makes TLS later.
for (const f of nginx) {
  const text = read(f);
  if (f !== "deploy/nginx-tls.conf" && !/\blisten\b[^;\n]*\bssl\b|\bssl_certificate\b/.test(text)) continue;
  if (!NGINX_PROTOCOLS.test(text)) problems.push(`${f}: serves TLS without "ssl_protocols TLSv1.3;"`);
  if (!NGINX_GROUPS.test(text))
    problems.push(`${f}: serves TLS without "ssl_ecdh_curve X25519MLKEM768:X25519:secp256r1:secp384r1;"`);
}
// The catch-all is nginx's default server on 443: the handshake starts with its settings.
const catchAll = read("deploy/nginx-catch-all.sh");
if (
  !catchAll.includes("ssl_protocols TLSv1.3;") ||
  !catchAll.includes("ssl_ecdh_curve X25519MLKEM768:X25519:secp256r1:secp384r1;")
)
  problems.push("deploy/nginx-catch-all.sh: the default server without TLS 1.3 and the hybrid");
const edge = read("apps/api/src/modules/organisation/portal-edge.ts");
if (!/ssl_protocols TLSv1\.3;/.test(edge) || !/ssl_ecdh_curve X25519MLKEM768:X25519:secp256r1:secp384r1;/.test(edge))
  problems.push(
    "apps/api/src/modules/organisation/portal-edge.ts: the custom-domain edge without TLS 1.3 and the hybrid",
  );
for (const f of [...nginx, "apps/api/src/modules/organisation/portal-edge.ts"])
  if (/^\s*ssl_protocols[^;\n]*TLSv1(?:\.[012])?\b(?!\.)/m.test(read(f).replace(/TLSv1\.3/g, "")))
    problems.push(`${f}: still allows a TLS version below 1.3`);
for (const f of tracked.filter((f) => /(?:^|\/)Caddyfile[^/]*$/.test(f))) {
  const text = read(f);
  if (!/^\s*protocols tls1\.3\s*$/m.test(text)) problems.push(`${f}: without "protocols tls1.3"`);
  if (!/^\s*curves x25519mlkem768 x25519 secp256r1 secp384r1\s*$/m.test(text))
    problems.push(`${f}: without "curves x25519mlkem768 x25519 secp256r1 secp384r1"`);
  // Each site (a block at the top that isn't the global options or a snippet) imports the snippet.
  for (const m of text.matchAll(/^([^\s#(][^\n]*?)\s*\{\n([\s\S]*?)^\}/gm))
    if (m[1] && !/^\s*import pq_tls\s*$/m.test(m[2])) problems.push(`${f}: the site ${m[1]} without "import pq_tls"`);
}
// The update warns about an OpenSSL older than 3.5 and installs the http context's file.
const updateMain = read("deploy/update/main.sh");
if (!updateMain.includes('edge_tls "$dir"')) problems.push("deploy/update/main.sh: edge_tls isn't run");
if (!/^\s*openssl_pq_check\s*$/m.test(updateMain))
  problems.push("deploy/update/main.sh: the update doesn't say when the OpenSSL is older than 3.5");

if (problems.length) {
  console.error(`TLS check (ADR 0610): ${problems.length} place(s)\n${problems.map((p) => `  ${p}`).join("\n")}`);
  process.exit(1);
}
console.log(
  `TLS check: ${sources.length} source files, ${nginx.length} nginx templates, the edge: TLS 1.3 with the hybrid`,
);
