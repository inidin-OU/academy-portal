/**
 * Reading a page or picture someone linked (ADR 0207): a shop's page for a material (ADR 0199) or a
 * link in a post (ADR 0087). Public addresses only, our own name, a time and size limit. When the
 * site blocks the server's address, the same read goes through the platform's proxies, in their
 * order, if the area uses them: robots.txt is read through the proxy first and must allow it.
 * Nothing here gets round a site's wishes, only round a block of a provider's addresses.
 */

import {
  blockedBy,
  getPublic,
  robotsAllow,
  SiteRules,
  type FetchLimits,
  type Fetched,
  type ProxyFallback,
} from "../commons/fetch.js";

/** Our link reader's name, with where it is explained: <web app>/bot, set when the services start. */
export let LINK_AGENT = "Academy-LinkPreview/1";
/** Names the page that explains the Academy's readers in the User-Agent (when the services start). */
export function linkBotInfoAt(page: string): void {
  LINK_AGENT = `Academy-LinkPreview/1 (+${page})`;
}
// The name before ADR 0500 still counts in robots.txt, as for the knowledge base (commons/fetch.ts).
const LINK_TOKENS: readonly string[] = ["academy-linkpreview", "Academy-linkpreview"];

/** How a linked page is read: what is accepted, the size and time limits, and (tests only) private addresses. */
export interface LinkedRead {
  accept: string;
  maxBytes: number;
  timeoutMs: number;
  allowPrivate: boolean;
}

// robots.txt read through the proxies, kept a while per site (as the knowledge base keeps its own).
const rules = new Map<boolean, SiteRules>();
const siteRules = (limits: FetchLimits) => {
  let kept = rules.get(limits.allowPrivate);
  if (!kept)
    rules.set(
      limits.allowPrivate,
      (kept = new SiteRules({ ...limits, maxBytes: 512 * 1024 }, 6 * 3600_000, LINK_TOKENS)),
    );
  return kept;
};

/** Reads a linked page or picture, through the proxies when the site blocks the server's address. */
export async function fetchLinked(
  target: string,
  read: LinkedRead,
  proxy?: ProxyFallback,
): Promise<{ page: Fetched; viaProxy: boolean } | null> {
  const limits: FetchLimits = {
    timeoutMs: read.timeoutMs,
    maxBytes: read.maxBytes,
    allowPrivate: read.allowPrivate,
    userAgent: LINK_AGENT,
  };
  const direct = await getPublic(target, limits, read.accept);
  if (!("error" in direct) && direct.status === 200) return { page: direct, viaProxy: false };
  const reason = proxy ? blockedBy(direct) : null;
  if (!reason) return null;
  const url = new URL(target);
  for (const via of await proxy!.routes(url.hostname)) {
    const site = await siteRules(limits).of(url.origin, via);
    if (!site.answered) {
      await proxy!.record({
        url: target,
        reason,
        outcome: "blocked, and its robots.txt couldn't be read through the proxy",
        proxyId: via.id,
      });
      continue;
    }
    if (!robotsAllow(site.robots, `${url.pathname}${url.search}`)) {
      await proxy!.record({ url: target, reason, outcome: "robots.txt doesn't allow it", proxyId: via.id });
      return null;
    }
    const page = await getPublic(target, limits, read.accept, null, via);
    await proxy!.record({
      url: target,
      reason,
      outcome: "error" in page ? page.error.detail.slice(0, 200) : String(page.status),
      proxyId: via.id,
    });
    if (!("error" in page) && page.status === 200) return { page, viaProxy: true };
    if (!blockedBy(page)) return null;
  }
  return null;
}
