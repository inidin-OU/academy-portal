"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import en from "./messages/en";
import { format, type Values } from "./format";
import type { Paths, Widen } from "./types";
import { LANGUAGES, locales, textLocales, type TextLocale } from "@academy/contracts";
import { readChoice, writeChoice } from "@/lib/device-storage";
import { browserZone, civilNoon, dayIn, viewerZone } from "@/lib/time-zone";

export type Messages = Widen<typeof en>;
export type MessageKey = Paths<typeof en>;

/** Interface languages offered: those whose texts are written (contracts `textLocales`); the others of the 22 follow one by one. */
export const LOCALES = textLocales;
export type Locale = TextLocale;
/** Each language named in itself, so people find theirs. */
export const LOCALE_NAMES = Object.fromEntries(LOCALES.map((l) => [l, LANGUAGES[l].native])) as Record<Locale, string>;

/** Languages content can be written in (courses, kits, the course factory): the languages in use, also before their interface is written. */
export const CONTENT_LANGUAGES = locales;
/** A language code by its own name, e.g. "Eesti"; unknown codes as they are, upper case. */
export const languageLabel = (code: string) => LANGUAGES[code as keyof typeof LANGUAGES]?.native ?? code.toUpperCase();

const STORAGE_KEY = "academy.locale";
const loaders: Record<Locale, () => Promise<Messages>> = {
  en: async () => en,
  de: () => import("./messages/de").then((m) => m.default),
  fr: () => import("./messages/fr").then((m) => m.default),
  es: () => import("./messages/es").then((m) => m.default),
  it: () => import("./messages/it").then((m) => m.default),
  et: () => import("./messages/et").then((m) => m.default),
};

export const isLocale = (v: unknown): v is Locale =>
  typeof v === "string" && (LOCALES as readonly string[]).includes(v);

/**
 * This session's choice (on this device only when asked, ADR 0314), else the language of the
 * account signed in here (lib/auth.tsx keeps the sign-in), else the browser's preferred languages,
 * else English.
 */
function detect(): Locale {
  const stored = readChoice(STORAGE_KEY);
  if (isLocale(stored)) return stored;
  try {
    const signedIn = (
      JSON.parse(localStorage.getItem("academy.session") ?? "null") as { user?: { locale?: unknown } } | null
    )?.user?.locale;
    if (isLocale(signedIn)) return signedIn;
  } catch {}
  for (const lang of typeof navigator === "undefined" ? [] : (navigator.languages ?? [navigator.language])) {
    const base = lang.toLowerCase().split("-")[0];
    if (isLocale(base)) return base;
  }
  return "en";
}

function lookup(messages: Messages, key: string): string | undefined {
  let node: unknown = messages;
  for (const part of key.split(".")) node = (node as Record<string, unknown> | undefined)?.[part];
  return typeof node === "string" ? node : undefined;
}

export interface I18n {
  locale: Locale;
  /** Changes the language now and keeps it for this session (on this device only when asked; the caller saves it to the account). */
  setLocale(locale: Locale): void;
  t(key: MessageKey, values?: Values): string;
  /** For keys built at runtime (e.g. error codes); undefined when missing. */
  maybe(key: string, values?: Values): string | undefined;
  /**
   * An instant's date, time or both, in the viewer's zone (ADR 0535 addendum Z6). `date` takes a calendar day
   * (`YYYY-MM-DD`) too and shows that day, the same in every zone.
   */
  date(value: string | Date, style?: "short" | "long"): string;
  dateTime(value: string | Date): string;
  time(value: string | Date): string;
  /** A calendar day (`YYYY-MM-DD`, a date alone such as a deadline's): that day, the same in every zone. */
  day(value: string, style?: "short" | "long"): string;
  /** Today in the viewer's zone, as `YYYY-MM-DD`. */
  today(): string;
  /** The calendar day (`YYYY-MM-DD`) of an instant in the viewer's zone. */
  dayOf(value: string | Date): string;
  /** An instant with Intl options of its own (a short month, seconds), in the viewer's zone. */
  formatAt(value: string | Date, options: Intl.DateTimeFormatOptions): string;
  /** An instant in another person's `zone` (their deadline's day, ADR 0535 addendum Z6), with Intl options. */
  formatIn(value: string | Date, zone: string, options: Intl.DateTimeFormatOptions): string;
  /** The zone times are shown in: the one the person chose, else the device's. */
  zone: string;
  /** Takes the zone the signed-in person chose (null: automatic, the device's). */
  setZone(chosen: string | null): void;
  number(value: number, options?: Intl.NumberFormatOptions): string;
  relative(value: string | Date): string;
}

