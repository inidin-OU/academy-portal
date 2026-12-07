#!/usr/bin/env node
// The versions the installers, the deploy and the CI pin, checked against upstream: a newer patch or
// security release, a release line out of support, an image tag rebuilt since its digest was frozen
// (every image:tag@sha256 in the workflows, deploy/, infra/ and the release image, on any registry),
// a newer patch of a frozen image's line, or known high or critical advisories (OSV). Run by hand before a
// release (or .gitea/workflows/pins.yml, started by hand); exits 1 when something needs a bump. Not here: the pnpm/Node of the CI's
// own tooling.
// A pin is raised only to a release (or rebuild) at least a week old, so a newer one counts only from
// its eighth day: before that its line says "waits" with the day it is due, and the run stays green.
// Advisories against the pinned version, Node security releases and a line out of support count at
// once, and so does a newer release whose date the source doesn't give.
//   node scripts/check-pins.mjs
import { readdirSync, readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const match = (f, re) => {
  const m = re.exec(read(f));
  if (!m) throw new Error(`${f}: no match for ${re}`);
  return m[1];
};
const get = async (url) => {
  const r = await fetch(url, { headers: { "user-agent": "academy-pin-check" } });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
};
const osv = async (ecosystem, name, version) => {
  const r = await fetch("https://api.osv.dev/v1/query", {
    method: "POST",
    body: JSON.stringify({ package: { ecosystem, name }, version }),
  });
  const vulns = (await r.json()).vulns ?? [];
  return vulns
    .filter((v) => /"(HIGH|CRITICAL)"/.test(JSON.stringify(v)))
    .map((v) => (v.aliases ?? []).find((a) => a.startsWith("CVE")) ?? v.id);
};
const githubLatest = async (repo) =>
  (await get(`https://api.github.com/repos/${repo}/releases/latest`)).tag_name.replace(/^v/, "");
const newer = (a, b) => {
  const x = a.split(".").map(Number),
    y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((y[i] ?? 0) !== (x[i] ?? 0)) return (y[i] ?? 0) > (x[i] ?? 0);
  return false;
};

const rows = [];
// A problem is a text (it counts at once) or { text, since }: a newer release or build that appeared on
// `since`, which counts once it is a week old (the rule for raising a pin).
const add = (name, pinned, latest, problems) => rows.push({ name, pinned, latest, problems });
const WEEK = 7 * 86400000;
const due = (p) => typeof p === "string" || !(Date.parse(p.since) > Date.now() - WEEK);
const dueDay = (p) => new Date(Date.parse(p.since) + WEEK).toISOString().slice(0, 10);
const newerSince = (text, since) => ({ text, since });
const githubPublished = async (repo, tag) =>
  (await get(`https://api.github.com/repos/${repo}/releases/tags/${tag}`)).published_at;
const npmTime = async (name, version) =>
  (await get(`https://registry.npmjs.org/${name.replace("/", "%2f")}`)).time?.[version];
const pypiTime = async (name, version) =>
  (await get(`https://pypi.org/pypi/${name}/${version}/json`)).urls?.[0]?.upload_time_iso_8601;

const checks = {
  async pnpm() {
    const pinned = match("package.json", /"packageManager": "pnpm@([\d.]+)"/);
    const tags = (await get("https://registry.npmjs.org/pnpm"))["dist-tags"];
    const line = tags[`latest-${pinned.split(".")[0]}`] ?? tags.latest;
    const cves = await osv("npm", "pnpm", pinned);
    add("pnpm", pinned, line, [
      ...(newer(pinned, line) ? [newerSince(`newer ${line}`, await npmTime("pnpm", line))] : []),
      ...cves,
    ]);
  },
  async node() {
    // The tested Node that install.sh lays out on a new server (deploy/node-release.env, ADR 0565); a bump
    // (owner's go) is versions.json, .nvmrc and scripts/pin-node.sh <version> in one pull request.
    const pinned = match("deploy/node-release.env", /^NODE_VERSION=([\d.]+)$/m);
    const all = await get("https://nodejs.org/dist/index.json");
    const line = all.filter((r) => r.version.startsWith(`v${pinned.split(".")[0]}.`));
    const latest = line[0].version.slice(1);
    const security = line
      .filter((r) => r.security && newer(pinned, r.version.slice(1)))
      .map((r) => `security release ${r.version} (scripts/pin-node.sh)`);
    add("Node (tested, installed once)", pinned, latest, security);
  },
  async gvisor() {
    // A fixed release with its archives' SHA-512 in the installer (the lab node's repository has the same
    // deploy/install-gvisor.sh: bump both); the newest dated one upstream.
    const pinned = match("deploy/install-gvisor.sh", /^gvisor_release=([\d.]+)$/m);
    const listing = await get(
      "https://storage.googleapis.com/storage/v1/b/gvisor/o?prefix=releases/release/2&delimiter=/&fields=prefixes",
    );
    const releases = (listing.prefixes ?? [])
      .map((p) => p.split("/")[2])
      .filter((r) => /^\d{8}\.\d+$/.test(r))
      .sort();
    const latest = releases.at(-1) ?? pinned;
    const age =
      (Date.parse(`${latest.slice(0, 4)}-${latest.slice(4, 6)}-${latest.slice(6, 8)}`) -
        Date.parse(`${pinned.slice(0, 4)}-${pinned.slice(4, 6)}-${pinned.slice(6, 8)}`)) /
      86400000;
    // gVisor releases weekly; a pin more than a month behind misses its fixes.
    add(
      "gVisor (lab sandbox)",
      pinned,
      latest,
      age > 31
        ? [`${Math.round(age)} days behind ${latest}: new SHA-512 from releases/release/${latest}/<arch>/*.sha512`]
        : [],
    );
  },
  async livekit() {
    const pinned = match("deploy/install-livekit.sh", /VERSION=([\d.]+)/);
    const latest = (await get("https://api.github.com/repos/livekit/livekit/releases/latest")).tag_name.replace(
      /^v/,
      "",
    );
    add(
      "LiveKit",
      pinned,
      latest,
      newer(pinned, latest)
        ? [newerSince(`newer ${latest}`, await githubPublished("livekit/livekit", `v${latest}`))]
        : [],
    );
  },
  async powershell() {
    const pinned = match("infra/lab-images/powershell/Dockerfile", /ARG PWSH=([\d.]+)/);
    const releases = await get("https://api.github.com/repos/PowerShell/PowerShell/releases?per_page=40");
    const minor = pinned.split(".").slice(0, 2).join(".");
    const sameLine = releases.filter((r) => !r.prerelease && r.tag_name.startsWith(`v${minor}.`));
    const latest = sameLine[0]?.tag_name.slice(1) ?? pinned;
    add(
      "PowerShell (lab)",
      pinned,
      latest,
      newer(pinned, latest)
        ? [newerSince(`newer ${latest} (security fixes ship as patch releases)`, sameLine[0].published_at)]
        : [],
    );
  },
  async go() {
    const tag = match("infra/lab-images/go/Dockerfile", /FROM golang:([\d.]+)/);
    const supported = (await get("https://go.dev/dl/?mode=json")).map((r) =>
      r.version.replace(/^go/, "").split(".").slice(0, 2).join("."),
    );
    add(
      "Go (lab image)",
      tag,
      supported[0],
      supported.includes(tag) ? [] : [`go ${tag} is out of support (${[...new Set(supported)].join(", ")})`],
    );
  },
  async caddy() {
    const tag = match("deploy/docker/compose.yml", /image: caddy:([\d.]+)/);
    const latest = (await get("https://api.github.com/repos/caddyserver/caddy/releases/latest")).tag_name.replace(
      /^v/,
      "",
    );
    const problems =
      latest.startsWith(`${tag}.`) || latest === tag
        ? []
        : [newerSince(`newer line ${latest}`, await githubPublished("caddyserver/caddy", `v${latest}`))];
    add("Caddy (Docker)", tag, latest, problems);
  },

  // Every image fixed by its digest (image:tag@sha256:…) in what reaches CI or a server:
  // the tag now names another build (often a base rebuilt with security fixes), or the same line has
  // a newer patch release. Raise a pin only to a release at least a week old.
  async digests() {
    const pins = new Map();
    for (const file of filesUnder([".gitea/workflows", ".github/workflows", "deploy", "infra", "scripts/release"])) {
      for (const m of read(file).matchAll(
        /([a-z0-9][a-z0-9._-]*(?:\/[a-z0-9._-]+)*):([\w][\w.-]*)@sha256:([0-9a-f]{64})/g,
      )) {
        const key = `${m[1]}:${m[2]}@${m[3]}`;
        if (!pins.has(key)) pins.set(key, { image: m[1], tag: m[2], digest: `sha256:${m[3]}`, files: [] });
        pins.get(key).files.push(file);
      }
    }
    for (const pin of pins.values()) {
      const name = `${pin.image}:${pin.tag} (${[...new Set(pin.files)].join(", ")})`;
      try {
        const reg = registryOf(pin.image);
        const now = await manifestDigest(reg, pin.tag);
        const problems =
          now === pin.digest
            ? []
            : [newerSince(`the tag now names ${now.slice(0, 19)}…`, await imageCreated(reg, now))];
        const patch = await newerPatch(reg, pin.tag);
        if (patch) problems.push(newerSince(`newer ${patch}`, await imageCreated(reg, patch)));
        add(name, pin.digest.slice(0, 19), now.slice(0, 19), problems);
      } catch (err) {
        add(name, pin.digest.slice(0, 19), "?", [`check failed: ${err.message}`]);
      }
    }
  },
  async openbao() {
    const pinned = match("deploy/install-openbao.sh", /openbao\/openbao:([\d.]+)@/);
    const latest = await githubLatest("openbao/openbao");
    add(
      "OpenBao (KMS)",
      pinned,
      latest,
      newer(pinned, latest)
        ? [newerSince(`newer ${latest}`, await githubPublished("openbao/openbao", `v${latest}`))]
        : [],
    );
  },
  async c2paNode() {
    const pinned = match("apps/api/package.json", /"@contentauth\/c2pa-node": "\^?([\d.]+)"/);
    const latest = (await get("https://registry.npmjs.org/@contentauth%2fc2pa-node"))["dist-tags"].latest;
    add("c2pa-node", pinned, latest, [
      ...(newer(pinned, latest)
        ? [newerSince(`newer ${latest}`, await npmTime("@contentauth/c2pa-node", latest))]
        : []),
      ...(await osv("npm", "@contentauth/c2pa-node", pinned)),
    ]);
  },
  async docling() {
    const pinned = match("deploy/install-docling.sh", /VERSION=([\d.]+)/);
    const latest = (await get("https://pypi.org/pypi/docling-serve/json")).info.version;
    add(
      "docling-serve",
      pinned,
      latest,
      newer(pinned, latest) ? [newerSince(`newer ${latest}`, await pypiTime("docling-serve", latest))] : [],
    );
  },
};

// Text files under these folders (relative to the repository).
function filesUnder(dirs) {
  const out = [];
  const walk = (rel) => {
    for (const e of readdirSync(new URL(`../${rel}`, import.meta.url), { withFileTypes: true })) {
      const p = `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (e.name !== "node_modules") walk(p);
      } else if (/\.(ya?ml|sh|mjs|js|json|env|conf)$|Dockerfile$|\.Dockerfile$|^[^.]+$/.test(e.name)) out.push(p);
    }
  };
  for (const d of dirs) walk(d);
  return out;
}

// Where an image lives: docker.io (library/ for official images) or the host its name starts with.
function registryOf(image) {
  const first = image.split("/")[0];
  if (image.includes("/") && /[.:]/.test(first)) return { host: first, repo: image.slice(first.length + 1) };
  return { host: "registry-1.docker.io", repo: image.includes("/") ? image : `library/${image}` };
}

const tokens = new Map();
async function registryGet(reg, path, init = {}) {
  const url = `https://${reg.host}/v2/${reg.repo}/${path}`;
  const headers = { "user-agent": "academy-pin-check", ...init.headers };
  if (tokens.has(reg.host + reg.repo)) headers.authorization = `Bearer ${tokens.get(reg.host + reg.repo)}`;
  let r = await fetch(url, { ...init, headers });
  if (r.status === 401) {
    const challenge = r.headers.get("www-authenticate") ?? "";
    const realm = /realm="([^"]+)"/.exec(challenge)?.[1];
    if (!realm) throw new Error(`${reg.host}: 401 without a token realm`);
    const service = /service="([^"]+)"/.exec(challenge)?.[1];
    const q = new URLSearchParams({ scope: `repository:${reg.repo}:pull`, ...(service ? { service } : {}) });
    const t = await get(`${realm}?${q}`);
    tokens.set(reg.host + reg.repo, t.token ?? t.access_token);
    headers.authorization = `Bearer ${tokens.get(reg.host + reg.repo)}`;
    r = await fetch(url, { ...init, headers });
  }
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
}

