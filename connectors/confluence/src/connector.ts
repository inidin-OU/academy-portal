import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import TurndownService from "turndown";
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

const PAGE_SIZE = 100;
const RESTRICTIONS = "restrictions.read.restrictions.user,restrictions.read.restrictions.group";
const EXPAND = `version,ancestors,space,metadata.labels,${RESTRICTIONS}`;

interface Page {
  id: string;
  title: string;
  version?: { number?: number; when?: string };
  ancestors?: { id: string; title: string }[];
  space?: { key?: string };
  restrictions?: {
    read?: {
      restrictions?: { user?: { results?: RestrictedUser[] }; group?: { results?: { name?: string; id?: string }[] } };
    };
  };
  metadata?: { labels?: { results?: { name?: string; id?: string }[] } };
  body?: { export_view?: { value?: string }; view?: { value?: string } };
  _links?: { webui?: string };
}

/** A person a page restriction names: Cloud by account id, Data Center by user key or name. */
interface RestrictedUser {
  accountId?: string;
  userKey?: string;
  username?: string;
  email?: string;
  displayName?: string;
  publicName?: string;
}

interface PageList {
  results: Page[];
  size?: number;
  _links?: { next?: string; base?: string };
}

/** "<space key>" or "<space key>:<page id>" (a page and everything below it). */
export function parseLocation(value: unknown): { space: string; page: string | null } {
  const m = /^([^:]+)(?::(\d+))?$/.exec(String(value ?? "").trim());
  if (!m) throw new ConnectorError("settings_invalid", "pick a space or a page");
  return { space: m[1]!, page: m[2] ?? null };
}

/**
 * Confluence's rendered HTML as Markdown: headings, lists, tables and code blocks survive; info,
 * note and warning panels become quotes; macros' chrome and scripts are dropped.
 */
export function htmlToMarkdown(html: string): string {
  const td = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    emDelimiter: "*",
  });
  td.remove(["script", "style", "noscript"]);
  // Code macros render as <pre> without <code>.
  td.addRule("preformatted", {
    filter: (node) => node.nodeName === "PRE" && !node.querySelector("code"),
    replacement: (_content, node) => `\n\n\`\`\`\n${(node.textContent ?? "").replace(/\n$/, "")}\n\`\`\`\n\n`,
  });
  td.addRule("panels", {
    filter: (node) =>
      node.nodeName === "DIV" &&
      /\b(confluence-information-macro|panel)\b/.test((node as HTMLElement).className ?? "") &&
      !/\bcode\b/.test((node as HTMLElement).className ?? ""),
    replacement: (content) =>
      `\n\n${content
        .trim()
        .split("\n")
        .map((l) => `> ${l}`.trimEnd())
        .join("\n")}\n\n`,
  });
  // A table cell's line breaks would break the Markdown table.
  td.addRule("cells", {
    filter: ["th", "td"],
    replacement: (content, node) =>
      `${node.previousSibling ? "" : "| "}${content.replace(/\n+/g, " ").replace(/\|/g, "\\|").trim()} | `,
  });
  td.addRule("rows", {
    filter: "tr",
    replacement: (content, node) => {
      const header = node.parentNode?.nodeName === "THEAD" || (!node.previousSibling && node.querySelector("th"));
      const cells = node.querySelectorAll("th,td").length;
      return `\n${content.trimEnd()}${header ? `\n|${" --- |".repeat(cells)}` : ""}`;
    },
  });
  td.addRule("tables", { filter: "table", replacement: (content) => `\n\n${content.trim()}\n\n` });
  return td
    .turndown(html)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface ConfluenceOptions {
  /** Run by the portal: public https only. */
  reach?: Reach;
}

/**
 * Confluence Cloud and Data Center through the REST API v1 that both have (ADR 0019): the pages of
 * a space, or of a page and those below it. Without a delta API, every sync lists the pages with
 * their version numbers; only changed pages are read again (the SDK compares versions and finds
 * deleted pages). Pages with read restrictions of their own are reported as restricted.
 */
