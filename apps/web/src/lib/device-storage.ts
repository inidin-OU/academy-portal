"use client";
// What the portal keeps on this device: choices for the browser session, remembered longer per group when asked.
import { useEffect, useState } from "react";

/**
 * Choices the portal keeps in the browser (ADR 0314, Art. 5(3) ePrivacy Directive): camera,
 * microphone and background, the captions' language, and how pages are laid out. By default they
 * hold for this browser session only (sessionStorage). Only when the person ticks "Remember on this
 * device" for a group are they kept in localStorage, each value with the date it runs out
 * ({ value, until }), checked on every read. "Forget" removes them again.
 *
 * Values these keys had in localStorage before, without a date, are removed on the first load
 * (migrateDeviceStorage): nothing stays on the device for good without the person asking for it.
 */
export const DEVICE_GROUPS = ["media", "captions", "display"] as const;
export type DeviceGroup = (typeof DEVICE_GROUPS)[number];

/** How long "Remember on this device" holds. */
export const REMEMBER_DAYS = 90;
const DAY = 86_400_000;

const GROUP_KEYS: Record<DeviceGroup, readonly string[]> = {
  // Camera and microphone, the background behind one on camera and one's own picture for it.
  media: ["academy.live.devices", "academy.studio.background", "academy.studio.backgroundImage"],
  // The language one reads the captions in, and whether they show over the stage.
  captions: ["academy.live.captionLanguage", "academy.live.captionsShown"],
  // The portal's language, the lesson's side panel and its tab.
  display: ["academy.locale", "academy.lesson.panel", "academy.lesson.tab", "academy.lesson.simple"],
};
/** Keys with an id in them: the canvas opened last in a creative room. */
const GROUP_PREFIXES: Partial<Record<DeviceGroup, readonly string[]>> = {
  display: ["academy.creative.canvas."],
};
const flagKey = (g: DeviceGroup) => `academy.device.remember.${g}`;
/** Told when a group is remembered or forgotten, so every switch on the page follows. */
const CHANGED = "academy.device-storage";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key"> & { readonly length: number };

/** The two stores and the clock; the browser's by default, others in tests. */
export interface DeviceStores {
  session: Store | null;
  local: Store | null;
  now(): number;
}

function browserStores(): DeviceStores {
  const get = (which: "sessionStorage" | "localStorage") => {
    try {
      return typeof window === "undefined" ? null : window[which];
    } catch {
      // Storage blocked (private mode, a sandboxed frame): nothing is kept.
      return null;
    }
  };
  return { session: get("sessionStorage"), local: get("localStorage"), now: Date.now };
}

