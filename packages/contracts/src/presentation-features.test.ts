import { describe, expect, it } from "vitest";
import { CanvasDeck, featuresOf, featuresOfSlide } from "./presentations";

const frame = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id,
  type: "frame",
  x,
  y: 0,
  w: 1600,
  h: 900,
  rotation: 0,
  title: id,
  notes: "",
  fill: null,
  shape: "rect",
  ...extra,
});

const deck = CanvasDeck.parse({
  version: 1,
  background: "#ffffff",
  presenter: { avatarId: "la-avatar-1" },
  narrationMuted: true,
  items: [
    frame("s1", 0, { script: "Willkommen.", ai: "made" }),
    {
      id: "narration-s1",
      type: "media",
      kind: "audio",
      file: "AAAAAAAAAAAAAAAAAAAAAAAA.mp3",
      x: 10,
      y: 800,
      w: 50,
      h: 50,
      rotation: 0,
      parent: "s1",
    },
    { id: "t1", type: "text", x: 100, y: 100, w: 800, h: 200, rotation: 0, parent: "s1", text: "Hallo", appear: 1 },
    frame("s2", 2000, { notes: "Nur für Trainer" }),
    {
      id: "v1",
      type: "media",
      kind: "video",
      embed: { provider: "youtube", id: "dQw4w9WgXcQ" },
      x: 2100,
      y: 100,
      w: 800,
      h: 450,
      rotation: 0,
      parent: "s2",
    },
    { id: "av", type: "avatar", x: 3000, y: 500, w: 300, h: 300, rotation: 0, parent: "s2" },
    frame("s3", 4000),
  ],
  path: ["s1", "s2", "s1", "s3"],
});

describe("what a presentation has", () => {
  it("names what each slide has, the narration apart from other sounds and films", () => {
    expect(featuresOfSlide(deck, "s1")).toEqual(["narration", "script", "clicks", "ai"]);
    expect(featuresOfSlide(deck, "s2")).toEqual(["notes", "avatar", "media"]);
    expect(featuresOfSlide(deck, "s3")).toEqual([]);
    expect(featuresOfSlide(deck, "t1")).toEqual([]);
  });

  it("counts slides of the path once each, and says what the deck has as a whole", () => {
    expect(featuresOf("canvas", deck, 2)).toEqual({
      narration: 1,
      narrationMuted: true,
      presenter: true,
      script: 1,
      notes: 1,
      avatar: 1,
      media: 1,
      clicks: 1,
      boards: 0,
      ai: 1,
      design: false,
      videos: 2,
    });
    expect(featuresOf("pdf", null)).toMatchObject({ narration: 0, presenter: false, design: false, videos: 0 });
  });
});