async function manifestDigest(reg, tag) {
  const accept = [
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.v2+json",
  ].join(", ");
  const r = await registryGet(reg, `manifests/${tag}`, { method: "HEAD", headers: { accept } });
  const d = r.headers.get("docker-content-digest");
  if (!d) throw new Error(`${reg.host}/${reg.repo}:${tag}: no digest in the answer`);
  return d;
}

// When an image (a tag or a digest) was built: the `created` of its linux/amd64 config (or of the
// first platform's). Undefined when the registry doesn't say; the change then counts at once.
async function imageCreated(reg, ref) {
  const accept = [
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.v2+json",
  ].join(", ");
  try {
    let m = await (await registryGet(reg, `manifests/${ref}`, { headers: { accept } })).json();
    if (m.manifests) {
      const platforms = m.manifests.filter((x) => x.platform && x.platform.os !== "unknown");
      const one =
        platforms.find((x) => x.platform.os === "linux" && x.platform.architecture === "amd64") ?? platforms[0];
      m = await (await registryGet(reg, `manifests/${one.digest}`, { headers: { accept } })).json();
    }
    const created = (await (await registryGet(reg, `blobs/${m.config.digest}`)).json()).created;
    // Reproducible builds may say 1970, which tells nothing about when the build appeared.
    return Date.parse(created) > Date.parse("2000-01-01") ? created : undefined;
  } catch {
    return undefined;
  }
}

