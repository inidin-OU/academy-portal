import { describe, expect, it } from "vitest";
import { cookieReachesApi, passUrl } from "./media-pass";

describe("media passes (organisations' own portal domains)", () => {
  it("knows where the media cookie reaches the API and where it doesn't", () => {
    // The portal's own site: the API is the page's host or below it.
    expect(cookieReachesApi("https://api.academy.example.eu", "academy.example.eu")).toBe(true);
    expect(cookieReachesApi("http://localhost:4100", "localhost")).toBe(true);
    // An organisation's own domain: another site.
    expect(cookieReachesApi("https://api.academy.example.eu", "lernen.firma.de")).toBe(false);
    expect(cookieReachesApi("https://api.academy.example.eu", "example.eu.firma.de")).toBe(false);
    expect(cookieReachesApi("not a url", "academy.example.eu")).toBe(false);
  });

  it("asks the API for a pass with the session's handle and builds the address under it", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Response.json({ prefixes: ["/v1/pass/abc.def"], expiresAt: new Date().toISOString() });
    };
    const api = "https://api.academy.example.eu";
    const film = `${api}/v1/media/tok.sig/hls/master.m3u8`;
    expect(await passUrl("cs.1", film, "/v1/media/tok.sig/", fetchImpl, api)).toBe(
      `${api}/v1/pass/abc.def/v1/media/tok.sig/hls/master.m3u8`,
    );
    expect(await passUrl("cs.1", "/v1/course-files/t.s", undefined, fetchImpl, api)).toBe(
      `${api}/v1/pass/abc.def/v1/course-files/t.s`,
    );
    expect(calls.map((c) => JSON.parse(String(c.init.body)))).toEqual([
      { paths: ["/v1/media/tok.sig/"] },
      { paths: ["/v1/course-files/t.s"] },
    ]);
    for (const c of calls) {
      expect(c.url).toBe(`${api}/v1/media-passes`);
      expect(c.init.credentials).toBe("include");
      expect((c.init.headers as Record<string, string>).authorization).toBe("Bearer cs.1");
    }
  });
});
