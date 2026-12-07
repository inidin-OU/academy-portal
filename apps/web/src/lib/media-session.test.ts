import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closeMediaSession,
  currentMediaToken,
  followMediaSession,
  MEDIA_SESSION_REFRESH_MS,
  openMediaSession,
} from "./media-session";
import { withSession } from "./hls";
import { isOwnMedia, isSignedInMedia } from "./signed-in-media";

/** The media cookie follows the session (ADR 0337). */
const api = "https://api.academy.example.com";
const ok = () => vi.fn(async () => new Response("{}", { status: 200 }));

afterEach(() => {
  vi.useRealTimers();
  followMediaSession(null, ok());
});

describe("the media session", () => {
  it("is opened with the bearer token and the browser's cookies, and closed by the cookie alone", async () => {
    const fetchImpl = ok();
    expect(await openMediaSession("tok", fetchImpl, api)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(`${api}/v1/media-session`, {
      method: "POST",
      headers: { authorization: "Bearer tok" },
      credentials: "include",
    });
    await closeMediaSession(fetchImpl, api);
    expect(fetchImpl).toHaveBeenLastCalledWith(`${api}/v1/media-session`, { method: "DELETE", credentials: "include" });
  });

  it("opens at sign-in, renews every half hour, closes at sign-out", async () => {
    vi.useFakeTimers();
    const fetchImpl = ok();
    const stop = followMediaSession("tok", fetchImpl);
    expect(currentMediaToken()).toBe("tok");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MEDIA_SESSION_REFRESH_MS);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    stop();
    followMediaSession(null, fetchImpl);
    expect(currentMediaToken()).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect((fetchImpl.mock.calls[2] as unknown as [string, RequestInit])[1].method).toBe("DELETE");
  });
});

describe("which addresses get the token", () => {
  it("hls.js sends it to our media addresses only", () => {
    const xhr = { setRequestHeader: vi.fn() };
    withSession(xhr, `${api}/v1/media/abc.def/hls/master.m3u8`, "tok", api);
    expect(xhr.setRequestHeader).toHaveBeenCalledWith("authorization", "Bearer tok");
    xhr.setRequestHeader.mockClear();
    withSession(xhr, "https://cdn.example/v1/media/abc/hls/master.m3u8", "tok", api);
    withSession(xhr, `${api}/v1/media/abc/hls/master.m3u8`, null, api);
    expect(xhr.setRequestHeader).not.toHaveBeenCalled();
  });

  it("covers and profile photos are fetched with it, nothing else of ours", () => {
    const u = "11111111-1111-4111-8111-111111111111";
    expect(isOwnMedia(`${api}/v1/covers/${u}/${u}/${"a".repeat(16)}.png`, api)).toBe(true);
    expect(isOwnMedia(`${api}/v1/avatars/${u}/${u}/${"a".repeat(16)}.jpg`, api)).toBe(true);
    for (const other of [
      `${api}/v1/me`,
      `${api}/v1/covers/../me`,
      `https://evil.example/v1/covers/${u}/${u}/${"a".repeat(16)}.png`,
      `${api}/v1/logos/${u}/${"a".repeat(16)}.png`,
    ]) {
      expect(isSignedInMedia(other, api), other).toBe(false);
    }
  });

  it("an organisation's blocked mascot files, for its global administrators' preview (ADR 0375), and nothing beside them", () => {
    expect(isOwnMedia(`${api}/v1/admin/organisation/mascot/blocked-files/v1abc/emoji.smile.256.webp`, api)).toBe(true);
    for (const other of [
      `${api}/v1/admin/organisation/mascot`,
      `${api}/v1/admin/organisation/mascot/blocked-files/v1abc/../x.webp`,
      `${api}/v1/admin/organisation/mascot/blocked-files/v1abc/a.svg`,
    ]) {
      expect(isSignedInMedia(other, api), other).toBe(false);
    }
  });
});
