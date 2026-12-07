import { describe, expect, it } from "vitest";
import { planFolder } from "./mascot-folder";

const file = (path: string) => ({ name: path.split("/").at(-1)!, webkitRelativePath: path });
const slots = ["emoji.smile", "pose.hello", "portrait", "symbol.white", "role.creative.portrait"];
const variants = ["nod", "tilt"];

describe("a folder named by slots", () => {
  it("maps pictures by their names, speech loops by their folders, and skips the rest", () => {
    const plan = planFolder(
      [
        file("set/emoji.smile.png"),
        file("set/pose.hello.JPG"),
        file("set/role.creative.portrait.webp"),
        file("set/portrait.jpeg"),
        file("set/portrait.png"),
        file("set/emoji.unknown.png"),
        file("set/notes.txt"),
        file("set/.DS_Store"),
        file("set/speech.nod/speech.nod.192.webm"),
        file("set/speech.nod/speech.nod.192.sprite.webp"),
        file("set/speech.nod/timing.json"),
        file("set/speech.nod/frames/frame-001.png"),
        file("set/speech.tilt/frames/frame-001.png"),
        file("set/speech.tilt/timing.json"),
        file("set/speech.shout/timing.json"),
        file("set/other/emoji.smile.png"),
      ],
      slots,
      variants,
    );
    expect(plan.pictures.map((p) => [p.slot, p.file.name])).toEqual([
      ["emoji.smile", "emoji.smile.png"],
      ["pose.hello", "pose.hello.JPG"],
      ["role.creative.portrait", "role.creative.portrait.webp"],
      ["portrait", "portrait.jpeg"],
    ]);
    expect(plan.speech.map((s) => [s.variant, s.webm.name, s.sprite.name, s.timing.name])).toEqual([
      ["nod", "speech.nod.192.webm", "speech.nod.192.sprite.webp", "timing.json"],
    ]);
    expect(plan.skipped).toEqual([
      { path: "portrait.png", reason: "twice" },
      { path: "emoji.unknown.png", reason: "unknown" },
      { path: "notes.txt", reason: "unknown" },
      { path: "speech.tilt/", reason: "speech" },
      { path: "speech.shout/", reason: "folder" },
      { path: "other/", reason: "folder" },
    ]);
  });

  it("takes files chosen one by one, without a folder", () => {
    expect(planFolder([{ name: "symbol.white.png" }], slots, variants).pictures.map((p) => p.slot)).toEqual([
      "symbol.white",
    ]);
  });
});