export function createConfluence(opts: ConfluenceOptions = {}): Connector {
  const reach: Reach = opts.reach ?? { publicOnly: false };
  const baseOf = (settings: SettingValues) => String(settings.baseUrl ?? "").replace(/\/+$/, "");

  const auth = (settings: SettingValues) => {
    const token = String(settings.apiToken ?? "");
    if (settings.deployment === "datacenter") return `Bearer ${token}`;
    if (!settings.email)
      throw new ConnectorError("settings_invalid", "Confluence Cloud needs the account's email with its API token");
    return `Basic ${Buffer.from(`${String(settings.email)}:${token}`).toString("base64")}`;
  };

  /** One REST call: waits out throttling (Retry-After), turns refusals into connector errors. */
  async function call(settings: SettingValues, pathOrUrl: string): Promise<Response> {
    const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${baseOf(settings)}${pathOrUrl}`;
    for (let attempt = 1; ; attempt++) {
      const res = await reachFetch(
        url,
        {
          headers: { authorization: auth(settings), accept: "application/json" },
          signal: AbortSignal.timeout(120_000),
        },
        reach,
      );
      if ((res.status === 429 || res.status === 503) && attempt < 6) {
        await sleep(Math.min(120, Number(res.headers.get("retry-after")) || 2 ** attempt) * 1000);
        continue;
      }
      if (res.status === 401 || res.status === 403)
        throw new ConnectorError(
          "source_denied",
          "Confluence refused access: check the account, its token and that it may read this space",
        );
      if (res.status === 404) throw new ConnectorError("source_unreachable", "not found in Confluence (space or page)");
      return res;
    }
  }

  const json = async <T>(settings: SettingValues, path: string): Promise<T> => {
    const res = await call(settings, path);
    if (!res.ok) throw new ConnectorError("source_unreachable", `Confluence answered ${res.status}`);
    return (await res.json()) as T;
  };

  /** All pages of a listing, following Confluence's `next` links (relative to the base). */
  async function* pages(settings: SettingValues, first: string): AsyncGenerator<Page> {
    let next: string | undefined = first;
    while (next) {
      const list: PageList = await json<PageList>(settings, next);
      yield* list.results;
      // `next` is relative to the context path ("/rest/api/…"), which the base address already ends in.
      next = list._links?.next ? list._links.next.replace(/^\/wiki(?=\/rest\/)/, "") : undefined;
      if (next && !next.startsWith("/rest/") && !next.startsWith("http")) next = undefined;
    }
  }

  const linkOf = (settings: SettingValues, p: Page) =>
    p._links?.webui ? `${baseOf(settings)}${p._links.webui}` : null;
  /** A page's own read restriction as principals; null: not restricted. */
  const ownReaders = (p: Page): Principal[] | null => {
    const r = p.restrictions?.read?.restrictions;
    const users = (r?.user?.results ?? []).flatMap((u): Principal[] => {
      const id = u.accountId ?? u.userKey ?? u.username;
      return id
        ? [
            {
              kind: "user",
              system: "confluence",
              id,
              name: u.displayName ?? u.publicName ?? u.username,
              ...(u.email ? { email: u.email } : {}),
            },
          ]
        : [];
    });
    const groups = (r?.group?.results ?? []).flatMap((g): Principal[] =>
      g.name ? [{ kind: "group", system: "confluence", id: g.name, name: g.name }] : [],
    );
    return users.length + groups.length ? [...users, ...groups] : null;
  };

  /**
   * Who may read a page (ADR 0020): with no restriction on it or above it, everyone the space is
   * open to (the source's audience applies); else those named on every restricted level (people by
   * account, groups by name). Levels naming no one in common are held for review. Its labels too.
   */
  const accessOf = (levels: Principal[][], p: Page): { restricted: boolean; access: DocumentAccess | null } => {
    const labels = (p.metadata?.labels?.results ?? []).flatMap((l) =>
      l.name ? [{ system: "confluence", id: l.name, name: l.name }] : [],
    );
    if (!levels.length)
      return { restricted: false, access: { readers: [{ kind: "everyone", system: "org", id: "org" }], labels } };
    const key = (r: Principal) => `${r.kind}|${r.id}`;
    const readers = levels.reduce((common, level) => common.filter((r) => level.some((x) => key(x) === key(r))));
    return readers.length ? { restricted: true, access: { readers, labels } } : { restricted: true, access: null };
  };

  return defineConnector({
    manifest,

    async test(settings) {
      const me = await json<{ displayName?: string; email?: string; username?: string }>(
        settings,
        "/rest/api/user/current",
      );
      return {
        account: `${me.displayName ?? me.username ?? "?"}${me.email ? ` <${me.email}>` : ""} · ${baseOf(settings)}`,
      };
    },

    async browse(settings, _sourceSettings, _field, path): Promise<BrowseResult> {
      if (!path) {
        const entries: BrowseResult["entries"] = [];
        for await (const s of pages(
          settings,
          `/rest/api/space?type=global&limit=${PAGE_SIZE}`,
        ) as AsyncGenerator<unknown> as AsyncGenerator<{ key: string; name: string }>) {
          entries.push({ name: `${s.name} (${s.key})`, path: s.key, kind: "container", hasChildren: true });
        }
        return { path: null, entries: entries.sort((a, b) => a.name.localeCompare(b.name)) };
      }
      const { space, page } = parseLocation(path);
      const children = page
        ? `/rest/api/content/${page}/child/page?limit=${PAGE_SIZE}&expand=children.page`
        : `/rest/api/space/${encodeURIComponent(space)}/content/page?depth=root&limit=${PAGE_SIZE}&expand=children.page`;
      const entries: BrowseResult["entries"] = [];
      for await (const p of pages(settings, children)) {
        const kids = (p as Page & { children?: { page?: { size?: number } } }).children?.page?.size ?? 1;
        entries.push({ name: p.title, path: `${space}:${p.id}`, kind: "folder", hasChildren: kids > 0 });
      }
      return { path, entries };
    },

    async *changes(ctx: SourceContext): AsyncGenerator<Change, string | null, void> {
      const { space, page } = parseLocation(ctx.sourceSettings.location);
      const keep = pathFilter(
        (ctx.sourceSettings.include as string[] | undefined) ?? [],
        (ctx.sourceSettings.exclude as string[] | undefined) ?? [],
      );
      const listing = page
        ? `/rest/api/content/search?cql=${encodeURIComponent(`type=page and (id=${page} or ancestor=${page})`)}&limit=${PAGE_SIZE}&expand=${EXPAND}`
        : `/rest/api/content?spaceKey=${encodeURIComponent(space)}&type=page&status=current&limit=${PAGE_SIZE}&expand=${EXPAND}`;
      // Restrictions hold for every page below: all pages first, then each with its ancestors'.
      const all: Page[] = [];
      for await (const p of pages(ctx.settings, listing)) all.push(p);
      const restrictionOf = new Map<string, Principal[] | null>(all.map((p) => [p.id, ownReaders(p)]));
      const ancestorReaders = async (id: string) => {
        if (!restrictionOf.has(id)) {
          const a = await json<Page>(
            ctx.settings,
            `/rest/api/content/${encodeURIComponent(id)}?expand=${RESTRICTIONS}`,
          ).catch(() => null);
          restrictionOf.set(id, a ? ownReaders(a) : null);
        }
        return restrictionOf.get(id)!;
      };
      for (const p of all) {
        const trail = (p.ancestors ?? []).map((a) => a.title);
        const path = `/${[...trail, p.title].join("/")}`;
        if (!keep(path.slice(1))) continue;
        const levels: Principal[][] = [];
        for (const a of p.ancestors ?? []) {
          const r = await ancestorReaders(a.id);
          if (r) levels.push(r);
        }
        const own = restrictionOf.get(p.id);
        if (own) levels.push(own);
        yield {
          type: "upsert",
          item: {
            externalId: p.id,
            path: `/${p.space?.key ?? space}${path}`,
            title: p.title,
            link: linkOf(ctx.settings, p),
            mime: "text/html",
            size: null,
            modifiedAt: p.version?.when ?? null,
            etag: String(p.version?.number ?? p.version?.when ?? p.id),
            ...accessOf(levels, p),
          },
        };
      }
      // No cursor: every sync lists everything, and the SDK finds what is gone.
      return null;
    },

    /** The page as Markdown, from Confluence's rendering (macros resolved). */
    async describe(ctx: SourceContext, item: DocumentMeta): Promise<ContentEnvelope | null> {
      const p = await json<Page>(
        ctx.settings,
        `/rest/api/content/${encodeURIComponent(item.externalId)}?expand=body.export_view`,
      );
      const html = p.body?.export_view?.value ?? p.body?.view?.value ?? "";
      const markdown = `# ${p.title}\n\n${htmlToMarkdown(html)}`;
      return { type: "document", version: 1, markdown: markdown.slice(0, 5_000_000) };
    },

    /** Searches the space live with CQL (text ~), below the source's page if it has one. */
    async query(ctx, q, limit) {
      const { space, page } = parseLocation(ctx.sourceSettings.location);
      const text = q.replace(/["\\]/g, " ").trim();
      const cql = `type=page and space="${space.replace(/"/g, "")}" and text ~ "${text}"${page ? ` and (id=${page} or ancestor=${page})` : ""}`;
      const found = await json<{
        results?: {
          content?: { id: string; title: string; _links?: { webui?: string } };
          excerpt?: string;
          lastModified?: string;
        }[];
      }>(ctx.settings, `/rest/api/search?cql=${encodeURIComponent(cql)}&limit=${limit}`);
      // Excerpts mark matches (@@@hl@@@) and may carry markup.
      const plain = (s?: string) =>
        s
          ? s
              .replace(/@@@(end)?hl@@@/g, "")
              .replace(/<[^>]+>/g, "")
              .replace(/\s+/g, " ")
              .trim() || null
          : null;
      return (found.results ?? [])
        .filter((r) => r.content?.id)
        .map((r) => ({
          externalId: r.content!.id,
          title: r.content!.title,
          path: null,
          link: r.content!._links?.webui ? `${baseOf(ctx.settings)}${r.content!._links.webui}` : null,
          snippet: plain(r.excerpt),
          modifiedAt: r.lastModified ?? null,
        }));
    },

    async read(ctx, externalId) {
      const p = await json<Page>(
        ctx.settings,
        `/rest/api/content/${encodeURIComponent(externalId)}?expand=body.export_view`,
      );
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${p.title.replace(/</g, "&lt;")}</title></head><body>${p.body?.export_view?.value ?? ""}</body></html>`;
      const buf = Buffer.from(html, "utf8");
      return { stream: Readable.from(buf), name: `${p.title}.html`, mime: "text/html", size: buf.length };
    },
  });
}

export const confluence = createConfluence();
