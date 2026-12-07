import { z } from "zod";

/**
 * Every language the portal is prepared for: the EU languages that DeepL translates and a speech
 * provider speaks. Irish and Maltese are left out on purpose: no speech provider speaks them, so a
 * learner could not do everything in them. Prepared means: in the language table, the database and
 * the translation run; not offered anywhere until it joins `locales`.
 */
export const preparedLocales = [
  "en",
  "de",
  "fr",
  "es",
  "it",
  "nl",
  "pl",
  "pt",
  "ro",
  "hu",
  "bg",
  "hr",
  "cs",
  "da",
  "fi",
  "el",
  "lv",
  "sk",
  "sl",
  "sv",
  "et",
  "lt",
] as const;
export type PreparedLocale = (typeof preparedLocales)[number];
export const isPrepared = (v: unknown): v is PreparedLocale =>
  typeof v === "string" && (preparedLocales as readonly string[]).includes(v);

/**
 * The languages in use: English, German, French, Spanish, Italian and Estonian,
 * for the portal, the website and content. Requests may carry only these, and choices offer only
 * these. Another prepared language joins by being added here, after its translation run.
 */
export const locales = ["en", "de", "fr", "es", "it", "et"] as const satisfies readonly PreparedLocale[];
export const Locale = z.enum(locales);
export type Locale = z.infer<typeof Locale>;
export const isLocale = (v: unknown): v is Locale =>
  typeof v === "string" && (locales as readonly string[]).includes(v);

/**
 * Languages whose fixed texts are written: the web catalogs and the server's mails, documents and
 * messages. Only these are offered in the language choice; a person who keeps another language sees
 * English until its translation run. Adding one here makes TypeScript ask for it in every text table.
 */
export const textLocales = ["en", "de", "fr", "es", "it", "et"] as const satisfies readonly Locale[];
export type TextLocale = (typeof textLocales)[number];
export const isTextLocale = (v: unknown): v is TextLocale =>
  typeof v === "string" && (textLocales as readonly string[]).includes(v);
/** The language a text table answers in: the locale itself once its texts are written, else English. */
export const textLocale = (v: string | null | undefined): TextLocale => (isTextLocale(v) ? v : "en");

/**
 * Speech output per provider, as the providers list it (as of November 2026): OpenAI's TTS reads every one;
 * Mistral's Voxtral has ready voices for some, needs an own (cloned) voice for others and does not
 * read Estonian and Lithuanian at all.
 */
export type MistralSpeech = "voices" | "own_voice" | false;

export interface LanguageInfo {
  /** The name in the language itself, for the language choice. */
  native: string;
  /** The English name, for prompts and logs. */
  english: string;
  /** BCP 47 tag for dates, numbers and `lang` attributes. */
  tag: string;
  /** DeepL target code. */
  deepl: string;
  speech: { openai: boolean; mistral: MistralSpeech };
}

