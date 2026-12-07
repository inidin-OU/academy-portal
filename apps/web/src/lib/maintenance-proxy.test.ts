import { afterEach, describe, expect, it, vi } from "vitest";
import { MAINTENANCE_HEADER, forgetLock, lockedNow } from "./maintenance-proxy";

/** The proxy's lock check (ADR 0284): the API on this server's loopback, never the public host. */
describe("the maintenance lock check", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    forgetLock();
  });
  const answer = (phase: string) =>
    vi.fn(async (_url: string) => new Response(JSON.stringify({ phase, window: null }), { status: 200 }));

  it("asks the API on the loopback address, also without any public address configured", async () => {
    const fetch = answer("locked");
    vi.stubGlobal("fetch", fetch);
    expect(await lockedNow(1000)).toBe(true);
    expect(fetch.mock.calls[0]![0]).toBe("http://127.0.0.1:4000/v1/public/maintenance");
  });

  it("follows ACADEMY_INTERNAL_API_URL, and asks again only after 5 seconds", async () => {
    vi.stubEnv("ACADEMY_INTERNAL_API_URL", "http://127.0.0.1:4050/");
    const fetch = answer("locked");
    vi.stubGlobal("fetch", fetch);
    await lockedNow(1000);
    await lockedNow(3000);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0]).toBe("http://127.0.0.1:4050/v1/public/maintenance");
    vi.stubGlobal("fetch", answer("none"));
    expect(await lockedNow(7000)).toBe(false);
  });

  it("keeps the last answer when the API can't be reached; announced and testing don't lock pages", async () => {
    vi.stubGlobal("fetch", answer("locked"));
    expect(await lockedNow(1000)).toBe(true);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    expect(await lockedNow(10_000)).toBe(true);
    for (const phase of ["announced", "warning", "testing"]) {
      forgetLock();
      vi.stubGlobal("fetch", answer(phase));
      expect(await lockedNow(20_000)).toBe(false);
    }
  });

  it("sets off the rewrite in next.config.mjs to the maintenance page, inside the server", async () => {
    // next.config.mjs is plain JavaScript without types: loaded by its address.
    const config = (await import(/* @vite-ignore */ new URL("../../next.config.mjs", import.meta.url).href)) as {
      default: {
        rewrites(): Promise<{
          beforeFiles: { source: string; destination: string; has?: { type: string; key: string; value?: string }[] }[];
        }>;
      };
    };
    const rule = (await config.default.rewrites()).beforeFiles.find((r) => r.destination === "/maintenance");
    expect(rule?.has).toEqual([{ type: "header", key: MAINTENANCE_HEADER, value: "locked" }]);
    const pattern = new RegExp(`^/${rule!.source.slice("/:path".length)}$`);
    expect(["/", "/home", "/courses/abc"].every((p) => pattern.test(p))).toBe(true);
    expect(["/maintenance", "/_next/static/chunks/a.js", "/_next/data/x.json"].some((p) => pattern.test(p))).toBe(
      false,
    );
  });
});
