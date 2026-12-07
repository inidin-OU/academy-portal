import { createHash } from "node:crypto";
import type { EnvCatalogView, EnvResolution, EnvSpec } from "@academy/contracts";
import { HttpError } from "../../errors.js";
import {
  currentCatalog,
  envBase,
  envBlock,
  type EnvBase,
  type EnvBlock,
  type EnvCatalog,
  type EnvService,
} from "./catalog.js";

/** Environment images are named by their hash: the same choice is the same image (ADR 0183). */
export const ENV_IMAGE_PREFIX = "academy-env";
export const envImage = (hash: string) => `${ENV_IMAGE_PREFIX}/${hash.slice(0, 16)}:latest`;

const bad = (code: string, message: string) => new HttpError(400, code, message);

export function catalogView(cat: EnvCatalog = currentCatalog()): EnvCatalogView {
  return {
    bases: cat.bases.map(({ from: _from, smoke: _smoke, services: _services, ...base }) => base),
    blocks: cat.blocks.map(({ recipe: _recipe, services: _services, smoke: _smoke, ...block }) => block),
    resources: Object.entries(cat.resources).map(([key, r]) => ({ key: key as keyof EnvCatalog["resources"], ...r })),
  };
}

/** Each block chosen is in the catalogue, works with the base and clashes with no other chosen. */
function checkBlocks(base: { key: string; title: string }, picked: Set<string>, cat: EnvCatalog): void {
  for (const key of picked) {
    const block = envBlock(key, cat);
    if (!block) throw bad("env_unknown_block", `there is no building block ${key}`);
    if (!block.bases.includes(base.key)) throw bad("env_block_base", `${block.title} doesn't work with ${base.title}`);
    const clash = block.conflicts.find((c) => picked.has(c));
    if (clash)
      throw bad("env_block_conflict", `${block.title} can't be combined with ${envBlock(clash, cat)?.title ?? clash}`);
  }
}

/**
 * The base an image builds on, as the version it is pinned to (ADR 0517): `academy-lab/<key>:latest`
 * becomes that key's versioned tag when there is one; anything else stays as it is.
 */
function pinned(ref: string, bases: ReadonlyMap<string, string>): string {
  const key = /^academy-lab\/([a-z0-9-]+):latest$/.exec(ref)?.[1];
  return (key && bases.get(key)) ?? ref;
}

/**
 * The session's services: the base's own first (the workplace app, ADR 0549), then the blocks'. A
 * development server or a service needs a session, and no two may take the same port.
 */
function servicesOf(
  spec: EnvSpec,
  base: EnvBase,
  blocks: EnvBlock[],
  preview: { kind: string; port?: number },
): EnvService[] {
  const services = [...(base.services ?? []), ...blocks.flatMap((b) => b.services ?? [])];
  if (spec.lifecycle === "batch" && (preview.kind === "web-dev" || services.length))
    throw bad("env_needs_session", "a development server or a database needs a session, not single runs");
  const ports = [...services.map((s) => s.port), ...(preview.port ? [preview.port] : [])];
  if (new Set(ports).size !== ports.length) throw bad("env_port_twice", "the preview's port is taken by a service");
  return services;
}

/**
 * Checks a choice and turns it into the environment's description (devcontainer.json with the
 * platform's block), the image's recipe and its hash. Blocks are applied in the catalogue's order,
 * so the order they were picked in doesn't change the image. `bases` (key → versioned tag, see
 * environments/bases.ts) pins the base and the relay to the versions running now; without it the
 * image builds on whatever a node runs (`:latest`), as before ADR 0517.
 */
export function resolveEnvironment(
  spec: EnvSpec,
  cat: EnvCatalog = currentCatalog(),
  bases: ReadonlyMap<string, string> = new Map(),
): EnvResolution {
  const base = envBase(spec.base, cat);
  if (!base) throw bad("env_unknown_base", `there is no base image ${spec.base}`);
  const picked = new Set(spec.blocks);
  if (picked.size !== spec.blocks.length) throw bad("env_block_twice", "a building block is chosen twice");
  const blocks = cat.blocks.filter((b) => picked.has(b.key));
  checkBlocks(base, picked, cat);
  const preview =
    spec.preview.kind === "web-http" || spec.preview.kind === "web-dev"
      ? { kind: spec.preview.kind, port: spec.preview.port ?? base.preview.port ?? 8080 }
      : { kind: spec.preview.kind };
  const services = servicesOf(spec, base, blocks, preview);

  const lines = [`FROM ${pinned(base.from, bases)}`];
  const seen = new Set<string>();
  for (const block of blocks) {
    for (const line of block.recipe[base.key] ?? block.recipe["*"] ?? []) {
      // Blocks that need the same package or tool (Composer for PHPUnit) install it once.
      if (seen.has(line)) continue;
      seen.add(line);
      lines.push(line);
    }
  }
  // The preview reaches the session's server through this, with no network (ADR 0186).
  lines.push(`COPY --from=${pinned("academy-lab/relay:latest", bases)} /relay /usr/local/bin/academy-relay`);
  lines.push("RUN mkdir -p /work /workspace && chmod 1777 /work /workspace");
  const dockerfile = `${lines.join("\n")}\n`;

  const resources = cat.resources[spec.resources];
  const memoryMb = resources.memoryMb + blocks.reduce((sum, b) => sum + b.memoryMb, 0);
  const places = Math.max(resources.places, Math.ceil(memoryMb / cat.resources.M.memoryMb));
  const academy = {
    base: base.key,
    language: base.language,
    blocks: blocks.map((b) => b.key),
    resources: spec.resources,
    cpus: resources.cpus,
    memoryMb,
    diskMb: resources.diskMb,
    places,
    lifecycle: spec.lifecycle,
    services,
    preview,
    actions: { ...base.actions, ...spec.actions },
    tests: spec.tests,
    editor: base.editor,
    // Only when on: environments without it keep their hash.
    ...(base.modelBridge ? { modelBridge: true } : {}),
  };
  const hash = createHash("sha256").update(dockerfile).update("\0").update(JSON.stringify(academy)).digest("hex");
  const image = envImage(hash);
  return {
    hash,
    image,
    dockerfile,
    memoryMb,
    places,
    smoke: [base.smoke, ...blocks.flatMap((b) => (b.smoke ? [b.smoke] : []))],
    devcontainer: { name: `${base.title} ${hash.slice(0, 8)}`, image, customizations: { academy } },
  };
}
