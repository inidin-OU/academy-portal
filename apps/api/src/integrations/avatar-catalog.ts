import { createHash } from "node:crypto";
import type { AiAvatar, AiPage } from "@academy/contracts";
import type { HeyGen } from "./heygen.js";
import { listOf, toAvatar } from "./catalog.js";

/**
 * HeyGen can't search its avatars (the list only pages, 50 at a time), so the Academy pages through
 * all of them once per organisation and key, keeps the list for a while, and searches that: "no
 * avatar found" then means HeyGen has none for this account, not that it wasn't loaded yet.
 */
const STOCK_TTL_MS = 6 * 3600_000;
/** Own avatars change when people make new ones in HeyGen. */
const OWN_TTL_MS = 10 * 60_000;
/** 100 pages of 50: far more than HeyGen offers, a stop should its paging never end. */
const MAX_PAGES = 100;
const PAGE_SIZE = 60;

type Ownership = "public" | "private";
const cache = new Map<string, { at: number; avatars: Promise<AiAvatar[]>; done: boolean }>();

const keyOf = (tenantId: string, apiKey: string, ownership: Ownership) =>
  `${tenantId}:${createHash("sha256").update(apiKey).digest("hex").slice(0, 16)}:${ownership}`;

/** Whether the whole list is at hand already (searching it then answers at once). */
export function catalogReady(tenantId: string, apiKey: string, ownership: Ownership): boolean {
  const entry = cache.get(keyOf(tenantId, apiKey, ownership));
  return Boolean(entry?.done && Date.now() - entry.at < (ownership === "public" ? STOCK_TTL_MS : OWN_TTL_MS));
}

/** All avatars (looks) the key can use, loaded once and kept for a few hours. */
export function heygenAvatars(
  heygen: HeyGen,
  tenantId: string,
  apiKey: string,
  ownership: Ownership,
): Promise<AiAvatar[]> {
  const key = keyOf(tenantId, apiKey, ownership);
  const ttl = ownership === "public" ? STOCK_TTL_MS : OWN_TTL_MS;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < ttl) return cached.avatars;
  const entry = { at: Date.now(), avatars: Promise.resolve<AiAvatar[]>([]), done: false };
  entry.avatars = (async () => {
    const all: AiAvatar[] = [];
    const seen = new Set<string>();
    let token: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const { items, next } = listOf(await heygen.looks({ ownership, token }));
      for (const o of items) {
        const avatar = toAvatar(o);
        if (avatar && !seen.has(avatar.id)) {
          seen.add(avatar.id);
          all.push(avatar);
        }
      }
      if (!next || !items.length) break;
      token = next;
    }
    entry.done = true;
    return all;
  })();
  // A failed load isn't kept: the next search tries again.
  entry.avatars.catch(() => cache.get(key) === entry && cache.delete(key));
  cache.set(key, entry);
  return entry.avatars;
}

/** Lower case without accents, so "Zoë" is found with "zoe". */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Avatars whose name, tags or id contain every word of `q`, and of the gender asked for. */
export function searchAvatars(
  all: AiAvatar[],
  q: string | undefined,
  gender: "female" | "male" | undefined,
): AiAvatar[] {
  const words = fold(q ?? "")
    .split(/\s+/)
    .filter(Boolean);
  return all.filter((a) => {
    if (gender && fold(a.gender ?? "") !== gender) return false;
    if (!words.length) return true;
    const text = fold([a.name, a.id, ...(a.tags ?? [])].join(" "));
    return words.every((w) => text.includes(w));
  });
}

/** One page of a searched list; the token is the offset. */
export function pageOfList(list: AiAvatar[], token: string | undefined): AiPage<AiAvatar> & { total: number } {
  const offset = Math.max(0, Number(token ?? 0) || 0);
  const items = list.slice(offset, offset + PAGE_SIZE);
  return { items, next: offset + PAGE_SIZE < list.length ? String(offset + PAGE_SIZE) : null, total: list.length };
}

/** For tests: forget every kept list. */
export function clearAvatarCatalog(): void {
  cache.clear();
}