/** The group a key belongs to; null for keys this helper doesn't keep. */
export function groupOf(key: string): DeviceGroup | null {
  for (const g of DEVICE_GROUPS) {
    if (GROUP_KEYS[g].includes(key) || GROUP_PREFIXES[g]?.some((p) => key.startsWith(p))) return g;
  }
  return null;
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** A dated value in localStorage; null (and removed) when it has no date or its date has passed. */
function readDated(s: DeviceStores, key: string): string | null {
  const raw = safe(() => s.local?.getItem(key) ?? null, null);
  if (raw === null) return null;
  const entry = safe(() => JSON.parse(raw) as unknown, null);
  if (isDated(entry) && entry.until > s.now()) return entry.value;
  safe(() => s.local?.removeItem(key), undefined);
  return null;
}

const isDated = (e: unknown): e is { value: string; until: number } =>
  typeof e === "object" &&
  e !== null &&
  typeof (e as { value?: unknown }).value === "string" &&
  typeof (e as { until?: unknown }).until === "number";

/** Until when a group is remembered on this device; null when it holds for this session only. */
export function rememberedUntil(group: DeviceGroup, s: DeviceStores = browserStores()): number | null {
  const raw = safe(() => s.local?.getItem(flagKey(group)) ?? null, null);
  if (raw === null) return null;
  const flag = safe(() => JSON.parse(raw) as { until?: unknown }, null);
  if (flag && typeof flag.until === "number" && flag.until > s.now()) return flag.until;
  // Run out: the group's values go with it.
  forgetGroup(group, s, false);
  return null;
}

/** The choice under a key: this session's, else one remembered on this device and not run out. */
export function readChoice(key: string, s: DeviceStores = browserStores()): string | null {
  const own = safe(() => s.session?.getItem(key) ?? null, null);
  const remembered = readDated(s, key);
  return own ?? remembered;
}

/** Keeps a choice for this session, and on this device too while its group is remembered. */
export function writeChoice(key: string, value: string, s: DeviceStores = browserStores()): void {
  safe(() => s.session?.setItem(key, value), undefined);
  const g = groupOf(key);
  const until = g ? rememberedUntil(g, s) : null;
  if (until) safe(() => s.local?.setItem(key, JSON.stringify({ value, until })), undefined);
}

/** Removes a choice from this session and from the device. */
export function removeChoice(key: string, s: DeviceStores = browserStores()): void {
  safe(() => s.session?.removeItem(key), undefined);
  safe(() => s.local?.removeItem(key), undefined);
}

export function readJsonChoice<T>(key: string, s: DeviceStores = browserStores()): T | null {
  const raw = readChoice(key, s);
  return raw === null ? null : safe(() => JSON.parse(raw) as T, null);
}

export const writeJsonChoice = (key: string, value: unknown, s: DeviceStores = browserStores()) =>
  writeChoice(key, JSON.stringify(value), s);

/** The keys of a group in a store (fixed keys and those with an id). */
function keysOf(group: DeviceGroup, store: Store | null): string[] {
  const keys = new Set(GROUP_KEYS[group]);
  const prefixes = GROUP_PREFIXES[group] ?? [];
  if (prefixes.length && store) {
    const n = safe(() => store.length, 0);
    for (let i = 0; i < n; i++) {
      const k = safe(() => store.key(i), null);
      if (k && prefixes.some((p) => k.startsWith(p))) keys.add(k);
    }
  }
  return [...keys];
}

function announce() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGED));
}

/**
 * "Remember on this device": from now on for REMEMBER_DAYS, this session's choices of the group
 * included. Turned off, the group's values leave the device; this session keeps them.
 */
export function setRemembered(group: DeviceGroup, on: boolean, s: DeviceStores = browserStores()): void {
  if (!on) return forgetGroup(group, s);
  const until = s.now() + REMEMBER_DAYS * DAY;
  safe(() => s.local?.setItem(flagKey(group), JSON.stringify({ until })), undefined);
  for (const key of keysOf(group, s.session)) {
    const value = safe(() => s.session?.getItem(key) ?? null, null);
    if (value !== null) safe(() => s.local?.setItem(key, JSON.stringify({ value, until })), undefined);
  }
  announce();
}

/** Removes a group's values from the device; this session keeps its own unless `session` is set. */
export function forgetGroup(group: DeviceGroup, s: DeviceStores = browserStores(), tell = true, session = false): void {
  safe(() => s.local?.removeItem(flagKey(group)), undefined);
  for (const key of keysOf(group, s.local)) safe(() => s.local?.removeItem(key), undefined);
  if (session) for (const key of keysOf(group, s.session)) safe(() => s.session?.removeItem(key), undefined);
  if (tell) announce();
}

/** "Forget on this device": every choice of every group, on the device and for this session. */
export function forgetAll(s: DeviceStores = browserStores()): void {
  for (const g of DEVICE_GROUPS) forgetGroup(g, s, false, true);
  announce();
}

/**
 * Once per page load (components/device-storage-tidy.tsx): values of these keys in localStorage
 * without a date (kept before ADR 0314) or past their date are removed, groups past their date too.
 */
export function migrateDeviceStorage(s: DeviceStores = browserStores()): void {
  for (const g of DEVICE_GROUPS) {
    const remembered = rememberedUntil(g, s) !== null;
    for (const key of keysOf(g, s.local)) {
      // A dated value without its group's "remember" isn't one the person asked to keep.
      if (!remembered) safe(() => s.local?.removeItem(key), undefined);
      else readDated(s, key);
    }
  }
}

/** A group's "remember" state for a switch: until when (null: this session only), and to change it. */
export function useRemembered(group: DeviceGroup): [number | null, (on: boolean) => void] {
  const [until, setUntil] = useState<number | null>(null);
  useEffect(() => {
    const read = () => setUntil(rememberedUntil(group));
    read();
    window.addEventListener(CHANGED, read);
    return () => window.removeEventListener(CHANGED, read);
  }, [group]);
  return [until, (on: boolean) => setRemembered(group, on)];
}
