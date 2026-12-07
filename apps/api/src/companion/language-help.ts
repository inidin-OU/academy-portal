/**
 * Questions about a language (ADR 0219 addendum): "How do you say … in French?", "What does … mean?",
 * "Übersetze …". The companion answers them directly, never with "no course covers this", and
 * offers the language trainer; only a bigger wish (a trip to prepare, a course) is about courses.
 */

import { locales, textLocales } from "@academy/contracts";

/** The languages a question can name, by their names in the portal's languages. */
const CODES = [...new Set([...locales, "no", "tr", "ru", "uk", "ar", "zh", "ja", "ko"])];
/** The asking patterns below cover these; a language joins with its patterns once its texts are written. */
const PORTAL = textLocales;

/** Every name a language goes by in the portal's languages, lower case, with its code. */
const NAMES: { name: string; code: string }[] = (() => {
  const out: { name: string; code: string }[] = [];
  for (const locale of PORTAL) {
    let names: Intl.DisplayNames;
    try {
      names = new Intl.DisplayNames([locale], { type: "language" });
    } catch {
      continue;
    }
    for (const code of CODES) {
      const name = names.of(code)?.toLowerCase();
      if (name && name !== code) out.push({ name, code });
    }
  }
  // Longer names first, so "portugiesisch" isn't read as something shorter.
  return out.sort((a, b) => b.name.length - a.name.length);
})();

/** Asking how something is said, what it means, or for a translation, in the portal's languages. */
const ASKING = [
  /\bwie (sagt|schreibt|spricht) man\b/,
  /\bwas (heißt|heisst|bedeutet)\b/,
  /übersetz/,
  /\bhow (do|would) (you|i) (say|write|pronounce)\b/,
  /\bwhat does .+ mean\b/,
  /\btranslat/,
  /\bcomment (dit-on|on dit|dire|prononce)\b/,
  /\bque (veut dire|signifie)\b/,
  /\btradui/,
  /\bcómo se (dice|escribe|pronuncia)\b/,
  /\bqué (significa|quiere decir)\b/,
  /\btraduc/,
  /\bcome si (dice|scrive|pronuncia)\b/,
  /\bcosa (significa|vuol dire)\b/,
  /\btradu[cr]/,
  /\bkuidas (öelda|öeldakse|kirjutada|kirjutatakse|hääldada|hääldatakse)\b/,
  /\b(mida|mis) tähenda(b|vad)\b/,
  /\bmis on .+ tähendus/,
  /\bkuidas on .+ keeles\b/,
  /\btõl(gi|ki|ge)/,
];

/** Words of a bigger wish: courses, lessons, a trip, an exam, a certificate. */
const BIGGER =
  /\b(kurs|course|cours|curso|corso|lektion|lesson|leçon|lección|lezione|reise|reis|trip|travel|voyage|viaje|viaggio|prüfung|exam|examen|esame|eksam|zertifikat|certificat|certifica|sertifikaat)/;

/**
 * Naming a language after "auf/in/en/em": "auf Französisch", "in French", "en français"; in Estonian
 * before "keeles"/"keelde": "prantsuse keeles".
 */
const NAMING = /(?:(?<=\b(?:auf|in|en|em|im)\s+)|(?<!\p{L})(?=\p{L}+\s+keel(?:es|de)\b))(\p{L}+)/gu;

/**
 * Whether the text asks for help with a language other than the person's own, and which (null:
 * it doesn't say). Undefined when it isn't such a question.
 */
export function languageHelp(text: string, own: string): { language: string | null } | undefined {
  const t = text.toLowerCase().normalize("NFC");
  let named: string | null = null;
  for (const m of t.matchAll(NAMING)) {
    const hit = NAMES.find((n) => m[1] === n.name || m[1]!.startsWith(n.name));
    if (hit && hit.code !== own.slice(0, 2)) {
      named = hit.code;
      break;
    }
  }
  // Asking how something is said or what it means, or a question naming a language; a long text, or
  // one about courses, a trip or an exam, is a wish for the course search, not a quick question.
  if (t.length > 300 || BIGGER.test(t)) return undefined;
  const asking = ASKING.some((r) => r.test(t)) || (named !== null && t.includes("?"));
  return asking ? { language: named } : undefined;
}

/** What the companion does with such a question: answer it, mark the language, offer to practise. */
export function languageHelpBlock(
  language: string | null,
  own: string,
  languageName: (code: string) => string,
): string {
  const other = language ? languageName(language) : "the language asked about";
  const marks = language
    ? ` Mark every passage in ${other} as ⟦${language}⟧…⟦/${language}⟧ (also a single word or phrase), so it is read with ${other} pronunciation; the marks are not shown.`
    : "";
  return [
    `<language-help>The learner asks how to say or understand something in ${other}. Answer it directly and briefly in ${languageName(own)}: the ${other}, its meaning, and how it is used if that helps.`,
    `Don't mention courses and don't say that no course covers it: this is a quick language question, not a course topic.`,
    `Put the ${other} in a sentence of its own, never inside a ${languageName(own)} sentence.${marks}`,
    `Close with one short sentence offering to practise it in the language trainer. Only if they want to prepare something bigger (a trip, an exam, a course), look for courses as usual.</language-help>`,
  ].join(" ");
}
