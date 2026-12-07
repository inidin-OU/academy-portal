import { describe, expect, it } from "vitest";
import type { MascotView } from "@academy/contracts";
import { mascotChain, mascotFamily, neutralFace, pickStill, stillUrl } from "./mascot";
import { isOwnMedia } from "./signed-in-media";

const still = (slot: string) => ({
  url: `/v1/mascot/files/v1/${slot}.256.webp`,
  alt: slot,
  sizes: { "64": `/v1/mascot/files/v1/${slot}.64.webp`, "256": `/v1/mascot/files/v1/${slot}.256.webp` },
});
const view = (...slots: string[]): MascotView => ({
  owner: "operator",
  name: "M",
  spokenName: "M",
  version: "v1",
  stillScale: 0.9,
  stills: Object.fromEntries(slots.map((s) => [s, still(s)])),
  speech: [],
});

describe("the mascot's slots (ADR 0365)", () => {
  it("falls back along related slots, then on the family's base slot", () => {
    expect(mascotChain("emoji.oops")).toEqual(["emoji.oops", "emoji.pondering", "emoji.smile"]);
    expect(mascotChain("emoji.listening")).toEqual(["emoji.listening", "emoji.smile"]);
    expect(mascotChain("pose.medal")).toEqual(["pose.medal", "pose.done", "pose.hello"]);
    expect(mascotChain("role.creative.portrait")).toEqual(["role.creative.portrait", "portrait"]);
    expect(mascotChain("role.creative.pose")).toEqual(["role.creative.pose", "pose.hello"]);
    expect(mascotChain("symbol.white")).toEqual(["symbol.white", "symbol.colour", "portrait"]);
    // Slots that point at each other end.
    expect(mascotChain("emoji.thumbs-up")).toEqual(["emoji.thumbs-up", "emoji.encouraging", "emoji.smile"]);
    // Anything that isn't a slot key is the base face.
    expect(mascotChain("../x")).toEqual(["emoji.smile"]);
  });

  it("picks the first slot the set has; without one, or without a set, the neutral figure", () => {
    expect(pickStill(view("emoji.oops", "emoji.smile"), "emoji.oops")?.slot).toBe("emoji.oops");
    expect(pickStill(view("emoji.pondering", "emoji.smile"), "emoji.oops")?.slot).toBe("emoji.pondering");
    expect(pickStill(view("emoji.smile"), "emoji.oops")?.slot).toBe("emoji.smile");
    expect(pickStill(view("pose.hello"), "emoji.oops")).toBeNull();
    expect(pickStill(null, "emoji.smile")).toBeNull();
  });

  it("knows each slot's family and the neutral face", () => {
    expect(mascotFamily("emoji.sad")).toBe("emoji");
    expect(mascotFamily("pose.hello")).toBe("pose");
    expect(mascotFamily("role.lab.pose")).toBe("pose");
    expect(mascotFamily("role.lab.portrait")).toBe("portrait");
    expect(mascotFamily("symbol.white")).toBe("symbol");
    expect(neutralFace("emoji.cheer")).toBe("open");
    expect(neutralFace("emoji.sad")).toBe("calm");
    expect(neutralFace("emoji.smile")).toBe("smile");
  });

  it("takes the smallest file that is sharp at twice the density", () => {
    const s = still("portrait");
    expect(stillUrl(s, 24)).toBe(s.sizes["64"]);
    expect(stillUrl(s, 40)).toBe(s.sizes["256"]);
    expect(stillUrl(s, 400)).toBe(s.sizes["256"]);
  });

  it("fetches the mascot's files with the session, and no other address under its path", () => {
    const api = "https://api.academy.test";
    expect(isOwnMedia(`${api}/v1/mascot/files/abc1/emoji.smile.256.webp`, api)).toBe(true);
    expect(isOwnMedia(`${api}/v1/mascot/files/abc1/speech.nod.192.webm`, api)).toBe(true);
    for (const other of [
      `${api}/v1/mascot`,
      `${api}/v1/mascot/files/abc1/x.svg`,
      `${api}/v1/mascot/files/abc1/../me.png`,
      `${api}/v1/mascot/files/ABC/x.webp`,
      `https://evil.test/v1/mascot/files/abc1/x.webp`,
    ]) {
      expect(isOwnMedia(other, api), other).toBe(false);
    }
  });
});
