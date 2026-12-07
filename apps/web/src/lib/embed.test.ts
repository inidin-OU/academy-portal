import { describe, expect, it } from "vitest";
import { embedOf, embedSrc, playerMayLoad } from "./embed";
import { unseen, vendorList, voiceNoticeText } from "./privacy-choices";
import en from "./i18n/messages/en";

describe("video players on slides (ADR 0292)", () => {
  it("load only after a click, or at once where the person always allows the provider", () => {
    expect(playerMayLoad(null, "youtube", false)).toBe(false);
    expect(playerMayLoad({ embeds: {}, voiceNotices: {}, notices: {} }, "youtube", false)).toBe(false);
    expect(playerMayLoad({ embeds: {}, voiceNotices: {}, notices: {} }, "youtube", true)).toBe(true);
    expect(
      playerMayLoad({ embeds: { vimeo: "2026-11-10T08:00:00Z" }, voiceNotices: {}, notices: {} }, "youtube", false),
    ).toBe(false);
    expect(
      playerMayLoad({ embeds: { youtube: "2026-11-10T08:00:00Z" }, voiceNotices: {}, notices: {} }, "youtube", false),
    ).toBe(true);
  });

  it("play YouTube without tracking cookies and Vimeo with do-not-track", () => {
    const yt = embedOf("https://www.youtube.com/watch?v=dQw4w9WgXcQ")!;
    expect(new URL(embedSrc(yt, { autoplay: true, loop: false })).host).toBe("www.youtube-nocookie.com");
    const vimeo = embedOf("https://vimeo.com/123456789")!;
    expect(new URL(embedSrc(vimeo, { autoplay: false, loop: false })).searchParams.get("dnt")).toBe("1");
  });
});

describe("the notice before speaking (ADR 0292)", () => {
  const t = (key: string, values: Record<string, string> = {}) => {
    const text = key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], en) as string;
    return text.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");
  };
  const i18n = { t, locale: "en" } as unknown as Parameters<typeof vendorList>[0];

  it("comes for providers whose notice the person hasn't seen", () => {
    expect(unseen(null, ["openai"])).toEqual(["openai"]);
    expect(
      unseen({ embeds: {}, voiceNotices: { openai: "2026-11-10T08:00:00Z" }, notices: {} }, ["openai", "mistral"]),
    ).toEqual(["mistral"]);
    expect(
      unseen({ embeds: {}, voiceNotices: { openai: "x", mistral: "y" }, notices: {} }, ["openai", "mistral"]),
    ).toEqual([]);
  });

  it("names who hears the person and what is sent", () => {
    expect(vendorList(i18n, ["openai", "mistral"])).toBe("OpenAI and Mistral AI");
    const text = voiceNoticeText(i18n, { vendors: ["openai", "compatible"], whose: "organisation" });
    expect(text).toContain("OpenAI and an own speech server");
    expect(text).toContain("IP address");
    expect(text).toContain("Your organisation chose");
    expect(voiceNoticeText(i18n, { vendors: ["liveavatar"], whose: null, avatar: true })).toContain(
      "HeyGen LiveAvatar",
    );
  });
});
