/**
 * The voices of speech output (ADR 0118): a vendor's list as speakers to choose, and the voice and mood a listener
 * gets. Pure functions over the lists, kept apart from the routed calls in audio.ts.
 */
import {
  AI_SPEECH_MOODS,
  MISTRAL_DEFAULT_VOICE,
  type AiSpeechPurpose,
  type AiVoiceOption,
  type AiVendor,
} from "@academy/contracts";

/**
 * Mistral's older voices: one id per speaker and mood, `<language>_<speaker>_<mood>` (en_paul_happy,
 * gb_jane_sarcasm).
 */
const VOXTRAL2 = /^([a-z]{2})_([a-z]+)_([a-z]+)$/;
/** A speaker of those, as we keep it (en_paul): with no list at hand it reads neutral. */
export const VOXTRAL2_SPEAKER = /^[a-z]{2}_[a-z]+$/;

/** The moods Mistral's newer voices take as a mark in the text, `[emotion=<mood>]`. */
const EMOTION_TAGS = new Set([
  "amused",
  "angry",
  "anxious",
  "apologetic",
  "appreciative",
  "assertive",
  "bored",
  "calm",
  "confident",
  "confused",
  "critical",
  "curious",
  "determined",
  "disappointed",
  "disgusted",
  "excited",
  "frustrated",
  "grateful",
  "happy",
  "hopeful",
  "playful",
  "proud",
  "reflective",
  "resigned",
  "sad",
  "sarcastic",
  "skeptical",
  "somber",
  "surprised",
  "tense",
  "tired",
  "urgent",
  "warm",
  "wistful",
]);
/** Where those marks are known (English) or expected (the others) to work. */
const TAG_LANGUAGES = new Set(["en", "fr", "de", "es", "it", "pt", "hi"]);

/** A language as two letters: en_us → en; Mistral's "gb" voices are English. */
const twoLetters = (l: string) => {
  const code = l.toLowerCase().slice(0, 2);
  return code === "gb" ? "en" : code;
};
const languagesOf = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? [...new Set(raw.filter((l): l is string => typeof l === "string" && l.length >= 2).map(twoLetters))]
    : [];
const capitalised = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A voice as a vendor lists it. */
type ListedVoice = { id?: unknown; slug?: unknown; name?: unknown; languages?: unknown; type?: unknown };

/** The id a listed voice is asked for by; null without one. */
function voiceId(o: ListedVoice): string | null {
  // Mistral's presets are asked for by their slug (voice_481, gb_jane_neutral), saved voices by their id.
  return typeof o.slug === "string" && o.slug ? o.slug : typeof o.id === "string" && o.id ? o.id : null;
}

/** One of Mistral's older voices (`<language>_<speaker>_<mood>`) as a mood of its speaker, who is added if new. */
function addMood(out: Map<string, AiVoiceOption>, older: RegExpExecArray, languages: string[]): void {
  const key = `${older[1]}_${older[2]}`;
  const speaker = out.get(key) ?? {
    id: key,
    label: capitalised(older[2]!),
    languages: [twoLetters(older[1]!)],
    moods: [],
  };
  speaker.languages = [...new Set([...(speaker.languages ?? []), ...languages])];
  if (!speaker.moods!.includes(older[3]!)) speaker.moods!.push(older[3]!);
  out.set(key, speaker);
}

/** A voice listed as it is: its name where it has another, its languages, and Mistral's marks and own voices. */
function newerVoice(id: string, o: ListedVoice, languages: string[], vendor: AiVendor): AiVoiceOption {
  return {
    id,
    ...(typeof o.name === "string" && o.name && o.name !== id ? { label: o.name } : {}),
    ...(languages.length ? { languages } : {}),
    ...(vendor === "mistral" ? { tags: true } : {}),
    // A voice saved in the account (cloned from a recording) is a real person's (ADR 0315).
    ...(vendor === "mistral" && mistralOwnVoice(o) ? { own: true } : {}),
  };
}

/**
 * A vendor's list as speakers to choose: Mistral's older voices, one per speaker and mood, become
 * one speaker with its moods; its newer ones (and one's own) take any mood as a mark.
 */
export function speakers(raw: unknown[], vendor: AiVendor): AiVoiceOption[] {
  const out = new Map<string, AiVoiceOption>();
  for (const v of raw) {
    if (typeof v === "string") {
      if (v && !out.has(v)) out.set(v, { id: v });
      continue;
    }
    if (!v || typeof v !== "object") continue;
    const o = v as ListedVoice;
    const id = voiceId(o);
    if (!id) continue;
    const languages = languagesOf(o.languages);
    const older = vendor === "mistral" ? VOXTRAL2.exec(id) : null;
    if (older) {
      addMood(out, older, languages);
      continue;
    }
    if (out.has(id)) continue;
    out.set(id, newerVoice(id, o, languages, vendor));
  }
  for (const v of out.values()) v.moods?.sort();
  return [...out.values()];
}

/** Mistral: a saved voice of the account (made from a recording), not one of its presets. */
export const mistralOwnVoice = (o: { slug?: unknown; type?: unknown }) =>
  !(typeof o.slug === "string" && o.slug) && typeof o.type === "string" && /custom|saved|clone|user/i.test(o.type);

/** What a voice wish comes to: the voice id to send, and the mark to put before the text. */
export interface PickedVoice {
  voice: string | null;
  mark: string;
  /** The speaker it is (as listed), when known. */
  speaker: string | null;
}