// A tag like 17.11-alpine, 1.2.3 or v1.2.3-suffix: the highest last number of the same line (the
// numbers before it, the prefix and the suffix the same), when newer. Two numbers count as a line
// and its patch only from major 10 on (PostgreSQL 17.11 → 17.12); below that the second number is
// a feature line (python 3.12, php 8.4, alpine 3.22), which a pin keeps on purpose.
async function newerPatch(reg, tag) {
  const parse = (t) => {
    const m = /^(v?)(\d+(?:\.\d+)+)(.*)$/.exec(t);
    if (!m) return null;
    const n = m[2].split(".");
    return {
      line: `${m[1]}${n.slice(0, -1).join(".")}|${m[3]}`,
      last: Number(n.at(-1)),
      parts: n.length,
      major: Number(n[0]),
    };
  };
  const want = parse(tag);
  if (!want || (want.parts === 2 && want.major < 10)) return null;
  let best = want.last,
    name = null,
    path = "tags/list?n=1000";
  for (let page = 0; page < 60 && path; page++) {
    const r = await registryGet(reg, path);
    for (const t of (await r.json()).tags ?? []) {
      const x = parse(t);
      if (x && x.line === want.line && x.last > best) {
        best = x.last;
        name = t;
      }
    }
    const next = /<\/v2\/[^>]+\/(tags\/list\?[^>]+)>/.exec(r.headers.get("link") ?? "");
    path = next ? next[1] : null;
  }
  return name;
}

let failed = 0;
for (const [name, check] of Object.entries(checks)) {
  try {
    await check();
  } catch (err) {
    add(name, "?", "?", [`check failed: ${err.message}`]);
  }
}
let waiting = 0;
for (const r of rows) {
  const now = r.problems.filter(due);
  const later = r.problems.filter((p) => !due(p));
  if (now.length) failed++;
  else if (later.length) waiting++;
  const texts = [
    ...now.map((p) => (typeof p === "string" ? p : `${p.text}${p.since ? ` (since ${p.since.slice(0, 10)})` : ""}`)),
    ...later.map((p) => `${p.text}: waits, a week old on ${dueDay(p)}`),
  ];
  const flag = now.length ? "!!" : later.length ? ".." : "ok";
  console.log(`${flag} ${r.name}: ${r.pinned} (upstream ${r.latest})${texts.length ? ` — ${texts.join("; ")}` : ""}`);
}
const waits = waiting ? ` ${waiting} with a newer one not a week old yet.` : "";
console.log(failed ? `\n${failed} pin(s) to look at.${waits}` : `\nEvery pin is current.${waits}`);
process.exit(failed ? 1 : 0);