export const LANGUAGES: Record<PreparedLocale, LanguageInfo> = {
  en: {
    native: "English",
    english: "English",
    tag: "en-GB",
    deepl: "EN-GB",
    speech: { openai: true, mistral: "voices" },
  },
  de: { native: "Deutsch", english: "German", tag: "de-DE", deepl: "DE", speech: { openai: true, mistral: "voices" } },
  fr: { native: "Français", english: "French", tag: "fr-FR", deepl: "FR", speech: { openai: true, mistral: "voices" } },
  es: { native: "Español", english: "Spanish", tag: "es-ES", deepl: "ES", speech: { openai: true, mistral: "voices" } },
  it: {
    native: "Italiano",
    english: "Italian",
    tag: "it-IT",
    deepl: "IT",
    speech: { openai: true, mistral: "voices" },
  },
  nl: {
    native: "Nederlands",
    english: "Dutch",
    tag: "nl-NL",
    deepl: "NL",
    speech: { openai: true, mistral: "voices" },
  },
  pl: { native: "Polski", english: "Polish", tag: "pl-PL", deepl: "PL", speech: { openai: true, mistral: "voices" } },
  pt: {
    native: "Português",
    english: "Portuguese",
    tag: "pt-PT",
    deepl: "PT-PT",
    speech: { openai: true, mistral: "voices" },
  },
  ro: { native: "Română", english: "Romanian", tag: "ro-RO", deepl: "RO", speech: { openai: true, mistral: "voices" } },
  hu: {
    native: "Magyar",
    english: "Hungarian",
    tag: "hu-HU",
    deepl: "HU",
    speech: { openai: true, mistral: "voices" },
  },
  bg: {
    native: "Български",
    english: "Bulgarian",
    tag: "bg-BG",
    deepl: "BG",
    speech: { openai: true, mistral: "own_voice" },
  },
  hr: {
    native: "Hrvatski",
    english: "Croatian",
    tag: "hr-HR",
    deepl: "HR",
    speech: { openai: true, mistral: "own_voice" },
  },
  cs: {
    native: "Čeština",
    english: "Czech",
    tag: "cs-CZ",
    deepl: "CS",
    speech: { openai: true, mistral: "own_voice" },
  },
  da: { native: "Dansk", english: "Danish", tag: "da-DK", deepl: "DA", speech: { openai: true, mistral: "own_voice" } },
  fi: {
    native: "Suomi",
    english: "Finnish",
    tag: "fi-FI",
    deepl: "FI",
    speech: { openai: true, mistral: "own_voice" },
  },
  el: {
    native: "Ελληνικά",
    english: "Greek",
    tag: "el-GR",
    deepl: "EL",
    speech: { openai: true, mistral: "own_voice" },
  },
  lv: {
    native: "Latviešu",
    english: "Latvian",
    tag: "lv-LV",
    deepl: "LV",
    speech: { openai: true, mistral: "own_voice" },
  },
  sk: {
    native: "Slovenčina",
    english: "Slovak",
    tag: "sk-SK",
    deepl: "SK",
    speech: { openai: true, mistral: "own_voice" },
  },
  sl: {
    native: "Slovenščina",
    english: "Slovenian",
    tag: "sl-SI",
    deepl: "SL",
    speech: { openai: true, mistral: "own_voice" },
  },
  sv: {
    native: "Svenska",
    english: "Swedish",
    tag: "sv-SE",
    deepl: "SV",
    speech: { openai: true, mistral: "own_voice" },
  },
  et: { native: "Eesti", english: "Estonian", tag: "et-EE", deepl: "ET", speech: { openai: true, mistral: false } },
  lt: {
    native: "Lietuvių",
    english: "Lithuanian",
    tag: "lt-LT",
    deepl: "LT",
    speech: { openai: true, mistral: false },
  },
};

/** English name of a language code for prompts; codes outside the list are named by `Intl`, else returned as they are. */
export function languageName(code: string | null | undefined): string {
  if (!code) return "English";
  const known = LANGUAGES[code as PreparedLocale];
  if (known) return known.english;
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * Whether a speech provider reads a language aloud (ADR 0238): OpenAI, Azure and ElevenLabs read all of them,
 * an own OpenAI-compatible server is taken at its word, Mistral reads its ready voices and an own
 * voice only when its voice list has one of that language. Codes outside the list: as the voice
 * list says (Mistral) or yes (the others). Language models without speech read nothing.
 */
export function readsAloud(vendor: string, language: string, voiceLanguages?: readonly string[] | null): boolean {
  const code = language.slice(0, 2).toLowerCase();
  if (vendor === "openai" || vendor === "azure" || vendor === "elevenlabs" || vendor === "compatible") return true;
  if (vendor !== "mistral") return false;
  const mistral = isPrepared(code) ? LANGUAGES[code].speech.mistral : "own_voice";
  return mistral === "voices" || (mistral === "own_voice" && !!voiceLanguages?.includes(code));
}
