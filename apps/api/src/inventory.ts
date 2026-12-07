import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * What this release installed on this server (the console's ADR 0012, step S2 of the plan "Images und
 * Sicherheitswache"): the production npm packages of the release and the components the update put here by
 * their own pins. Reported to the console after each successful update (inventory-cli.ts); the console's
 * security watch checks them against the known advisories. Only names and versions.
 */

export interface InventoryItem {
  kind: "package" | "component";
  /** npm, PyPI, … for a package; the component's own name space (node, gvisor, …) otherwise. */
  ecosystem: string;
  name: string;
  version: string;
}

const isLink = (p: string) => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return true;
  }
};
const readJson = (p: string): { name?: unknown; version?: unknown } | null => {
  try {
    return JSON.parse(readFileSync(p, "utf8")) as { name?: unknown; version?: unknown };
  } catch {
    return null;
  }
};
const readText = (p: string) => {
  try {
    return readFileSync(p, "utf8");
  } catch {
    return null;
  }
};

/**
 * The npm packages a pnpm install put into `<root>/node_modules/.pnpm`: in each store entry, the package
 * itself is the one folder that is not a link (its dependencies are links beside it). The workspace's own
 * packages are not in the store. Each name and version once, sorted. The same as the console's.
 */
export function npmPackages(root: string): InventoryItem[] {
  const store = join(root, "node_modules", ".pnpm");
  let entries: string[];
  try {
    entries = readdirSync(store);
  } catch {
    return [];
  }
  const seen = new Map<string, InventoryItem>();
  const take = (dir: string) => {
    if (isLink(dir)) return;
    const pkg = readJson(join(dir, "package.json"));
    if (typeof pkg?.name !== "string" || typeof pkg.version !== "string") return;
    seen.set(`${pkg.name}@${pkg.version}`, { kind: "package", ecosystem: "npm", name: pkg.name, version: pkg.version });
  };
  for (const entry of entries) {
    const modules = join(store, entry, "node_modules");
    let names: string[];
    try {
      names = readdirSync(modules);
    } catch {
      continue;
    }
    for (const name of names) {
      const dir = join(modules, name);
      if (!name.startsWith("@")) take(dir);
      else if (!isLink(dir)) for (const inner of readdirSync(dir)) take(join(dir, inner));
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

/** `name==version` lines of a pip requirements file (hash lines and comments left out), as PyPI packages. */
export function pipPackages(text: string | null): InventoryItem[] {
  if (!text) return [];
  const out: InventoryItem[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?==([^\s;\\]+)/.exec(line.trim());
    if (m) out.push({ kind: "package", ecosystem: "PyPI", name: m[1]!.toLowerCase(), version: m[2]! });
  }
  return out;
}

export interface Host {
  /** The release's root (holds deploy/ and the pins). */
  release: string;
  /** The API's settings the update gives the CLI. */
  env: Record<string, string | undefined>;
  exists: (path: string) => boolean;
  read: (path: string) => string | null;
}

/**
 * The components this update put on this server, decided as the update decides them: the Node that runs
 * the API, gVisor (the Git area's), LiveKit (where /etc/academy/livekit.yaml is), OpenBao (deploy/kms.conf
 * says KMS=openbao), and the Python packages of the document reader and the names finder where they are
 * switched on.
 */
export function components(host: Host, nodeVersion = process.versions.node): InventoryItem[] {
  /** The first match's group of a pin file in the release, or null. */
  const pin = (release: string, file: string, re: RegExp) => re.exec(host.read(join(release, file)) ?? "")?.[1] ?? null;
  const out: InventoryItem[] = [{ kind: "component", ecosystem: "node", name: "node", version: nodeVersion }];
  const add = (name: string, version: string | null) => {
    if (version) out.push({ kind: "component", ecosystem: name, name, version });
  };
  add("gvisor", host.read("/usr/local/bin/gvisor/.release")?.trim() || null);
  if (host.exists("/etc/academy/livekit.yaml"))
    add("livekit", pin(host.release, "deploy/install-livekit.sh", /^VERSION=["']?([0-9][^"'\s]*)/m));
  if (/^\s*KMS=["']?openbao/m.test(host.read(join(host.release, "deploy/kms.conf")) ?? ""))
    add("openbao", pin(host.release, "deploy/install-openbao.sh", /openbao\/openbao:v?([0-9][^@"'\s]*)/));
  if (host.env.DOCLING_URL) {
    add("docling-serve", pin(host.release, "deploy/install-docling.sh", /^VERSION=["']?([0-9][^"'\s]*)/m));
    out.push(...pipPackages(host.read(join(host.release, "deploy/docling-requirements.txt"))));
  }
  if (host.env.NAMES_URL) out.push(...pipPackages(host.read(join(host.release, "deploy/names-requirements.txt"))));
  return out;
}

/** The real host. */
export const thisHost = (release: string): Host => ({
  release,
  env: process.env,
  exists: existsSync,
  read: readText,
});