/** An instant with Intl options of its own, in the viewer's zone: for formatters outside a component. */
export type FormatAt = I18n["formatAt"];

const I18nContext = createContext<I18n | null>(null);
/** Whether the language of this visitor is loaded (true outside the provider, e.g. in tests). */
const LanguageReady = createContext(true);

/** A calendar day without a time: a date alone, such as a deadline's or a plan's last day. */
const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;

interface Zone {
  /** Undefined until mounted: the server renders no dates, and the browser's zone is known only then. */
  zone: string | undefined;
  setZone(chosen: string | null): void;
}

/** The translate and format functions for one language and its messages, showing times in `zone`. */
export function makeI18n(locale: Locale, messages: Messages, setLocale: (locale: Locale) => void, z: Zone): I18n {
  const maybe = (key: string, values?: Values) => {
    const message = lookup(messages, key) ?? lookup(en, key);
    return message === undefined ? undefined : format(locale, message, values);
  };
  const toDate = (v: string | Date) => (typeof v === "string" ? new Date(v) : v);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const timeZone = z.zone;
  const dateStyle = (style: "short" | "long") => (style === "long" ? "long" : "medium");
  return {
    locale,
    setLocale,
    maybe,
    t: (key, values) => maybe(key, values) ?? key,
    date: (v, style = "short") =>
      typeof v === "string" && CALENDAR_DAY.test(v)
        ? civilNoon(v).toLocaleDateString(locale, { dateStyle: dateStyle(style), timeZone: "UTC" })
        : toDate(v).toLocaleDateString(locale, { dateStyle: dateStyle(style), timeZone }),
    dateTime: (v) => toDate(v).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short", timeZone }),
    time: (v) => toDate(v).toLocaleTimeString(locale, { timeStyle: "short", timeZone }),
    day: (v, style = "short") =>
      civilNoon(v).toLocaleDateString(locale, { dateStyle: dateStyle(style), timeZone: "UTC" }),
    today: () => dayIn(timeZone ?? browserZone()),
    dayOf: (v) => dayIn(timeZone ?? browserZone(), toDate(v)),
    formatAt: (v, options) => toDate(v).toLocaleString(locale, { ...options, timeZone }),
    formatIn: (v, zone, options) => toDate(v).toLocaleString(locale, { ...options, timeZone: zone }),
    zone: timeZone ?? browserZone(),
    setZone: z.setZone,
    number: (n, options) => new Intl.NumberFormat(locale, options).format(n),
    relative: (v) => {
      const seconds = (toDate(v).getTime() - Date.now()) / 1000;
      const abs = Math.abs(seconds);
      if (abs < 60) return rtf.format(Math.round(seconds), "second");
      if (abs < 3600) return rtf.format(Math.round(seconds / 60), "minute");
      if (abs < 86400) return rtf.format(Math.round(seconds / 3600), "hour");
      return rtf.format(Math.round(seconds / 86400), "day");
    },
  };
}

export function I18nProvider({ children }: { children: ReactNode }) {
  // Render public content on the server as well. Hydration starts with the same English
  // messages; the saved/browser preference is applied immediately after mounting.
  const [locale, setLocaleState] = useState<Locale>("en");
  const [messages, setMessages] = useState<Messages>(en);
  const [ready, setReady] = useState(false);
  const [chosenZone, setChosenZone] = useState<string | null>(null);
  const setZone = useCallback((chosen: string | null) => setChosenZone(chosen), []);
  // Known once the visitor's language is loaded, right after mounting (the browser's zone is known only there).
  const zone = ready ? viewerZone(chosenZone) : undefined;

  const apply = useCallback(async (next: Locale) => {
    const loaded = await loaders[next]().catch(() => en);
    setMessages(loaded);
    setLocaleState(next);
    setReady(true);
    document.documentElement.lang = next;
  }, []);

  useEffect(() => {
    void apply(detect());
  }, [apply]);

  const setLocale = useCallback(
    (next: Locale) => {
      writeChoice(STORAGE_KEY, next);
      void apply(next);
    },
    [apply],
  );

  const value = useMemo(
    () => makeI18n(locale, messages, setLocale, { zone, setZone }),
    [locale, messages, setLocale, zone, setZone],
  );

  return (
    <I18nContext.Provider value={value}>
      <LanguageReady.Provider value={ready}>{children}</LanguageReady.Provider>
    </I18nContext.Provider>
  );
}

/**
 * True once the visitor's own language is loaded (it loads right after the first render). Pages that
 * turn an early answer into text, such as a 404 into "not found", wait for it, or that text stays
 * English.
 */
export function useLanguageReady(): boolean {
  return useContext(LanguageReady);
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}

/** Shorthand for the translate function. */
export const useT = () => useI18n().t;