/** What the listener wants of a voice: their language, the task's mood and their own speaker. */
export interface VoiceWish {
  /** The listener's language, two letters. */
  language?: string;
  /** The task, for its mood. */
  purpose?: AiSpeechPurpose;
  /** The listener's own choice of speaker for this provider. */
  chosen?: string | null;
}

/**
 * The voice to read with (ADR 0118). Other vendors: the listener's choice, else the provider's;
 * their tone comes on its own. Mistral: the listener's speaker, else the provider's when it speaks
 * the listener's language, else one that does, else the provider's (English, neutral, when none
 * is named); then the task's mood, as the speaker's variant (older voices) or as a mark in the
 * text (newer ones, in the languages the marks work in). A voice not in the list is used as given.
 */
export function pickVoice(
  vendor: AiVendor,
  providerVoice: string | null,
  catalog: AiVoiceOption[] | null,
  wish: VoiceWish = {},
): PickedVoice {
  if (vendor === "azure") return azureVoiceFor(providerVoice, catalog, wish);
  if (vendor !== "mistral") return listedVoiceFor(providerVoice, catalog, wish);
  return mistralVoiceFor(providerVoice, catalog, wish);
}

/** Other vendors: the listener's choice, else the provider's; their tone comes on its own. */
function listedVoiceFor(providerVoice: string | null, catalog: AiVoiceOption[] | null, wish: VoiceWish): PickedVoice {
  // A voice listed with languages that don't include the one wanted gives way to one that does (ADR 0204).
  const chosen = wish.chosen ?? providerVoice;
  const lang = wish.language?.slice(0, 2);
  const own = catalog?.find((v) => v.id === chosen);
  const other =
    lang && own?.languages?.length && !own.languages.includes(lang)
      ? catalog?.find((v) => v.languages?.includes(lang))
      : undefined;
  return other ? { voice: other.id, mark: "", speaker: other.id } : { voice: chosen, mark: "", speaker: chosen };
}

/** Mistral: the speaker (see `pickVoice`), then the task's mood as its variant or as a mark in the text. */
function mistralVoiceFor(providerVoice: string | null, catalog: AiVoiceOption[] | null, wish: VoiceWish): PickedVoice {
  const list = catalog ?? [];
  const find = (id: string) =>
    list.find((v) => v.id === id) ??
    list.find((v) => v.moods?.length && id.startsWith(`${v.id}_`) && v.moods.includes(id.slice(v.id.length + 1)));
  const asGiven = (id: string): PickedVoice => ({
    voice: catalog === null && VOXTRAL2_SPEAKER.test(id) ? `${id}_neutral` : id,
    mark: "",
    speaker: id,
  });
  const lang = wish.language;
  let speaker: AiVoiceOption | undefined;
  if (wish.chosen) {
    speaker = find(wish.chosen);
    if (!speaker) return asGiven(wish.chosen);
  } else {
    const own = find(providerVoice ?? MISTRAL_DEFAULT_VOICE);
    const inLanguage = lang ? list.find((v) => v.languages?.includes(lang)) : undefined;
    if (own && (!lang || !inLanguage || !own.languages?.length || own.languages.includes(lang))) speaker = own;
    else if (inLanguage) speaker = inLanguage;
    else return asGiven(providerVoice ?? MISTRAL_DEFAULT_VOICE);
  }
  return inMood(speaker, wish);
}

/** A speaker in the task's mood: its variant for the mood (older voices), else a mark where marks work. */
function inMood(speaker: AiVoiceOption, wish: VoiceWish): PickedVoice {
  const lang = wish.language;
  const moods = wish.purpose ? AI_SPEECH_MOODS[wish.purpose] : ["neutral"];
  if (speaker.moods?.length) {
    const mood =
      moods.find((m) => speaker.moods!.includes(m)) ??
      (speaker.moods.includes("neutral") ? "neutral" : speaker.moods[0]!);
    return { voice: `${speaker.id}_${mood}`, mark: "", speaker: speaker.id };
  }
  const tag = speaker.tags && (!lang || TAG_LANGUAGES.has(lang)) ? moods.find((m) => EMOTION_TAGS.has(m)) : undefined;
  return { voice: speaker.id, mark: tag ? `[emotion=${tag}]` : "", speaker: speaker.id };
}

/**
 * Azure's voices are per locale (de-DE-KatjaNeural): the person's own or the provider's where it
 * speaks the language wanted, else the first of that locale, else of that language (ADR 0204).
 */
function azureVoiceFor(providerVoice: string | null, catalog: AiVoiceOption[] | null, wish: VoiceWish): PickedVoice {
  const lang = wish.language;
  const speaks = (id: string | null | undefined): id is string =>
    !!id && (!lang || id.toLowerCase().startsWith(`${lang.toLowerCase()}-`));
  const list = catalog ?? [];
  const pick =
    [wish.chosen, providerVoice].find(speaks) ??
    (lang
      ? (
          list.find((v) => v.id.toLowerCase().startsWith(`${lang.toLowerCase()}-`)) ??
          list.find((v) => v.languages?.includes(lang.slice(0, 2)))
        )?.id
      : undefined) ??
    wish.chosen ??
    providerVoice;
  return { voice: pick ?? null, mark: "", speaker: pick ?? null };
}
