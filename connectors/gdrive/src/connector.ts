import { createSign } from "node:crypto";
import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import {
  ConnectorError,
  type BrowseResult,
  type ContentEnvelope,
  type DocumentAccess,
  type DocumentMeta,
  type Principal,
  type SettingValues,
} from "@academy/connector-protocol";
import {
  defineConnector,
  pathFilter,
  reachFetch,
  type Change,
  type Connector,
  type Reach,
  type SourceContext,
} from "@academy/connector-sdk";
import manifest from "../manifest.json" with { type: "json" };

const SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const FOLDER = "application/vnd.google-apps.folder";
const FILE_FIELDS = "id,name,mimeType,modifiedTime,version,md5Checksum,size,webViewLink,parents,trashed";
/** Google's own formats, exported as text the portal reads directly. */
const EXPORTS: Record<string, { mime: string; as: "markdown" | "text" | "csv" }> = {
  "application/vnd.google-apps.document": { mime: "text/markdown", as: "markdown" },
  "application/vnd.google-apps.presentation": { mime: "text/plain", as: "text" },
  "application/vnd.google-apps.spreadsheet": { mime: "text/csv", as: "csv" },
};
/** Originals of Google's formats, for viewing. */
const PDF = "application/pdf";
/** Rows of a sheet turned into a Markdown table, at most. */
const MAX_ROWS = 500;

interface DriveFile {
  id: string;
  name?: string;
  mimeType?: string;
  modifiedTime?: string;
  version?: string;
  md5Checksum?: string;
  size?: string;
  webViewLink?: string;
  parents?: string[];
  trashed?: boolean;
}

interface Cursor {
  drive: string;
  folder: string;
  pageToken: string;
}

/** "<drive>:<folder id>": `my` for My Drive, else a shared drive's id; `root` for the drive's top. */
export function parseFolder(value: unknown): { drive: string; folder: string } {
  const m = /^([^:]+):(.+)$/.exec(String(value ?? ""));
  if (!m) throw new ConnectorError("settings_invalid", "pick a drive and folder");
  return { drive: m[1]!, folder: m[2]! };
}

/** A service account key's parts (the JSON Google offers for download). */
function keyOf(settings: SettingValues): { email: string; privateKey: string; tokenUri: string } {
  try {
    const key = JSON.parse(String(settings.serviceAccountKey ?? "")) as {
      client_email?: string;
      private_key?: string;
      token_uri?: string;
    };
    if (!key.client_email || !key.private_key) throw new Error("incomplete");
    return {
      email: key.client_email,
      privateKey: key.private_key,
      tokenUri: key.token_uri ?? "https://oauth2.googleapis.com/token",
    };
  } catch {
    throw new ConnectorError(
      "settings_invalid",
      "the service account key isn't the JSON key Google offers for download",
    );
  }
}

