import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { mediaFor, turnCredentials, turnExpiry } from "../src/modules/live/turn.js";

/** Peer-to-peer rooms only through our own TURN server (ADR 0334, LR3). */
const turn = {
  urls: ["turns:turn.academy.test:5349?transport=tcp", "turn:turn.academy.test:3478?transport=udp"],
  secret: "s".repeat(40),
};
const base = { livekit: false, iceServers: [], turn: null, maxPublishers: 6 };
const now = Date.UTC(2026, 10, 12, 10, 20);
const end = new Date(Date.UTC(2026, 10, 12, 11, 0));

describe("mesh media", () => {
  it("relays through our TURN server only, with short-lived credentials coturn checks", () => {
    const media = mediaFor({ ...base, turn }, "user-1", end, now);
    expect(media).toMatchObject({ transport: "mesh", iceTransportPolicy: "relay", maxPublishers: 6 });
    if (media.transport !== "mesh") throw new Error("mesh expected");
    expect(media.iceServers).toHaveLength(1);
    const [server] = media.iceServers;
    expect(server!.urls).toEqual(turn.urls);
    const [expiry, user] = server!.username!.split(":");
    expect(user).toBe("user-1");
    // An hour past the planned end, rounded up to the hour.
    expect(Number(expiry)).toBe(Date.UTC(2026, 10, 12, 13, 0) / 1000);
    expect(server!.credential).toBe(createHmac("sha1", turn.secret).update(server!.username!).digest("base64"));
    // No STUN anywhere: every address is a TURN address of ours.
    for (const s of media.iceServers)
      for (const u of [s.urls].flat()) expect(u).toMatch(/^turns?:turn\.academy\.test:/);
  });

  it("keeps credentials short-lived and stable within the hour", () => {
    expect(turnExpiry(end, now)).toBe(turnExpiry(end, now + 20 * 60_000));
    // A session long over: two hours from now. A long one: at most a day.
    expect(turnExpiry(new Date(now - 86_400_000), now)).toBe(Date.UTC(2026, 10, 12, 13, 0) / 1000);
    expect(turnExpiry(new Date(now + 3 * 86_400_000), now)).toBeLessThanOrEqual(now / 1000 + 25 * 3600);
    expect(turnCredentials(turn, "u", 100).username).toBe("100:u");
  });

  it("carries no audio or video without the media server and without a TURN server", () => {
    expect(mediaFor(base, "user-1", end, now)).toEqual({ transport: "none", maxPublishers: 6 });
    expect(mediaFor({ ...base, livekit: true, turn }, "user-1", end, now)).toEqual({
      transport: "livekit",
      maxPublishers: 6,
    });
  });

  it("takes only TURN addresses from the settings", () => {
    const config = loadConfig({
      ...process.env,
      ICE_SERVERS: JSON.stringify([
        { urls: "stun:stun.l.google.com:19302" },
        { urls: ["stun:stun.example.net", "turn:turn.academy.test:3478"], username: "a", credential: "b" },
      ]),
    });
    expect(config.iceServers).toEqual([{ urls: ["turn:turn.academy.test:3478"], username: "a", credential: "b" }]);
    expect(() =>
      loadConfig({ ...process.env, TURN_URLS: "stun:stun.l.google.com:19302", TURN_SECRET: "x".repeat(40) }),
    ).toThrow(/TURN_URLS/);
    expect(() => loadConfig({ ...process.env, TURN_URLS: "turn:turn.academy.test:3478" })).toThrow(/TURN_SECRET/);
    expect(
      loadConfig({ ...process.env, TURN_URLS: "turn:turn.academy.test:3478", TURN_SECRET: "x".repeat(40) }).turn,
    ).toEqual({ urls: ["turn:turn.academy.test:3478"], secret: "x".repeat(40) });
  });
});
