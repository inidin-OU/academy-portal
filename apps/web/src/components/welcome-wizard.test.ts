import { describe, expect, it } from "vitest";
import en from "@/lib/i18n/messages/en/welcome";
import { aboutHintKey, helloKey, tourTextKey, type Audience, type TourItem } from "./welcome-wizard";

/** The English text of a welcome.* key. */
const text = (key: string) =>
  key
    .replace(/^welcome\./, "")
    .split(".")
    .reduce<unknown>((at, part) => (at as Record<string, unknown>)[part], en) as string;

const AUDIENCES: Audience[] = ["learner", "instructor", "admin"];
const ITEMS: TourItem[] = ["learn", "teach", "studio", "manage", "search", "account", "help"];

describe("the welcome tour and the AI learning companion", () => {
  it("names the companion nowhere when it isn't offered to the person", () => {
    for (const internal of [false, true]) {
      for (const audience of AUDIENCES) expect(text(helloKey(audience, internal, false))).not.toMatch(/companion/i);
      for (const item of ITEMS) expect(text(tourTextKey(item, internal, false))).not.toMatch(/companion/i);
    }
    expect(text(aboutHintKey(false))).not.toMatch(/companion/i);
  });

  it("names it where it is offered", () => {
    expect(text(helloKey("learner", false, true))).toMatch(/AI learning companion/);
    expect(text(tourTextKey("learn", false, true))).toMatch(/AI learning companion/);
    expect(text(aboutHintKey(true))).toMatch(/AI learning companion/);
  });

  it("keeps the internal organisation's texts without sales either way", () => {
    expect(helloKey("admin", true, false)).toBe("welcome.hello.adminInternal");
    expect(tourTextKey("manage", true, true)).toBe("welcome.tour.manage.textInternal");
  });
});
