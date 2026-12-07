/** Implements the source operations and field mappings declared by this connector. */
import { createReadStream } from "node:fs";
import { opendir, realpath, stat } from "node:fs/promises";
import { hostname } from "node:os";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { ConnectorError, type BrowseResult, type SettingValues } from "@academy/connector-protocol";
import {
  defineConnector,
  extensionOf,
  pathFilter,
  type Change,
  type Connector,
  type SourceContext,
} from "@academy/connector-sdk";
import manifest from "../manifest.json" with { type: "json" };
import { accessFromSids, systemAclReader, type AclReader } from "./acl";

/** Files whose permissions are read in one go. */
const ACL_BATCH = 200;

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  csv: "text/csv",
  html: "text/html",
  htm: "text/html",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  tif: "image/tiff",
  tiff: "image/tiff",
};

/** Files nobody means to share: Office lock files, thumbnails, folder settings. */
const NOISE = /^(~\$|\.|thumbs\.db$|desktop\.ini$|\.ds_store$)/i;

/** The shared folder as it really is (links resolved): every path is checked against it. */
async function rootOf(settings: SettingValues): Promise<string> {
  const root = String(settings.root ?? "").trim();
  if (!root) throw new ConnectorError("settings_invalid", "the shared folder (root) is not set");
  return realpath(resolve(root)).catch(() => {
    throw new ConnectorError("source_unreachable", `${root} isn't a folder this connector can reach`);
  });
}

const within = (base: string, path: string) => {
  const r = relative(base, path);
  return !r.startsWith("..") && !isAbsolute(r);
};

/** `/`-separated path inside the root, as ids and paths are kept. */
const toRel = (root: string, full: string) => relative(root, full).split(sep).join("/");

/**
 * Resolves a path inside the (real) root and refuses anything outside it, also through links: the
 * connector reads the shared folder and nothing else on the machine. Returns the real path.
 */
async function inside(root: string, rel: string): Promise<string> {
  const full = resolve(root, rel.replace(/^[\\/]+/, ""));
  if (!within(root, full)) throw new ConnectorError("path_outside_root", "that path lies outside the shared folder");
  const real = await realpath(full).catch(() => full);
  if (!within(root, real)) throw new ConnectorError("path_outside_root", "that path leads outside the shared folder");
  return real;
}

/** Where people open an item: under the path they know, else as the connector sees it. */
function linkFor(settings: SettingValues, root: string, rel: string): string {
  const prefix = String(settings.linkPrefix ?? "")
    .trim()
    .replace(/[\\/]+$/, "");
  if (!prefix) return resolve(root, rel);
  const windows = prefix.startsWith("\\\\") || /^[a-z]:/i.test(prefix);
  return `${prefix}${windows ? "\\" : "/"}${windows ? rel.split("/").join("\\") : rel}`;
}

async function* walk(dir: string, log: SourceContext["log"]): AsyncGenerator<string> {
  let handle;
  try {
    handle = await opendir(dir);
  } catch (err) {
    log.warn("a folder could not be read", { folder: dir, error: String(err) });
    return;
  }
  for await (const entry of handle) {
    if (NOISE.test(entry.name) || entry.isSymbolicLink()) continue;
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full, log);
    else if (entry.isFile()) yield full;
  }
}

export interface FileshareOptions {
  /** How permissions are read (tests); by default Get-Acl on Windows, getcifsacl on Linux, else none. */
  acls?: AclReader | null;
}

/** Searches the source's folder live by file name (every word of the query), at most 20,000 files. */
const queryFiles: NonNullable<Connector["query"]> = async (ctx, q, limit) => {
  const root = await rootOf(ctx.settings);
  const base = await inside(root, String(ctx.sourceSettings.path ?? ""));
  const keep = pathFilter(
    (ctx.sourceSettings.include as string[] | undefined) ?? [],
    (ctx.sourceSettings.exclude as string[] | undefined) ?? [],
  );
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = [];
  let seen = 0;
  for await (const full of walk(base, ctx.log)) {
    if (++seen > 20_000) break;
    const rel = relative(base, full).split(sep).join("/");
    if (!keep(rel) || !words.every((w) => rel.toLowerCase().includes(w))) continue;
    const s = await stat(full).catch(() => null);
    const id = toRel(root, full);
    hits.push({
      externalId: id,
      title: basename(full),
      path: `/${id}`,
      link: linkFor(ctx.settings, root, id),
      snippet: null,
      modifiedAt: s?.mtime.toISOString() ?? null,
    });
    if (hits.length >= limit) break;
  }
  return hits;
};