/** A CSV export as a Markdown table (quoted fields, commas and quotes in them). */
export function csvToMarkdown(csv: string): string {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i]!;
    if (quoted) {
      if (ch === '"' && csv[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && csv[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (rows.length > MAX_ROWS) break;
    } else cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell]);
  const kept = rows.filter((r) => r.some((c) => c.trim()));
  if (!kept.length) return "";
  const width = Math.max(...kept.map((r) => r.length));
  const line = (r: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => (r[i] ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ")).join(" | ")} |`;
  return [line(kept[0]!), `|${" --- |".repeat(width)}`, ...kept.slice(1).map(line)].join("\n");
}

export interface DriveOptions {
  apiUrl?: string;
  /** Run by the portal: public https only. */
  reach?: Reach;
}

/**
 * Google Drive (My Drive and shared drives) through the Drive API v3 (ADR 0019), as a service
 * account acting for one Workspace account (domain-wide delegation, read-only). Changes come from
 * the Changes API, so after the first run only what changed is fetched. Google Docs, Slides and
 * Sheets are exported as text; other files go to the portal's reader.
 */
export function createDrive(opts: DriveOptions = {}): Connector {
  const apiUrl = (opts.apiUrl ?? "https://www.googleapis.com").replace(/\/$/, "");
  const reach: Reach = opts.reach ?? { publicOnly: false };
  const tokens = new Map<string, { value: string; expiresAt: number }>();

  async function token(settings: SettingValues): Promise<string> {
    const key = keyOf(settings);
    const subject = String(settings.subject ?? "");
    const cacheKey = `${key.email}/${subject}`;
    const cached = tokens.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.value;
    const now = Math.floor(Date.now() / 1000);
    const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: key.email, sub: subject, scope: SCOPE, aud: key.tokenUri, iat: now, exp: now + 3600 })}`;
    let signature: string;
    try {
      signature = createSign("RSA-SHA256").update(unsigned).sign(key.privateKey, "base64url");
    } catch {
      throw new ConnectorError("settings_invalid", "the service account key's private key can't be read");
    }
    const res = await reachFetch(
      key.tokenUri,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion: `${unsigned}.${signature}`,
        }),
        signal: AbortSignal.timeout(15_000),
      },
      reach,
    );
    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !body.access_token) {
      // unauthorized_client: the delegation for the scope is missing in the Admin console.
      throw new ConnectorError(
        "source_denied",
        `Google sign-in failed: ${body.error_description ?? body.error ?? res.status}`,
      );
    }
    tokens.set(cacheKey, { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 });
    return body.access_token;
  }

  /** One Drive API call: waits out rate limits, turns refusals into connector errors. */
  async function drive(settings: SettingValues, path: string, params: Record<string, string> = {}): Promise<Response> {
    const url = `${apiUrl}/drive/v3${path}${Object.keys(params).length ? `?${new URLSearchParams(params)}` : ""}`;
    for (let attempt = 1; ; attempt++) {
      const res = await reachFetch(
        url,
        { headers: { authorization: `Bearer ${await token(settings)}` }, signal: AbortSignal.timeout(120_000) },
        reach,
      );
      const limited =
        res.status === 429 ||
        res.status === 503 ||
        (res.status === 403 && /rateLimitExceeded|userRateLimitExceeded/.test(await res.clone().text()));
      if (limited && attempt < 6) {
        await sleep(Math.min(64, Number(res.headers.get("retry-after")) || 2 ** attempt) * 1000);
        continue;
      }
      if (res.status === 401 || res.status === 403)
        throw new ConnectorError(
          "source_denied",
          "Google Drive refused access: check the delegation and that the account can open this drive",
        );
      if (res.status === 404)
        throw new ConnectorError("source_unreachable", "not found in Google Drive (drive, folder or file)");
      return res;
    }
  }

  const json = async <T>(settings: SettingValues, path: string, params: Record<string, string> = {}): Promise<T> => {
    const res = await drive(settings, path, params);
    if (!res.ok) throw new ConnectorError("source_unreachable", `Google Drive answered ${res.status}`);
    return (await res.json()) as T;
  };

  /** Lists a drive's files matching `q`, all pages. */
  async function* list(
    settings: SettingValues,
    driveId: string,
    q: string,
    fields = FILE_FIELDS,
  ): AsyncGenerator<DriveFile> {
    let pageToken = "";
    do {
      const page = await json<{ files: DriveFile[]; nextPageToken?: string }>(settings, "/files", {
        q,
        fields: `nextPageToken,files(${fields})`,
        pageSize: "1000",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
        ...(driveId === "my" ? { corpora: "user" } : { corpora: "drive", driveId }),
        ...(pageToken ? { pageToken } : {}),
      });
      yield* page.files;
      pageToken = page.nextPageToken ?? "";
    } while (pageToken);
  }

  /** The folder's real id ("root" of a shared drive is the drive itself). */
  const folderId = async (settings: SettingValues, drive: string, folder: string) =>
    folder !== "root"
      ? folder
      : drive === "my"
        ? (await json<{ id: string }>(settings, "/files/root", { fields: "id" })).id
        : drive;

  const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

  const meta = (f: DriveFile, path: string) => ({
    externalId: f.id,
    path,
    title: f.name ?? f.id,
    link: f.webViewLink ?? null,
    mime: f.mimeType ?? null,
    size: f.size ? Number(f.size) : null,
    modifiedAt: f.modifiedTime ?? null,
    etag: f.version ?? f.md5Checksum ?? f.modifiedTime ?? f.id,
  });

  /**
   * Who may read a file (ADR 0020): people and groups by address, a whole domain, or anyone with
   * the link; and its Drive labels. Restricted: shared with neither a domain nor anyone. Permissions
   * that can't be read leave what the portal knew, and hold a new file for review.
   */
  async function accessOf(
    settings: SettingValues,
    fileId: string,
  ): Promise<{ restricted: boolean; access?: DocumentAccess }> {
    const res = await drive(settings, `/files/${encodeURIComponent(fileId)}/permissions`, {
      fields: "permissions(type,emailAddress,domain,displayName,deleted)",
      supportsAllDrives: "true",
      pageSize: "100",
    }).catch(() => null);
    if (!res?.ok) return { restricted: true };
    const perms =
      (
        (await res.json()) as {
          permissions?: {
            type: string;
            emailAddress?: string;
            domain?: string;
            displayName?: string;
            deleted?: boolean;
          }[];
        }
      ).permissions ?? [];
    const readers: Principal[] = [];
    for (const perm of perms) {
      if (perm.deleted) continue;
      const name = perm.displayName ?? undefined;
      if (perm.type === "anyone") readers.push({ kind: "everyone", system: "org", id: "org" });
      else if (perm.type === "domain" && perm.domain)
        readers.push({ kind: "group", system: "domain", id: perm.domain.toLowerCase(), name });
      else if (perm.type === "group" && perm.emailAddress)
        readers.push({ kind: "group", system: "google", id: perm.emailAddress.toLowerCase(), name });
      else if (perm.type === "user" && perm.emailAddress)
        readers.push({ kind: "user", system: "email", id: perm.emailAddress.toLowerCase(), name });
    }
    if (!readers.length) return { restricted: true };
    const labels: DocumentAccess["labels"] = [];
    const listed = await drive(settings, `/files/${encodeURIComponent(fileId)}/listLabels`).catch(() => null);
    if (listed?.ok)
      for (const l of ((await listed.json()) as { labels?: { id: string }[] }).labels ?? [])
        labels.push({ system: "drive_label", id: l.id, name: l.id });
    return {
      restricted: !readers.some((r) => r.kind === "everyone" || r.system === "domain"),
      access: { readers, labels },
    };
  }

  /** Files Drive can't hand out as content (forms, shortcuts, sites, …) are left out. */
  const readable = (f: DriveFile) =>
    f.mimeType !== FOLDER && (!f.mimeType?.startsWith("application/vnd.google-apps.") || f.mimeType in EXPORTS);

  return defineConnector({
    manifest,

    async test(settings) {
      const about = await json<{ user?: { emailAddress?: string } }>(settings, "/about", {
        fields: "user(emailAddress)",
      });
      return { account: `${about.user?.emailAddress ?? String(settings.subject)} · ${keyOf(settings).email}` };
    },

    async browse(settings, _sourceSettings, _field, path): Promise<BrowseResult> {
      if (!path) {
        const shared = await json<{ drives?: { id: string; name: string }[] }>(settings, "/drives", {
          pageSize: "100",
          fields: "drives(id,name)",
        });
        return {
          path: null,
          entries: [
            { name: "My Drive", path: "my:root", kind: "container", hasChildren: true },
            ...(shared.drives ?? []).map((d) => ({
              name: d.name,
              path: `${d.id}:root`,
              kind: "container" as const,
              hasChildren: true,
            })),
          ],
        };
      }
      const { drive: d, folder } = parseFolder(path);
      const parent = await folderId(settings, d, folder);
      const entries: BrowseResult["entries"] = [];
      for await (const f of list(
        settings,
        d,
        `'${escape(parent)}' in parents and mimeType = '${FOLDER}' and trashed = false`,
        "id,name",
      )) {
        entries.push({ name: f.name ?? f.id, path: `${d}:${f.id}`, kind: "folder", hasChildren: true });
      }
      return { path, entries: entries.sort((a, b) => a.name.localeCompare(b.name)) };
    },

    async *changes(ctx: SourceContext, cursor): AsyncGenerator<Change, string | null, void> {
      const { drive: d, folder } = parseFolder(ctx.sourceSettings.folder);
      const settings = ctx.settings;
      const keep = pathFilter(
        (ctx.sourceSettings.include as string[] | undefined) ?? [],
        (ctx.sourceSettings.exclude as string[] | undefined) ?? [],
      );
      const top = await folderId(settings, d, folder);
      const saved = cursor ? (JSON.parse(cursor) as Cursor) : null;
      const driveParams: Record<string, string> = d === "my" ? {} : { driveId: d };

      // Where each folder sits below the chosen one: "" for the folder itself, null outside it.
      const folders = new Map<string, string | null>([[top, ""]]);
      const pathOf = async (parentId: string | undefined, depth = 0): Promise<string | null> => {
        if (!parentId || depth > 50) return null;
        if (folders.has(parentId)) return folders.get(parentId)!;
        const f = await json<DriveFile>(settings, `/files/${encodeURIComponent(parentId)}`, {
          fields: "id,name,parents",
          supportsAllDrives: "true",
        }).catch(() => null);
        const above = f ? await pathOf(f.parents?.[0], depth + 1) : null;
        const at = above === null ? null : `${above}/${f!.name ?? parentId}`;
        folders.set(parentId, at);
        return at;
      };

      if (!saved || saved.drive !== d || saved.folder !== folder) {
        // First run (or another folder): everything below the folder; changes count from before the walk.
        const { startPageToken } = await json<{ startPageToken: string }>(settings, "/changes/startPageToken", {
          supportsAllDrives: "true",
          ...driveParams,
        });
        const queue: { id: string; path: string }[] = [{ id: top, path: "" }];
        while (queue.length) {
          const { id, path } = queue.shift()!;
          for await (const f of list(settings, d, `'${escape(id)}' in parents and trashed = false`)) {
            const full = `${path}/${f.name ?? f.id}`;
            if (f.mimeType === FOLDER) {
              folders.set(f.id, full);
              queue.push({ id: f.id, path: full });
            } else if (readable(f) && keep(full.slice(1))) {
              yield { type: "upsert", item: { ...meta(f, full), ...(await accessOf(settings, f.id)) } };
            }
          }
        }
        return JSON.stringify({ drive: d, folder, pageToken: startPageToken } satisfies Cursor);
      }

      let pageToken = saved.pageToken;
      for (;;) {
        const page = await json<{
          changes: { fileId: string; removed?: boolean; file?: DriveFile }[];
          nextPageToken?: string;
          newStartPageToken?: string;
        }>(settings, "/changes", {
          pageToken,
          pageSize: "1000",
          fields: `nextPageToken,newStartPageToken,changes(fileId,removed,file(${FILE_FIELDS}))`,
          supportsAllDrives: "true",
          includeItemsFromAllDrives: "true",
          ...driveParams,
        });
        for (const c of page.changes) {
          const f = c.file;
          if (c.removed || !f || f.trashed) {
            yield { type: "delete", externalId: c.fileId };
            continue;
          }
          if (f.mimeType === FOLDER) {
            folders.delete(f.id);
            continue;
          }
          const parent = await pathOf(f.parents?.[0]);
          const full = parent === null ? null : `${parent}/${f.name ?? f.id}`;
          // Moved out of the folder, or now left out by a pattern: gone from the source's point of view.
          if (full === null || !readable(f) || !keep(full.slice(1))) {
            yield { type: "delete", externalId: f.id };
            continue;
          }
          yield { type: "upsert", item: { ...meta(f, full), ...(await accessOf(settings, f.id)) } };
        }
        if (page.nextPageToken) pageToken = page.nextPageToken;
        else
          return JSON.stringify({ drive: d, folder, pageToken: page.newStartPageToken ?? pageToken } satisfies Cursor);
      }
    },

    /** Google's own formats as text: Docs as Markdown, Slides as text, Sheets as a table. */
    async describe(ctx: SourceContext, item: DocumentMeta): Promise<ContentEnvelope | null> {
      const exp = item.mime ? EXPORTS[item.mime] : undefined;
      if (!exp) return null;
      const res = await drive(ctx.settings, `/files/${encodeURIComponent(item.externalId)}/export`, {
        mimeType: exp.mime,
      });
      if (!res.ok)
        throw new ConnectorError("source_unreachable", `Google Drive couldn't export "${item.title}" (${res.status})`);
      const text = await res.text();
      const markdown =
        exp.as === "markdown"
          ? text
          : exp.as === "csv"
            ? `# ${item.title}\n\n${csvToMarkdown(text)}`
            : `# ${item.title}\n\n${text}`;
      return { type: "document", version: 1, markdown: markdown.slice(0, 5_000_000) };
    },

    /** Searches the drive live (fullText contains), kept to the source's folder and patterns. */
    async query(ctx, q, limit) {
      const { drive: d, folder } = parseFolder(ctx.sourceSettings.folder);
      const settings = ctx.settings;
      const keep = pathFilter(
        (ctx.sourceSettings.include as string[] | undefined) ?? [],
        (ctx.sourceSettings.exclude as string[] | undefined) ?? [],
      );
      const top = await folderId(settings, d, folder);
      const folders = new Map<string, string | null>([[top, ""]]);
      const pathOf = async (parentId: string | undefined, depth = 0): Promise<string | null> => {
        if (!parentId || depth > 50) return null;
        if (folders.has(parentId)) return folders.get(parentId)!;
        const f = await json<DriveFile>(settings, `/files/${encodeURIComponent(parentId)}`, {
          fields: "id,name,parents",
          supportsAllDrives: "true",
        }).catch(() => null);
        const above = f ? await pathOf(f.parents?.[0], depth + 1) : null;
        const at = above === null ? null : `${above}/${f!.name ?? parentId}`;
        folders.set(parentId, at);
        return at;
      };
      const hits = [];
      for await (const f of list(
        settings,
        d,
        `fullText contains '${escape(q)}' and trashed = false and mimeType != '${FOLDER}'`,
      )) {
        if (!readable(f)) continue;
        const parent = await pathOf(f.parents?.[0]);
        const full = parent === null ? null : `${parent}/${f.name ?? f.id}`;
        if (full === null || !keep(full.slice(1))) continue;
        hits.push({
          externalId: f.id,
          title: f.name ?? f.id,
          path: full,
          link: f.webViewLink ?? null,
          snippet: null,
          modifiedAt: f.modifiedTime ?? null,
        });
        if (hits.length >= limit) break;
      }
      return hits;
    },

    async read(ctx, externalId) {
      const f = await json<DriveFile>(ctx.settings, `/files/${encodeURIComponent(externalId)}`, {
        fields: "name,mimeType,size",
        supportsAllDrives: "true",
      });
      // Google's own formats have no file: their PDF stands in for the original.
      const own = f.mimeType?.startsWith("application/vnd.google-apps.");
      const res = own
        ? await drive(ctx.settings, `/files/${encodeURIComponent(externalId)}/export`, { mimeType: PDF })
        : await drive(ctx.settings, `/files/${encodeURIComponent(externalId)}`, {
            alt: "media",
            supportsAllDrives: "true",
          });
      if (!res.ok || !res.body)
        throw new ConnectorError("source_unreachable", `the file could not be downloaded (${res.status})`);
      return {
        stream: Readable.fromWeb(res.body as never),
        name: own ? `${f.name ?? externalId}.pdf` : (f.name ?? externalId),
        mime: own ? PDF : (f.mimeType ?? null),
        size: own ? null : f.size ? Number(f.size) : null,
      };
    },
  });
}

export const gdrive = createDrive();
