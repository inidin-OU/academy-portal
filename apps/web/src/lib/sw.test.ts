import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { API_URL } from "./api-base";
import { OFFLINE_CACHES, saveCourseOffline } from "./offline";
import { textLocales as LOCALES } from "@academy/contracts";
import en from "./i18n/messages/en";
import de from "./i18n/messages/de";
import fr from "./i18n/messages/fr";
import es from "./i18n/messages/es";
import it_ from "./i18n/messages/it";
import et from "./i18n/messages/et";

/**
 * The service worker (public/sw.js, ADR 0292) run in a stand-in of its global scope: Cache Storage
 * as maps, fetch answering from a table, fetch events handed in as the browser would.
 */
const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const API = new URL(API_URL).origin;
const WEB = "https://portal.academy.test";

/** As Cache Storage does: a relative address counts from the page's origin. */
const keyOf = (request: Request | string) => new URL(typeof request === "string" ? request : request.url, WEB).href;

class FakeCache {
  entries = new Map<string, Response>();
  async match(request: Request | string) {
    return this.entries.get(keyOf(request))?.clone();
  }
  async put(request: Request | string, response: Response) {
    this.entries.set(keyOf(request), response);
  }
}

let stores: Map<string, FakeCache>;
let online: boolean;
let handlers: Record<string, (event: unknown) => void>;
let cacheStorage: {
  open(name: string): Promise<FakeCache>;
  keys(): Promise<string[]>;
  delete(name: string): Promise<boolean>;
};

