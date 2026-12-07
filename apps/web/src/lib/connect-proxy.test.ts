import { afterEach, describe, expect, it, vi } from "vitest";
import { connectUrls, forgetConnectUrls } from "./connect-proxy";

/** Where the browser may connect (ADR 0334): asked of the API on the loopback address, per host. */
describe("the connect sources of a page", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    forgetConnectUrls();
  });
  const context = {
    apiUrl: "https://api.academy.example.com",
    connectUrls: [
      "https://api.academy.example.com",
      "wss://rtc.academy.example.com",
      "wss://relay.academy.example.com",
    ],
  };

  it("takes the API's list for the host, and the API's address as the page derives it", async () => {
    const fetch = vi.fn(async (_url: string) => new Response(JSON.stringify(context), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const urls = await connectUrls("https:", "academy.example.com", 1000);
    expect(fetch.mock.calls[0]![0]).toBe("http://127.0.0.1:4000/v1/portal/context?host=academy.example.com");
    expect(urls).toEqual([
      "https://api.academy.example.com",
      "https://api.academy.example.com",
      "https://api.academy.example.com",
      "wss://rtc.academy.example.com",
      "wss://relay.academy.example.com",
    ]);
    // Asked again only after 30 seconds.
    await connectUrls("https:", "academy.example.com", 20_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the last answer when the API can't be asked, and leaves out what isn't an address", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(context), { status: 200 })),
    );
    await connectUrls("https:", "academy.example.com", 1000);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    expect(await connectUrls("https:", "academy.example.com", 60_000)).toContain("wss://relay.academy.example.com");
    forgetConnectUrls();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ apiUrl: 5, connectUrls: ["wss://relay.example.com", { x: 1 }] }), {
            status: 200,
          }),
      ),
    );
    expect(await connectUrls("https:", "academy.example.com", 1000)).toEqual([
      "https://api.academy.example.com",
      "wss://relay.example.com",
    ]);
  });
});
