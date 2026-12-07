import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * The video editor's link to the Academy (editor/academy.patch, src/bridges/academy-bridge.ts in
 * OpenReel) uses the portal's session and API address: the handle with the cookie
 * behind it (ADR 0371), and the API the portal was configured with, not a guessed port. The bridge
 * is taken from the patch as it is and run here with a stand-in for the browser.
 */
const web = fileURLToPath(new URL("..", import.meta.url));

function bridgeSource(): string {
  const lines = readFileSync(join(web, "editor/academy.patch"), "utf8").split("\n");
  const start = lines.indexOf("+++ b/apps/web/src/bridges/academy-bridge.ts");
  expect(start).toBeGreaterThan(0);
  const body: string[] = [];
  for (const line of lines.slice(start + 2)) {
    if (line.startsWith("diff --git")) break;
    body.push(line.slice(1));
  }
  // zustand isn't a package of the portal: a store of the same shape.
  return body
    .join("\n")
    .replace(
      'import { create } from "zustand";',
      "const create = (init: (set: (p: object) => void) => object) => { let state: any; state = init((p) => { state = { ...state, ...p }; }); return Object.assign(() => state, { getState: () => state }); };",
    );
}

type Call = { url: string; init: RequestInit };
const calls: Call[] = [];
const xhrs: { url: string; method: string; headers: Record<string, string>; withCredentials: boolean }[] = [];
const store = new Map<string, string>();
interface Bridge {
  academyApi(): string;
  fetchAcademyVideo(id: string): Promise<{ file: File; title: string }>;
  saveToAcademy(file: File, title: string): Promise<void>;
  useAcademyUpload: { getState(): { upload: { phase: string } | null } };
}
let bridge: Bridge;

class FakeXhr {
  withCredentials = false;
  status = 201;
  statusText = "Created";
  upload = { onprogress: null as unknown };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private entry = { url: "", method: "", headers: {} as Record<string, string>, withCredentials: false };
  open(method: string, url: string) {
    this.entry = { url, method, headers: {}, withCredentials: false };
  }
  setRequestHeader(name: string, value: string) {
    this.entry.headers[name] = value;
  }
  send() {
    xhrs.push({ ...this.entry, withCredentials: this.withCredentials });
    queueMicrotask(() => this.onload?.());
  }
}

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>;
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };
  g.window = { location: { protocol: "https:", hostname: "academy.example.eu" } };
  g.XMLHttpRequest = FakeXhr;
  g.fetch = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    if (url.endsWith("/source"))
      return new Response(new Blob(["film"]), { status: 200, headers: { "content-type": "video/mp4" } });
    if (url.endsWith("/v1/videos") && init.method === "POST")
      return Response.json({ uploadUrl: "/v1/videos/v1/upload" }, { status: 201 });
    return Response.json({ video: { title: "Take one", originalFilename: "take.mp4" } });
  };
  const dir = join(web, "node_modules/.cache/editor-bridge-test");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "academy-bridge.ts");
  writeFileSync(file, bridgeSource());
  bridge = await import(/* @vite-ignore */ file);
});

beforeEach(() => {
  calls.length = 0;
  xhrs.length = 0;
  store.clear();
  store.set("academy.session", JSON.stringify({ token: "cs.2", user: { name: "Trainer" } }));
});

describe("the video editor and the Academy", () => {
  it("calls the API the portal was configured with, a cell the portal was sent to first, and derives one only without either", () => {
    store.set("academy.portalApi", "http://localhost:4200");
    expect(bridge.academyApi()).toBe("http://localhost:4200");
    store.set("academy.apiUrl", "https://api-2.academy.example.eu");
    expect(bridge.academyApi()).toBe("https://api-2.academy.example.eu");
    store.clear();
    expect(bridge.academyApi()).toBe("https://api.academy.example.eu");
    // Only a server's address, nothing else.
    store.set("academy.portalApi", "javascript:alert(1)");
    expect(bridge.academyApi()).toBe("https://api.academy.example.eu");
  });

  it("imports a Studio recording with the session's handle and its cookie", async () => {
    store.set("academy.portalApi", "http://localhost:4200");
    const { file, title } = await bridge.fetchAcademyVideo("3137356c-b95a-4177-8596-8224c5838b9b");
    expect(title).toBe("Take one");
    expect(file.name).toBe("take.mp4");
    expect(calls.map((c) => c.url)).toEqual([
      "http://localhost:4200/v1/videos/3137356c-b95a-4177-8596-8224c5838b9b",
      "http://localhost:4200/v1/videos/3137356c-b95a-4177-8596-8224c5838b9b/source",
    ]);
    for (const c of calls) {
      expect(c.init.credentials, c.url).toBe("include");
      expect((c.init.headers as Record<string, string>).authorization, c.url).toBe("Bearer cs.2");
    }
  });

  it("saves an export to the Studio with the cookie, also the upload itself", async () => {
    store.set("academy.portalApi", "http://localhost:4200");
    await bridge.saveToAcademy(new File(["mp4"], "export.mp4", { type: "video/mp4" }), "Export");
    expect(calls[0]).toMatchObject({
      url: "http://localhost:4200/v1/videos",
      init: { method: "POST", credentials: "include" },
    });
    expect(xhrs).toEqual([
      {
        url: "http://localhost:4200/v1/videos/v1/upload",
        method: "PUT",
        headers: { authorization: "Bearer cs.2", "content-type": "video/mp4" },
        withCredentials: true,
      },
    ]);
    expect(bridge.useAcademyUpload.getState().upload).toMatchObject({ phase: "done" });
  });

  it("asks to sign in when the portal holds no session", async () => {
    store.clear();
    await expect(bridge.fetchAcademyVideo("x")).rejects.toThrow(/sign in|melden Sie sich/);
    expect(calls).toEqual([]);
  });
});
