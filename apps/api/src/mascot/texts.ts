import { z } from "zod";
import { isPrepared, LANGUAGES } from "@academy/contracts";
import { ProviderError } from "../integrations/http.js";
import type { DeepL } from "../integrations/deepl.js";

/*
 * The mascot's texts per language (ADR 0376), kept in step with the console's copy
 * (Academy-admin: apps/api/src/mascot-texts.ts): the text about the figure and each slot's alt
 * texts are written in a reference language and filled into the others by DeepL or by hand. Beside
 * the texts the manifest keeps where each came from (`persona.origin`, `stills.<slot>.altOrigin`)
 * and a fingerprint of the reference text it was made from. mascot.ts reads only the texts; a
 * manifest without an origin is read as before.
 */

const Language = z.string().regex(/^[a-z]{2}$/, "a two-letter language");
const Fingerprint = z.string().regex(/^[0-9a-f]{8}$/, "a fingerprint of eight hex digits");

/** At most this many languages per text (22 today, room for more). */
export const MAX_LANGUAGES = 40;

export const TextOrigin = z
  .object({
    reference: Language,
    languages: z
      .record(Language, z.object({ by: z.enum(["deepl", "hand"]), from: Fingerprint.optional() }).strict())
      .refine((l) => Object.keys(l).length <= MAX_LANGUAGES, `at most ${MAX_LANGUAGES} languages`),
  })
  .strict();
export type TextOrigin = z.infer<typeof TextOrigin>;

/** FNV-1a (32 bits) over the text's UTF-16 code units, line breaks as "\n", trimmed; the web's copy (lib/texts-per-language.ts) computes the same. */
export function fingerprint(text: string): string {
  const s = text.replace(/\r\n?/g, "\n").trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * The origin as stored beside `stored`: only languages that have a text, never the reference
 * itself. A text made from the reference as it was sent stays made from it as it is stored (the
 * figure's name filled in, lines and spaces tidied). None without a reference text.
 */
export function settleOrigin(
  origin: TextOrigin | undefined,
  sent: Record<string, string>,
  stored: Record<string, string>,
): TextOrigin | undefined {
  if (!origin || !stored[origin.reference]) return undefined;
  const sentPrint = fingerprint(sent[origin.reference] ?? "");
  const storedPrint = fingerprint(stored[origin.reference]!);
  const languages: TextOrigin["languages"] = {};
  for (const [language, o] of Object.entries(origin.languages)) {
    if (language === origin.reference || !stored[language]) continue;
    languages[language] = { by: o.by, ...(o.from ? { from: o.from === sentPrint ? storedPrint : o.from } : {}) };
  }
  return { reference: origin.reference, languages };
}

/** DeepL's target code for a language of the platform, or null when DeepL doesn't translate into it. */
export const deeplTarget = (code: string): string | null => (isPrepared(code) ? LANGUAGES[code].deepl : null);
/** DeepL's source code: the language without its variant ("EN", "PT"). */
export const deeplSource = (code: string): string | null => (isPrepared(code) ? code.toUpperCase() : null);

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const xmlUnescape = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
const regexEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The text as DeepL gets it: `{name}` and the figure's name inside <x>, which DeepL leaves as it is (integrations/deepl.ts). */
export function protectNames(text: string, names: string[]): string {
  const kept = ["{name}", ...names.map((n) => n.trim()).filter((n) => n.length >= 2)].sort(
    (a, b) => b.length - a.length,
  );
  const pattern = new RegExp(`(${kept.map(regexEscape).join("|")})`, "g");
  return text
    .split(pattern)
    .map((part, i) => (i % 2 ? `<x>${xmlEscape(part)}</x>` : xmlEscape(part)))
    .join("");
}
export const unprotect = (xml: string) => xmlUnescape(xml.replace(/<x>([\s\S]*?)<\/x>/g, (_, inner: string) => inner));

/** What a translation brought: the texts, the languages DeepL lacks, and those that failed. */
export interface Translated {
  texts: Record<string, string>;
  skipped: { language: string; reason: "unsupported" }[];
  failed: { language: string; message: string }[];
  chars: number;
}

/**
 * The text in each target language by DeepL, plain text, one request per language. The figure's
 * name stays as it is; a translation longer than `max` is cut to it (DeepL may lengthen a text).
 */
export async function translateText(
  deepl: DeepL,
  text: string,
  from: string,
  to: string[],
  opts: { names: string[]; max: number },
): Promise<Translated> {
  const source = deeplSource(from)!;
  const out: Translated = { texts: {}, skipped: [], failed: [], chars: 0 };
  const body = protectNames(text, opts.names);
  for (const language of [...new Set(to)].filter((l) => l !== from)) {
    const target = deeplTarget(language);
    if (!target) {
      out.skipped.push({ language, reason: "unsupported" });
      continue;
    }
    try {
      const [done] = await deepl.translate([body], { source, target, xml: true });
      out.texts[language] = unprotect(done!.text).replace(/\r\n?/g, "\n").trim().slice(0, opts.max);
      out.chars += text.length;
    } catch (err) {
      if (!(err instanceof ProviderError)) throw err;
      out.failed.push({ language, message: err.message.slice(0, 300) });
    }
  }
  return out;
}