function load() {
  stores = new Map();
  handlers = {};
  online = true;
  const caches = (cacheStorage = {
    open: async (name: string) =>
      stores.has(name) ? stores.get(name)! : (stores.set(name, new FakeCache()), stores.get(name)!),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  });
  const self = {
    location: { href: `${WEB}/sw.js?api=${encodeURIComponent(API)}`, origin: WEB },
    addEventListener: (type: string, fn: (event: unknown) => void) => (handlers[type] = fn),
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  const fetch = async (request: Request) => {
    if (!online) throw new TypeError("offline");
    return new Response(`fresh ${new URL(request.url).pathname}`, { status: 200 });
  };
  runInNewContext(source, { self, caches, fetch, URL, Response, Request, Headers, console });
}

/** Hands a GET to the worker: its answer, or null when it leaves the request to the browser. */
async function get(url: string, init: RequestInit & { mode?: RequestMode } = {}): Promise<string | null> {
  let answer: Promise<Response> | null = null;
  const { mode, ...rest } = init;
  const request = new Request(url, rest);
  // A navigation's mode can't be made with the constructor; the worker reads only these fields.
  const asSeen =
    mode === "navigate"
      ? { url: request.url, method: "GET", mode, headers: request.headers, destination: "document" }
      : request;
  const event = { request: asSeen, respondWith: (r: Promise<Response>) => (answer = r) };
  handlers.fetch!(event);
  if (!answer) return null;
  return (await (answer as Promise<Response>)).text();
}

const saved = (name: string) => [...(stores.get(name)?.entries.keys() ?? [])];

describe("the service worker (ADR 0292)", () => {
  beforeEach(load);

  it("keeps no API answer and no page the person didn't save", async () => {
    expect(await get(`${API}/v1/me/privacy-choices`, { headers: { authorization: "Bearer x" } })).toBe(
      "fresh /v1/me/privacy-choices",
    );
    expect(await get(`${WEB}/account`, { mode: "navigate" })).toBe("fresh /account");
    expect(await get(`${WEB}/courses/c1?_rsc=1`)).toBe("fresh /courses/c1");
    expect(saved(OFFLINE_CACHES.api)).toEqual([]);
    expect(saved(OFFLINE_CACHES.pages)).toEqual([]);
    // Without a connection there is nothing to serve: the offline page for pages.
    online = false;
    await expect(get(`${API}/v1/me/privacy-choices`)).rejects.toThrow();
    expect(await get(`${WEB}/account`, { mode: "navigate" })).toContain("You're offline");
  });

  it("refreshes and serves what was saved for offline use", async () => {
    const course = `${API}/v1/courses/c1`;
    await (await caches()).api.put(course, new Response("saved"));
    expect(await get(course)).toBe("fresh /v1/courses/c1");
    online = false;
    expect(await get(course)).toBe("fresh /v1/courses/c1");
    // Other answers still aren't kept.
    online = true;
    await get(`${API}/v1/courses/c2`);
    expect(saved(OFFLINE_CACHES.api)).toEqual([course]);
  });

  it("keeps build assets, and lets media and the realtime socket pass", async () => {
    await get(`${WEB}/_next/static/chunks/app.js`);
    expect(saved("academy-static-v2")).toEqual([`${WEB}/_next/static/chunks/app.js`]);
    expect(await get(`${API}/v1/media/x/playlist.m3u8`)).toBeNull();
    expect(await get(`${API}/v1/realtime`)).toBeNull();
  });

  describe("with “Save for offline”", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("keeps the course the person saved, and serves it without a connection", async () => {
      vi.stubGlobal("caches", cacheStorage);
      vi.stubGlobal("fetch", async (url: string) =>
        url.endsWith("/v1/me/plan")
          ? new Response("no", { status: 404 })
          : new Response(url.startsWith("/") ? `<script src="/_next/static/chunks/page.js"></script>` : `data ${url}`),
      );
      await saveCourseOffline("token", "c1", ["lo1"]);
      expect(saved(OFFLINE_CACHES.api).sort()).toEqual([
        `${API}/v1/courses`,
        `${API}/v1/courses/c1`,
        `${API}/v1/courses/c1/path`,
        `${API}/v1/courses/c1/progress`,
      ]);
      expect(saved(OFFLINE_CACHES.pages).sort()).toEqual([`${WEB}/courses/c1`, `${WEB}/home`, `${WEB}/learn/c1/lo1`]);
      vi.unstubAllGlobals();
      online = false;
      expect(await get(`${API}/v1/courses/c1/progress`)).toBe(`data ${API}/v1/courses/c1/progress`);
      expect(await get(`${WEB}/learn/c1/lo1`, { mode: "navigate" })).toContain("page.js");
    });
  });

  describe("the offline page", () => {
    const tell = async (data: unknown) => {
      let done: Promise<unknown> = Promise.resolve();
      handlers.message!({ data, waitUntil: (p: Promise<unknown>) => (done = p) });
      await done;
    };

    it("carries the catalogs' texts in every interface language", () => {
      const copied = runInNewContext(`${source}\nOFFLINE_TEXTS`, {
        self: { location: { href: `${WEB}/sw.js` }, addEventListener: () => {} },
        URL,
      }) as Record<string, unknown>;
      const catalogs = { en, de, fr, es, it: it_, et } as Record<string, { learn: { offlinePage: unknown } }>;
      expect(Object.keys(copied).sort()).toEqual([...LOCALES].sort());
      for (const locale of LOCALES)
        expect({ ...(copied[locale] as object) }, locale).toEqual(catalogs[locale]!.learn.offlinePage);
    });

    it("is in the language the page told, else the browser's", async () => {
      online = false;
      expect(
        await get(`${WEB}/account`, { mode: "navigate", headers: { "accept-language": "fr-FR,fr;q=0.9" } }),
      ).toContain("Vous êtes hors ligne");
      await tell({ type: "locale", locale: "de" });
      const page = await get(`${WEB}/account`, { mode: "navigate", headers: { "accept-language": "fr-FR" } });
      expect(page).toContain("Sie sind offline");
      expect(page).toContain('<html lang="de">');
      // Only known languages are kept.
      await tell({ type: "locale", locale: "constructor" });
      await tell({ type: "locale", locale: "<b>" });
      expect(await get(`${WEB}/account`, { mode: "navigate" })).toContain("Sie sind offline");
    });
  });

  it("removes the caches of version 1, which kept every answer", async () => {
    await (await caches()).open("academy-api-v1");
    await (await caches()).open("academy-pages-v1");
    await (await caches()).open(OFFLINE_CACHES.api);
    let done: Promise<unknown> = Promise.resolve();
    handlers.activate!({ waitUntil: (p: Promise<unknown>) => (done = p) });
    await done;
    expect([...stores.keys()]).toEqual([OFFLINE_CACHES.api]);
  });
});

/** The worker's caches, as the page opens them. */
async function caches() {
  const open = async (name: string) =>
    stores.has(name) ? stores.get(name)! : (stores.set(name, new FakeCache()), stores.get(name)!);
  return { open, api: await open(OFFLINE_CACHES.api) };
}
