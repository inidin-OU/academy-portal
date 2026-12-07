/**
 * Pinning tests for the mascot's fallbacks (apps/api/src/mascot/slots.ts and, once it is split, its parts
 * src/mascot/mascot-slot-alts/emoji.ts, src/mascot/mascot-slot-alts/poses.ts and src/mascot/mascot-slot-alts/roles.ts):
 * for every slot of the catalogue, and for keys the catalogue does not hold, the slots the portal tries after it, in
 * their order. Written before the file is split, so the parts must give exactly the same chains.
 */
import { describe, expect, it } from "vitest";
import { fallbacks, SLOTS } from "../src/mascot/slots.js";

/** Every slot's chain as the catalogue gave it before the split. */
const CHAINS: Record<string, string[]> = {
  "emoji.smile": [],
  "emoji.laugh": ["emoji.excited", "emoji.smile"],
  "emoji.wink": ["emoji.smile"],
  "emoji.excited": ["emoji.smile"],
  "emoji.thanks": ["emoji.smile"],
  "emoji.pondering": ["emoji.smile"],
  "emoji.aha": ["emoji.amazed", "emoji.smile"],
  "emoji.amazed": ["emoji.smile"],
  "emoji.sceptical": ["emoji.pondering", "emoji.smile"],
  "emoji.sad": ["emoji.smile"],
  "emoji.tired": ["emoji.neutral", "emoji.smile"],
  "emoji.cheer": ["emoji.excited", "emoji.smile"],
  "emoji.listening": ["emoji.smile"],
  "emoji.oops": ["emoji.pondering", "emoji.smile"],
  "emoji.neutral": ["emoji.smile"],
  "emoji.curious": ["emoji.pondering", "emoji.smile"],
  "emoji.encouraging": ["emoji.thumbs-up", "emoji.smile"],
  "emoji.thumbs-up": ["emoji.encouraging", "emoji.smile"],
  "emoji.applause": ["emoji.cheer", "emoji.excited", "emoji.smile"],
  "emoji.focused": ["emoji.pondering", "emoji.smile"],
  "emoji.confused": ["emoji.pondering", "emoji.smile"],
  "emoji.notice": ["emoji.neutral", "emoji.smile"],
  "emoji.asleep": ["emoji.neutral", "emoji.smile"],
  "emoji.angry": ["emoji.smile"],
  "emoji.scared": ["emoji.smile"],
  "emoji.embarrassed": ["emoji.smile"],
  "emoji.bored": ["emoji.smile"],
  "emoji.nervous": ["emoji.smile"],
  "emoji.proud": ["emoji.cheer", "emoji.excited", "emoji.smile"],
  "emoji.relieved": ["emoji.smile"],
  "emoji.disgusted": ["emoji.smile"],
  "pose.hello": [],
  "pose.explaining": ["pose.hello"],
  "pose.learning": ["pose.hello"],
  "pose.thinking": ["pose.hello"],
  "pose.idea": ["pose.explaining", "pose.hello"],
  "pose.done": ["pose.hello"],
  "pose.pointing-left": ["pose.explaining", "pose.hello"],
  "pose.pointing-right": ["pose.explaining", "pose.hello"],
  "pose.oops": ["pose.thinking", "pose.hello"],
  "pose.listening": ["pose.explaining", "pose.hello"],
  "pose.magnifier": ["pose.thinking", "pose.hello"],
  "pose.notes": ["pose.learning", "pose.hello"],
  "pose.empty-box": ["pose.hello"],
  "pose.sleeping": ["pose.hello"],
  "pose.medal": ["pose.done", "pose.hello"],
  "pose.compass": ["pose.thinking", "pose.hello"],
  "pose.laptop": ["pose.learning", "pose.hello"],
  "pose.thumbs-up": ["pose.done", "pose.hello"],
  "role.courses.portrait": ["portrait"],
  "role.courses.pose": ["pose.hello"],
  "role.plan.portrait": ["portrait"],
  "role.plan.pose": ["pose.hello"],
  "role.languages.portrait": ["portrait"],
  "role.languages.pose": ["pose.hello"],
  "role.knowledge.portrait": ["portrait"],
  "role.knowledge.pose": ["pose.hello"],
  "role.creative.portrait": ["portrait"],
  "role.creative.pose": ["pose.hello"],
  "role.slides.portrait": ["portrait"],
  "role.slides.pose": ["pose.hello"],
  "role.course-studio.portrait": ["portrait"],
  "role.course-studio.pose": ["pose.hello"],
  "role.lab.portrait": ["portrait"],
  "role.lab.pose": ["pose.hello"],
  "role.live.portrait": ["portrait"],
  "role.live.pose": ["pose.hello"],
  "role.help.portrait": ["portrait"],
  "role.help.pose": ["pose.hello"],
  portrait: [],
  "symbol.colour": ["portrait"],
  "symbol.white": ["symbol.colour", "portrait"],
};

describe("the fallbacks", () => {
  it("are the same chain for every slot", () => {
    expect(Object.keys(CHAINS)).toEqual(SLOTS.map((s) => s.key));
    for (const s of SLOTS) expect(fallbacks(s.key), s.key).toEqual(CHAINS[s.key]);
  });

  it("are the same for keys the catalogue does not hold", () => {
    const odd = [
      "emoji.nope",
      "pose.nope",
      "symbol.nope",
      "role.x.portrait",
      "role.x.pose",
      "role.X.pose",
      "role.x.other",
      "nothing",
      "",
    ];
    expect(Object.fromEntries(odd.map((k) => [k, fallbacks(k)]))).toEqual({
      "emoji.nope": ["emoji.smile"],
      "pose.nope": ["pose.hello"],
      "symbol.nope": ["symbol.colour", "portrait"],
      "role.x.portrait": ["portrait"],
      "role.x.pose": ["pose.hello"],
      "role.X.pose": ["emoji.smile"],
      "role.x.other": ["emoji.smile"],
      nothing: ["emoji.smile"],
      "": ["emoji.smile"],
    });
  });

  it("give a fresh list each time", () => {
    const first = fallbacks("emoji.applause");
    first.push("changed");
    expect(fallbacks("emoji.applause")).toEqual(CHAINS["emoji.applause"]);
  });
});