/**
 * The file share connector (ADR 0016): SMB/Windows shares, NFS and local folders, read where they
 * are. Where the machine can read NTFS permissions, each file's readers are reported (ADR 0020).
 */
export function createFileshare(opts: FileshareOptions = {}): Connector {
  let acls: Promise<AclReader | null> | null = opts.acls === undefined ? null : Promise.resolve(opts.acls);
  const aclReader = () => (acls ??= systemAclReader());
  return defineConnector({
    manifest,

    async test(settings) {
      const root = await rootOf(settings);
      const info = await stat(root).catch(() => null);
      if (!info?.isDirectory())
        throw new ConnectorError("source_unreachable", `${root} isn't a folder this connector can reach`);
      await (await opendir(root)).close().catch(() => {});
      return { account: `${hostname()}: ${root}` };
    },

    async browse(settings, _sourceSettings, _field, path): Promise<BrowseResult> {
      const root = await rootOf(settings);
      const dir = await inside(root, path ?? "");
      const entries: BrowseResult["entries"] = [];
      let handle;
      try {
        handle = await opendir(dir);
      } catch {
        throw new ConnectorError("source_unreachable", "that folder can't be read");
      }
      for await (const e of handle) {
        if (!e.isDirectory() || NOISE.test(e.name) || e.isSymbolicLink()) continue;
        entries.push({ name: e.name, path: toRel(root, resolve(dir, e.name)), kind: "folder", hasChildren: true });
        if (entries.length >= 500) break;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      return { path: path ?? null, entries };
    },

    async *changes(ctx): AsyncGenerator<Change, string | null, void> {
      const root = await rootOf(ctx.settings);
      const base = await inside(root, String(ctx.sourceSettings.path ?? ""));
      const info = await stat(base).catch(() => null);
      if (!info?.isDirectory())
        throw new ConnectorError("source_unreachable", `${base} isn't a folder this connector can reach`);
      const keep = pathFilter(
        (ctx.sourceSettings.include as string[] | undefined) ?? [],
        (ctx.sourceSettings.exclude as string[] | undefined) ?? [],
      );
      const reader = ctx.settings.readPermissions === false ? null : await aclReader();
      let batch: { full: string; size: number; mtime: Date; mtimeMs: number }[] = [];
      const flush = async function* (): AsyncGenerator<Change> {
        const sids = reader ? await reader.read(batch.map((b) => b.full)) : null;
        for (const f of batch) {
          const rel = toRel(root, f.full);
          const name = basename(f.full);
          const { access, restricted } = accessFromSids(sids?.get(f.full) ?? null);
          yield {
            type: "upsert",
            item: {
              externalId: rel,
              path: `/${rel}`,
              title: name,
              link: linkFor(ctx.settings, root, rel),
              mime: MIME[extensionOf(name)] ?? null,
              size: f.size,
              modifiedAt: f.mtime.toISOString(),
              etag: `${f.size}-${Math.round(f.mtimeMs)}`,
              restricted,
              // Without a way to read permissions here, the portal keeps what it knew (and the source's audience).
              ...(reader ? { access } : {}),
            },
          };
        }
        batch = [];
      };
      for await (const full of walk(base, ctx.log)) {
        if (!keep(relative(base, full).split(sep).join("/"))) continue;
        const s = await stat(full).catch(() => null);
        if (!s) continue;
        batch.push({ full, size: s.size, mtime: s.mtime, mtimeMs: s.mtimeMs });
        if (batch.length >= ACL_BATCH) yield* flush();
      }
      yield* flush();
      return null;
    },

    query: queryFiles,

    async read(ctx, externalId) {
      const root = await rootOf(ctx.settings);
      const full = await inside(root, externalId);
      const base = await inside(root, String(ctx.sourceSettings.path ?? ""));
      if (!within(base, full)) throw new ConnectorError("path_outside_root", "that file isn't in this source");
      const s = await stat(full).catch(() => null);
      if (!s?.isFile()) throw new ConnectorError("source_unreachable", "the file is gone");
      const name = basename(full);
      return { stream: createReadStream(full), name, mime: MIME[extensionOf(name)] ?? null, size: s.size };
    },
  });
}

export const fileshare = createFileshare();
