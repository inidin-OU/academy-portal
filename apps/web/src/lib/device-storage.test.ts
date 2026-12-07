import { describe, expect, it } from "vitest";
import {
  REMEMBER_DAYS,
  forgetAll,
  forgetGroup,
  groupOf,
  migrateDeviceStorage,
  readChoice,
  readJsonChoice,
  rememberedUntil,
  removeChoice,
  setRemembered,
  writeChoice,
  writeJsonChoice,
  type DeviceStores,
} from "./device-storage";

/** A Storage in memory, as the browser's behaves for these calls. */
class MemoryStore {
  private items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  key(i: number) {
    return [...this.items.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.items.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.items.set(k, String(v));
  }
  removeItem(k: string) {
    this.items.delete(k);
  }
  keys() {
    return [...this.items.keys()].sort();
  }
}

const DAY = 86_400_000;

function stores(start = Date.UTC(2026, 10, 10)) {
  const session = new MemoryStore();
  const local = new MemoryStore();
  const clock = { at: start };
  const s: DeviceStores = { session, local, now: () => clock.at };
  return { s, session, local, clock };
}

describe("choices kept in the browser (ADR 0314)", () => {
  it("knows its keys by group, ids included", () => {
    expect(groupOf("academy.live.devices")).toBe("media");
    expect(groupOf("academy.studio.backgroundImage")).toBe("media");
    expect(groupOf("academy.live.captionLanguage")).toBe("captions");
    expect(groupOf("academy.locale")).toBe("display");
    expect(groupOf("academy.creative.canvas.0b9c")).toBe("display");
    expect(groupOf("academy.session")).toBeNull();
  });

  it("keeps a choice for the session only by default", () => {
    const { s, session, local } = stores();
    writeChoice("academy.live.captionLanguage", "de", s);
    expect(readChoice("academy.live.captionLanguage", s)).toBe("de");
    expect(session.getItem("academy.live.captionLanguage")).toBe("de");
    expect(local.keys()).toEqual([]);
    expect(rememberedUntil("captions", s)).toBeNull();
  });

  it("remembers a group on the device with a date, this session's choices included", () => {
    const { s, local, clock } = stores();
    writeJsonChoice("academy.live.devices", { cameraId: "cam-1" }, s);
    setRemembered("media", true, s);
    const until = clock.at + REMEMBER_DAYS * DAY;
    expect(rememberedUntil("media", s)).toBe(until);
    expect(JSON.parse(local.getItem("academy.live.devices")!)).toEqual({
      value: JSON.stringify({ cameraId: "cam-1" }),
      until,
    });
    // Later choices carry the group's date, not a new one.
    clock.at += 10 * DAY;
    writeChoice("academy.studio.background", JSON.stringify({ kind: "blur", strength: "light" }), s);
    expect(JSON.parse(local.getItem("academy.studio.background")!).until).toBe(until);
    // Other groups stay in the session.
    writeChoice("academy.live.captionLanguage", "fr", s);
    expect(local.getItem("academy.live.captionLanguage")).toBeNull();
  });

  it("reads a remembered choice in a new session until its date, then drops it", () => {
    const { s, session, local, clock } = stores();
    setRemembered("captions", true, s);
    writeChoice("academy.live.captionLanguage", "et", s);
    session.removeItem("academy.live.captionLanguage"); // a new browser session
    expect(readChoice("academy.live.captionLanguage", s)).toBe("et");
    clock.at += REMEMBER_DAYS * DAY + 1;
    expect(readChoice("academy.live.captionLanguage", s)).toBeNull();
    expect(local.getItem("academy.live.captionLanguage")).toBeNull();
    expect(rememberedUntil("captions", s)).toBeNull();
    expect(local.keys()).toEqual([]);
  });

  it("forgets a group on the device; the session keeps its choice", () => {
    const { s, local } = stores();
    setRemembered("display", true, s);
    writeChoice("academy.lesson.panel", "closed", s);
    writeChoice("academy.creative.canvas.abc", "c-1", s);
    expect(local.keys()).toEqual([
      "academy.creative.canvas.abc",
      "academy.device.remember.display",
      "academy.lesson.panel",
    ]);
    setRemembered("display", false, s);
    expect(local.keys()).toEqual([]);
    expect(readChoice("academy.lesson.panel", s)).toBe("closed");
  });

  it("forgets everything on the device and in the session, nothing else", () => {
    const { s, session, local } = stores();
    local.setItem("academy.session", '{"token":"t"}');
    setRemembered("media", true, s);
    writeChoice("academy.live.devices", "{}", s);
    writeChoice("academy.live.captionsShown", "0", s);
    writeChoice("academy.creative.canvas.abc", "c-1", s);
    forgetAll(s);
    expect(local.keys()).toEqual(["academy.session"]);
    expect(session.keys()).toEqual([]);
    expect(readJsonChoice("academy.live.devices", s)).toBeNull();
  });

  it("removes one choice everywhere", () => {
    const { s, local } = stores();
    setRemembered("captions", true, s);
    writeChoice("academy.live.captionLanguage", "it", s);
    removeChoice("academy.live.captionLanguage", s);
    expect(readChoice("academy.live.captionLanguage", s)).toBeNull();
    expect(local.getItem("academy.live.captionLanguage")).toBeNull();
  });

  it("removes old values kept without a date, and dated ones without their group's remember", () => {
    const { s, local } = stores();
    local.setItem("academy.live.devices", '{"cameraId":"cam-1"}');
    local.setItem("academy.studio.backgroundImage", "data:image/jpeg;base64,AAAA");
    local.setItem("academy.live.captionLanguage", "de");
    local.setItem("academy.locale", "et");
    local.setItem("academy.creative.canvas.abc", "c-1");
    local.setItem("academy.lesson.panel", JSON.stringify({ value: "open", until: Date.UTC(2027, 0, 1) }));
    local.setItem("academy.session", '{"token":"t"}');
    local.setItem("academy.passkeys.here", "[]");
    migrateDeviceStorage(s);
    expect(local.keys()).toEqual(["academy.passkeys.here", "academy.session"]);
  });

  it("keeps remembered values through the migration, drops the ones past their date", () => {
    const { s, local, clock } = stores();
    setRemembered("media", true, s);
    writeChoice("academy.live.devices", "{}", s);
    local.setItem("academy.studio.background", JSON.stringify({ value: "{}", until: clock.at - 1 }));
    local.setItem("academy.studio.backgroundImage", "data:image/jpeg;base64,AAAA");
    migrateDeviceStorage(s);
    expect(local.keys()).toEqual(["academy.device.remember.media", "academy.live.devices"]);
  });

  it("works without storage (blocked in the browser)", () => {
    const s: DeviceStores = { session: null, local: null, now: Date.now };
    writeChoice("academy.locale", "de", s);
    setRemembered("display", true, s);
    expect(readChoice("academy.locale", s)).toBeNull();
    expect(rememberedUntil("display", s)).toBeNull();
    forgetGroup("display", s);
    migrateDeviceStorage(s);
  });
});
