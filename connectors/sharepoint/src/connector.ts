import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import {
  ConnectorError,
  type BrowseResult,
  type DocumentAccess,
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

/** Graph application permissions that let the app read drives. */
const READ_ROLES = [
  "Sites.Selected",
  "Files.Read.All",
  "Sites.Read.All",
  "Files.ReadWrite.All",
  "Sites.ReadWrite.All",
  "Sites.FullControl.All",
];
const SELECT = "id,name,file,folder,deleted,size,lastModifiedDateTime,eTag,cTag,webUrl,parentReference";
/** Graph keeps a subscription on drive items for at most 42,300 minutes; renewed well before. */
const SUBSCRIPTION_DAYS = 29;
/** The name search's budget (the portal gives a live search 15 seconds) and how many items it looks at. */
const NAME_SEARCH_MS = 10_000;
const NAME_SEARCH_ITEMS = 20_000;

interface DriveItem {
  id: string;
  name?: string;
  file?: { mimeType?: string };
  folder?: { childCount?: number };
  deleted?: object;
  size?: number;
  lastModifiedDateTime?: string;
  eTag?: string;
  cTag?: string;
  webUrl?: string;
  parentReference?: { path?: string; driveId?: string };
}

interface Identity {
  id?: string;
  displayName?: string | null;
  email?: string | null;
  loginName?: string | null;
}

/** A Graph permission on a drive item: whom it is granted to, or a sharing link. */
interface GraphPermission {
  roles?: string[];
  inheritedFrom?: object;
  link?: { scope?: "anonymous" | "organization" | "users" | "existingAccess" };
  grantedToV2?: { user?: Identity; group?: Identity; siteUser?: Identity; siteGroup?: Identity };
  grantedToIdentitiesV2?: { user?: Identity; group?: Identity; siteUser?: Identity; siteGroup?: Identity }[];
}

/** "<drive id>:/Folder/Sub" → drive and folder ("" for the library's top). */
export function parseFolder(value: unknown): { driveId: string; path: string } {
  const m = /^([^:]+):(\/.*)?$/.exec(String(value ?? ""));
  if (!m) throw new ConnectorError("settings_invalid", "pick a document library");
  return { driveId: m[1]!, path: (m[2] ?? "").replace(/\/+$/, "") };
}

/** The source's file filters as one key: kept with the delta link, so a changed filter starts a full pass. */
export const filtersKey = (source: SettingValues) =>
  createHash("sha256")
    .update(
      JSON.stringify([(source.include as string[] | undefined) ?? [], (source.exclude as string[] | undefined) ?? []]),
    )
    .digest("hex")
    .slice(0, 16);

/** "/drive/root:/A/B" → "/A/B" */
const parentPath = (item: DriveItem) => decodeURIComponent(item.parentReference?.path?.replace(/^.*?root:/, "") ?? "");

/**
 * Files in the folder (and its subfolders) whose names hold every word of the query, for when
 * Graph refuses its search. Walks the folder breadth first, within a time budget and an item cap,
 * so a large library answers in time with what it found so far.
 */
async function byName(
  get: <T>(path: string) => Promise<T>,
  driveId: string,
  folder: string,
  q: string,
  want: number,
): Promise<DriveItem[]> {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const deadline = Date.now() + NAME_SEARCH_MS;
  const found: DriveItem[] = [];
  const queue: string[] = [
    folder ? `/drives/${driveId}/root:${encodeURI(folder)}:/children` : `/drives/${driveId}/root/children`,
  ];
  let seen = 0;
  while (queue.length && found.length < want && seen < NAME_SEARCH_ITEMS && Date.now() < deadline) {
    let url: string | undefined = `${queue.shift()!}?$select=${SELECT}&$top=500`;
    while (url && Date.now() < deadline) {
      const page: { value: DriveItem[]; "@odata.nextLink"?: string } = await get(url);
      for (const item of page.value) {
        seen++;
        if (item.folder) queue.push(`/drives/${driveId}/items/${item.id}/children`);
        else if (item.file && item.name && words.every((w) => item.name!.toLowerCase().includes(w))) found.push(item);
      }
      url = page["@odata.nextLink"];
    }
  }
  return found;
}

/**
 * Where the last run's delta link goes on, or null to start over: another library, folder or file
 * filter than last time. The delta link only brings what changed, so files a wider filter now takes
 * in would never come otherwise (a cursor from before the filters were kept starts over once).
 */
function resumeFrom(cursor: string | null, now: { driveId: string; folder: string; filters: string }): string | null {
  if (!cursor) return null;
  const saved = JSON.parse(cursor) as { driveId: string; folder: string; filters?: string; deltaLink: string };
  const same = saved.driveId === now.driveId && saved.folder === now.folder && saved.filters === now.filters;
  return same ? saved.deltaLink : null;
}

/**
 * Graph's drive search, or, where Graph refuses it (it is not open to apps with only Sites.Selected),
 * the files found by their names in the source's folder instead.
 */
async function searchDrive(
  get: <T>(path: string) => Promise<T>,
  driveId: string,
  folder: string,
  q: string,
  want: number,
): Promise<DriveItem[]> {
  const term = encodeURIComponent(q.replace(/'/g, "''"));
  try {
    const found: { value: DriveItem[] } = await get(
      `/drives/${driveId}/root/search(q='${term}')?$select=${SELECT}&$top=${Math.min(200, want)}`,
    );
    return found.value;
  } catch (err) {
    if (!(err instanceof ConnectorError) || err.code !== "source_denied") throw err;
    return byName(get, driveId, folder, q, want);
  }
}

export interface SharePointOptions {
  graphUrl?: string;
  loginUrl?: string;
  /** Run by the portal: public https only. */
  reach?: Reach;
}

/**
 * Which kept sign-in settings use. A new secret is a new sign-in; the administrator's Test always
 * signs in again, because a token holds the permissions granted when it was issued, and one from
 * before the admin consent would fail for up to an hour.
 */
const signInKey = (settings: SettingValues) =>
  `${String(settings.directoryId ?? "")}/${String(settings.clientId ?? "")}/${createHash("sha256")
    .update(String(settings.clientSecret ?? ""))
    .digest("hex")
    .slice(0, 16)}`;

/**
 * SharePoint document libraries and OneDrive folders through Microsoft Graph (ADR 0016), with the
 * organisation's own app registration (client credentials). Changes come from the drive's delta
 * query, so after the first run only what changed is fetched.
 */
export function createSharePoint(opts: SharePointOptions = {}): Connector {
  const graphUrl = (opts.graphUrl ?? "https://graph.microsoft.com").replace(/\/$/, "");
  const loginUrl = (opts.loginUrl ?? "https://login.microsoftonline.com").replace(/\/$/, "");
  const reach: Reach = opts.reach ?? { publicOnly: false };
  const tokens = new Map<string, { value: string; roles: string[]; expiresAt: number }>();

  /** The app's sign-in, kept until shortly before it expires (see signInKey); `fresh` signs in again. */
  async function token(settings: SettingValues, fresh = false) {
    const tenant = String(settings.directoryId ?? "");
    const client = String(settings.clientId ?? "");
    const key = signInKey(settings);
    const cached = fresh ? undefined : tokens.get(key);
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached;
    const res = await reachFetch(
      `${loginUrl}/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: client,
          client_secret: String(settings.clientSecret ?? ""),
          scope: `${graphUrl}/.default`,
        }),
        signal: AbortSignal.timeout(15_000),
      },
      reach,
    );
    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
    };
    if (!res.ok || !body.access_token) {
      throw new ConnectorError(
        "source_denied",
        `Microsoft sign-in failed: ${body.error_description?.split("\r\n")[0] ?? res.status}`,
      );
    }
    // The token says which application permissions the app has.
    const payload = JSON.parse(Buffer.from(body.access_token.split(".")[1] ?? "", "base64url").toString() || "{}") as {
      roles?: string[];
    };
    const t = {
      value: body.access_token,
      roles: payload.roles ?? [],
      expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
    };
    tokens.set(key, t);
    return t;
  }

  /** One Graph call: waits out throttling (Retry-After), turns refusals into connector errors. */
  async function graph(settings: SettingValues, pathOrUrl: string, init: RequestInit = {}): Promise<Response> {
    const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${graphUrl}/v1.0${pathOrUrl}`;
    for (let attempt = 1; ; attempt++) {
      const t = await token(settings);
      const res = await reachFetch(
        url,
        {
          ...init,
          headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${t.value}` },
          signal: AbortSignal.timeout(120_000),
        },
        reach,
      );
      if ((res.status === 429 || res.status === 503 || res.status === 504) && attempt < 6) {
        await sleep(Math.min(120, Number(res.headers.get("retry-after")) || 2 ** attempt) * 1000);
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        throw new ConnectorError(
          "source_denied",
          "Microsoft Graph refused access: grant the app read access to this site (Sites.Selected) or Files.Read.All",
        );
      }
      if (res.status === 404)
        throw new ConnectorError("source_unreachable", "not found in Microsoft 365 (site, library, folder or person)");
      return res;
    }
  }

  const json = async <T>(settings: SettingValues, path: string): Promise<T> => {
    const res = await graph(settings, path);
    if (!res.ok) throw new ConnectorError("source_unreachable", `Microsoft Graph answered ${res.status}`);
    return (await res.json()) as T;
  };

  async function drives(settings: SettingValues, source: SettingValues): Promise<{ id: string; name: string }[]> {
    if (source.siteUrl) {
      const u = new URL(String(source.siteUrl));
      const path = u.pathname.replace(/\/+$/, "");
      const site = await json<{ id: string }>(
        settings,
        path ? `/sites/${u.hostname}:${encodeURI(path)}` : `/sites/${u.hostname}`,
      );
      return (
        await json<{ value: { id: string; name: string }[] }>(settings, `/sites/${site.id}/drives?$select=id,name`)
      ).value;
    }
    if (source.user) {
      const drive = await json<{ id: string; name?: string }>(
        settings,
        `/users/${encodeURIComponent(String(source.user))}/drive?$select=id,name`,
      );
      return [{ id: drive.id, name: drive.name ?? "OneDrive" }];
    }
    throw new ConnectorError("settings_invalid", "give a SharePoint site or the person whose OneDrive is read");
  }

  /** Sensitivity label names (Purview), per directory; ids stand in when they can't be read. */
  const labelNames = new Map<string, Promise<Map<string, string>>>();
  const namesOf = (settings: SettingValues) => {
    const key = String(settings.directoryId ?? "");
    let names = labelNames.get(key);
    if (!names) {
      names = json<{ value?: { id: string; name?: string; displayName?: string }[] }>(
        settings,
        "/security/informationProtection/sensitivityLabels",
      )
        .then((r) => new Map((r.value ?? []).map((l) => [l.id, l.displayName ?? l.name ?? l.id])))
        .catch(() => new Map<string, string>());
      labelNames.set(key, names);
    }
    return names;
  };

  /**
   * Who may read an item (ADR 0020): the people and Entra groups it is shared with (inherited or its
   * own), everyone for links to the organisation, SharePoint site groups by name (administrators give
   * them to teams), and its sensitivity labels. Restricted: inheritance broken (nothing inherited).
   */
  async function permissionsOf(
    settings: SettingValues,
    driveId: string,
    itemId: string,
  ): Promise<{ restricted: boolean | null; access: DocumentAccess | null }> {
    const res = await graph(settings, `/drives/${driveId}/items/${itemId}/permissions`).catch(() => null);
    if (!res?.ok) return { restricted: null, access: null };
    const perms = ((await res.json()) as { value?: GraphPermission[] }).value ?? [];
    const readers = new Map<string, Principal>();
    const add = (p: Principal) => readers.set(`${p.kind}|${p.system}|${p.id}`, p);
    for (const perm of perms) {
      if (perm.link?.scope === "organization" || perm.link?.scope === "anonymous")
        add({ kind: "everyone", system: "org", id: "org" });
      for (const who of [perm.grantedToV2, ...(perm.grantedToIdentitiesV2 ?? [])]) {
        if (!who) continue;
        if (who.user?.id)
          add({
            kind: "user",
            system: "entra",
            id: who.user.id,
            name: who.user.displayName ?? undefined,
            email: who.user.email ?? undefined,
          });
        if (who.group?.id)
          add({
            kind: "group",
            system: "entra",
            id: who.group.id,
            name: who.group.displayName ?? undefined,
            email: who.group.email ?? undefined,
          });
        if (who.siteGroup)
          add({
            kind: "group",
            system: "sharepoint",
            id: who.siteGroup.loginName ?? who.siteGroup.displayName ?? String(who.siteGroup.id),
            name: who.siteGroup.displayName ?? undefined,
          });
        // Site users carry their sign-in name, e.g. "i:0#.f|membership|anna@example.com".
        const login = who.siteUser?.loginName?.split("|").pop();
        if (login?.includes("@"))
          add({ kind: "user", system: "email", id: login.toLowerCase(), name: who.siteUser?.displayName ?? undefined });
      }
    }
    const labels: DocumentAccess["labels"] = [];
    const extracted = await graph(settings, `/drives/${driveId}/items/${itemId}/extractSensitivityLabels`, {
      method: "POST",
    }).catch(() => null);
    if (extracted?.ok) {
      const found = ((await extracted.json()) as { labels?: { sensitivityLabelId?: string }[] }).labels ?? [];
      const names = await namesOf(settings);
      for (const l of found)
        if (l.sensitivityLabelId)
          labels.push({
            system: "purview",
            id: l.sensitivityLabelId,
            name: names.get(l.sensitivityLabelId) ?? l.sensitivityLabelId,
          });
    }
    if (!readers.size) {
      // Permissions without anyone the portal can match: unknown, and held for review rather than opened.
      return { restricted: perms.length > 0 ? true : null, access: null };
    }
    return { restricted: !perms.some((p) => p.inheritedFrom), access: { readers: [...readers.values()], labels } };
  }

  return defineConnector({
    manifest,

    async test(settings) {
      const t = await token(settings, true);
      const granted = t.roles.filter((r) => READ_ROLES.includes(r));
      if (!granted.length)
        throw new ConnectorError(
          "source_denied",
          "the app has no Microsoft Graph permission to read files (Sites.Selected or Files.Read.All)",
        );
      return { account: `${String(settings.directoryId)} · ${granted.join(", ")}` };
    },

    async browse(settings, sourceSettings, _field, path): Promise<BrowseResult> {
      if (!path) {
        const list = await drives(settings, sourceSettings);
        return {
          path: null,
          entries: list.map((d) => ({ name: d.name, path: `${d.id}:`, kind: "container", hasChildren: true })),
        };
      }
      const { driveId, path: folder } = parseFolder(path);
      const at = folder ? `/drives/${driveId}/root:${encodeURI(folder)}:/children` : `/drives/${driveId}/root/children`;
      const items = (await json<{ value: DriveItem[] }>(settings, `${at}?$select=id,name,folder&$top=500`)).value;
      return {
        path,
        entries: items
          .filter((i) => i.folder)
          .map((i) => ({
            name: i.name ?? i.id,
            path: `${driveId}:${folder}/${i.name}`,
            kind: "folder" as const,
            hasChildren: (i.folder?.childCount ?? 0) > 0,
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    },

    async *changes(ctx: SourceContext, cursor): AsyncGenerator<Change, string | null, void> {
      const { driveId, path: folder } = parseFolder(ctx.sourceSettings.folder);
      const keep = pathFilter(
        (ctx.sourceSettings.include as string[] | undefined) ?? [],
        (ctx.sourceSettings.exclude as string[] | undefined) ?? [],
      );
      const filters = filtersKey(ctx.sourceSettings);
      let url = resumeFrom(cursor, { driveId, folder, filters }) ?? `/drives/${driveId}/root/delta?$select=${SELECT}`;
      for (;;) {
        const res = await graph(ctx.settings, url);
        if (res.status === 410 && url !== `/drives/${driveId}/root/delta?$select=${SELECT}`) {
          // The delta link expired: Graph wants a full pass again.
          url = `/drives/${driveId}/root/delta?$select=${SELECT}`;
          continue;
        }
        if (!res.ok) throw new ConnectorError("source_unreachable", `Microsoft Graph answered ${res.status}`);
        const page = (await res.json()) as {
          value: DriveItem[];
          "@odata.nextLink"?: string;
          "@odata.deltaLink"?: string;
        };
        for (const item of page.value) {
          if (item.deleted) {
            yield { type: "delete", externalId: item.id };
            continue;
          }
          if (!item.file || !item.name) continue;
          const full = `${parentPath(item)}/${item.name}`;
          const inFolder = !folder || full.toLowerCase().startsWith(`${folder.toLowerCase()}/`);
          // Moved out of the folder or now left out by a pattern: gone from the source's point of view.
          if (!inFolder || !keep(full.slice(folder.length + 1))) {
            yield { type: "delete", externalId: item.id };
            continue;
          }
          yield {
            type: "upsert",
            item: {
              externalId: item.id,
              path: full,
              title: item.name,
              link: item.webUrl ?? null,
              mime: item.file.mimeType ?? null,
              size: item.size ?? null,
              modifiedAt: item.lastModifiedDateTime ?? null,
              etag: item.cTag ?? item.eTag ?? item.lastModifiedDateTime ?? item.id,
              ...(await permissionsOf(ctx.settings, driveId, item.id)),
            },
          };
        }
        if (page["@odata.nextLink"]) url = page["@odata.nextLink"];
        else return JSON.stringify({ driveId, folder, filters, deltaLink: page["@odata.deltaLink"] ?? url });
      }
    },

    /**
     * Change notifications for the library (Graph subscription on its root): Graph posts to the portal
     * on every change, and the portal syncs the source right away. Renewed in place while it exists.
     */
    async subscribe(ctx, { url, clientState, current }) {
      const { driveId } = parseFolder(ctx.sourceSettings.folder);
      const expiresAt = new Date(Date.now() + SUBSCRIPTION_DAYS * 86_400_000).toISOString();
      const send = (path: string, method: "POST" | "PATCH", body: unknown) =>
        graph(ctx.settings, path, {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      if (current) {
        const renewed = await send(`/subscriptions/${encodeURIComponent(current.id)}`, "PATCH", {
          expirationDateTime: expiresAt,
        }).catch(() => null);
        if (renewed?.ok) return { id: current.id, expiresAt };
      }
      const res = await send("/subscriptions", "POST", {
        changeType: "updated",
        notificationUrl: url,
        resource: `/drives/${driveId}/root`,
        expirationDateTime: expiresAt,
        clientState,
      });
      if (!res.ok)
        throw new ConnectorError(
          "source_unreachable",
          `Microsoft Graph refused the change subscription (${res.status})`,
        );
      const sub = (await res.json()) as { id: string; expirationDateTime: string };
      return { id: sub.id, expiresAt: new Date(sub.expirationDateTime).toISOString() };
    },

    /** Searches the library live (Graph drive search), kept to the source's folder and patterns. */
    async query(ctx, q, limit) {
      const { driveId, path: folder } = parseFolder(ctx.sourceSettings.folder);
      const keep = pathFilter(
        (ctx.sourceSettings.include as string[] | undefined) ?? [],
        (ctx.sourceSettings.exclude as string[] | undefined) ?? [],
      );
      const found = await searchDrive((path) => json(ctx.settings, path), driveId, folder, q, limit * 4);
      return found
        .filter((i) => i.file && i.name)
        .map((i) => ({ item: i, full: `${parentPath(i)}/${i.name}` }))
        .filter(
          ({ full }) =>
            (!folder || full.toLowerCase().startsWith(`${folder.toLowerCase()}/`)) &&
            keep(full.slice(folder.length + 1)),
        )
        .slice(0, limit)
        .map(({ item, full }) => ({
          externalId: item.id,
          title: item.name!,
          path: full,
          link: item.webUrl ?? null,
          snippet: null,
          modifiedAt: item.lastModifiedDateTime ?? null,
        }));
    },

    async read(ctx, externalId) {
      const { driveId } = parseFolder(ctx.sourceSettings.folder);
      const meta = await json<DriveItem>(
        ctx.settings,
        `/drives/${driveId}/items/${encodeURIComponent(externalId)}?$select=name,size,file`,
      );
      // Graph answers with a redirect to a pre-authorised download address (followed without our token).
      const res = await graph(ctx.settings, `/drives/${driveId}/items/${encodeURIComponent(externalId)}/content`);
      if (!res.ok || !res.body)
        throw new ConnectorError("source_unreachable", `the file could not be downloaded (${res.status})`);
      return {
        stream: Readable.fromWeb(res.body as never),
        name: meta.name ?? externalId,
        mime: meta.file?.mimeType ?? null,
        size: meta.size ?? null,
      };
    },
  });
}

export const sharepoint = createSharePoint();
