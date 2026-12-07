import { looksLikeName, nounLike } from "./people.js";

/**
 * The sender of a text the assistant writes is the person's to name, never someone from the
 * documents (ADR 0540, quality strategy rule 5, test classes ROLE-01 to ROLE-03). The prompt says so
 * (`RULES.sender`, ADR 0496); this is the server's own check of the finished text, which doesn't
 * trust the prompt alone.
 *
 * It looks only where a text says who writes it: the self-introduction ("mein Name ist …", "I am …")
 * and the signature under a closing ("Viele Grüße" and the lines below it). A name there that stands
 * in the material the model was given (a person of the documents, or a `[Person n]` placeholder for
 * one) and that the person didn't name themself is replaced by a placeholder in the person's
 * language. Anywhere else a name from the documents stays: saying what a person of the documents did
 * is a legitimate part of an answer, and forbidding every foreign name would be wrong.
 *
 * Nothing here decides access: who may read what still comes only from `users.roles` and the
 * source's principals (ADR 0020, ADR 0509). A sender or a practice role is text, never a right.
 */

/** The placeholder for a sender left open, in the person's language. */
const PLACEHOLDER: Record<string, string> = {
  en: "[Your name]",
  de: "[Ihr Name]",
  fr: "[Votre nom]",
  es: "[Su nombre]",
  it: "[Il Suo nome]",
  et: "[Teie nimi]",
};

/**
 * A draft's places for its sender (ADR 0540): the model writes these, the server fills them in from
 * the sender the person chose, so the model never learns a name or a role.
 */
export const SENDER_TOKEN = "{{SENDER}}";
export const ROLE_TOKEN = "{{ROLE}}";
export const SIGNATURE_TOKEN = "{{SIGNATURE}}";

export const senderPlaceholder = (language: string | null | undefined): string =>
  PLACEHOLDER[(language ?? "").slice(0, 2).toLowerCase()] ?? "[Your name]";

/** A placeholder for a person removed from a document (ADR 0466): always someone of the documents. */
const PERSON_PLACEHOLDER = /^\[Person \d+\]$/;

/**
 * Closings in the six languages of the interface: a line that is one of them (maybe with a comma, or
 * with the name after it on the same line) starts the signature.
 */
const CLOSINGS = [
  // de
  "viele grüße",
  "beste grüße",
  "liebe grüße",
  "herzliche grüße",
  "freundliche grüße",
  "mit freundlichen grüßen",
  "mit besten grüßen",
  "mit herzlichen grüßen",
  "mit freundlichem gruß",
  "schöne grüße",
  "gruß",
  "grüße",
  "mfg",
  // en
  "best regards",
  "kind regards",
  "warm regards",
  "regards",
  "best wishes",
  "best",
  "sincerely",
  "yours sincerely",
  "yours faithfully",
  "yours",
  "cheers",
  "thanks",
  "many thanks",
  "thank you",
  // fr
  "cordialement",
  "bien cordialement",
  "bien à vous",
  "salutations",
  "meilleures salutations",
  "sincères salutations",
  "amicalement",
  // es
  "saludos",
  "un saludo",
  "saludos cordiales",
  "atentamente",
  "cordialmente",
  "un cordial saludo",
  // it
  "cordiali saluti",
  "distinti saluti",
  "saluti",
  "un saluto",
  "a presto",
  // et
  "lugupidamisega",
  "parimate soovidega",
  "tervitustega",
  "parimat",
  "tervitades",
];
const CLOSING = new RegExp(
  `^(?:${CLOSINGS.sort((a, b) => b.length - a.length)
    .map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"))
    .join("|")})(?![\\p{L}\\p{N}])\\s*[,.!]?\\s*(.*)$`,
  "iu",
);

/**
 * Phrases by which a writer names themself. `strong` ones only ever introduce a name; after the
 * others ("ich bin", "I am") a noun can follow just as well ("ich bin Ansprechpartner"), so there a
 * word the material uses with an article is taken for a noun, not a name.
 */
const INTRODUCTIONS: { re: RegExp; strong: boolean }[] = [
  { re: /\bmein\s+Name\s+ist\s+/giu, strong: true },
  { re: /\bich\s+heiße\s+/giu, strong: true },
  { re: /\bich\s+bin\s+/giu, strong: false },
  { re: /\bmy\s+name\s+is\s+/giu, strong: true },
  { re: /\bI\s+am\s+/gu, strong: false },
  { re: /\bI['’]m\s+/gu, strong: false },
  { re: /\bje\s+m['’]appelle\s+/giu, strong: true },
  { re: /\bmon\s+nom\s+est\s+/giu, strong: true },
  { re: /\bje\s+suis\s+/giu, strong: false },
  { re: /\bme\s+llamo\s+/giu, strong: true },
  { re: /\bmi\s+nombre\s+es\s+/giu, strong: true },
  { re: /\bsoy\s+/giu, strong: false },
  { re: /\bmi\s+chiamo\s+/giu, strong: true },
  { re: /\bil\s+mio\s+nome\s+è\s+/giu, strong: true },
  { re: /\bsono\s+/giu, strong: false },
  { re: /\bminu\s+nimi\s+on\s+/giu, strong: true },
  { re: /\b(?:mina\s+)?olen\s+/giu, strong: false },
];

/**
 * Words a signature or an introduction starts with that make it a role or a team, not a person
 * ("Ihr Kundenservice", "Your support team", "votre équipe").
 */
const NOT_A_NAME = new Set(
  [
    "ihr",
    "ihre",
    "dein",
    "deine",
    "unser",
    "unsere",
    "der",
    "die",
    "das",
    "ein",
    "eine",
    "team",
    "your",
    "our",
    "the",
    "a",
    "an",
    "votre",
    "notre",
    "le",
    "la",
    "les",
    "un",
    "une",
    "l'équipe",
    "su",
    "nuestro",
    "nuestra",
    "el",
    "los",
    "las",
    "il",
    "lo",
    "gli",
    "teie",
    "meie",
    "sinu",
  ].map((w) => w.toLowerCase()),
);

/** Articles: a word the material writes after one is a noun ("der Ansprechpartner"), not a name. */
const ARTICLES = "der|die|das|den|dem|des|ein|eine|einen|einem|einer|the|a|an|le|la|les|un|une|el|los|las|il|lo|gli";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (s: string, flags = "u") => new RegExp(`(?<![\\p{L}\\p{N}])${escape(s)}(?![\\p{L}\\p{N}])`, flags);
/** Markdown emphasis and the like around a signature line. */
const plain = (line: string) =>
  line
    .replace(/[*_`~>#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** What the check needs to know besides the text. */
export interface SenderContext {
  /** The texts the model was given as material: the passages of this turn and of the history. */
  material: string[];
  /**
   * What the person wrote themself in this conversation (their messages) and, where set, the sender
   * they chose: a name they named may sign, even one from the documents (ADR 0496).
   */
  ownWords: string[];
  /** The person's language, for the placeholder. */
  language: string | null;
}

export type SenderSpot = "introduction" | "signature";

export interface SenderCheck {
  text: string;
  /** What was replaced, by where it stood; never the name itself (it is a person's). */
  replaced: SenderSpot[];
}

/**
 * The words at the start of `rest` that can be a name: capitalised words and particles, as far as
 * they go, without a trailing particle ("Lea Brandt vom Kundenservice" gives "Lea Brandt vom
 * Kundenservice"; its prefixes are tried one by one).
 */
function nameWordsAt(rest: string): string[] {
  const words: string[] = [];
  // Words joined by single spaces; anything else (a comma, a line break, a full stop) ends the name.
  const next = /^(\[Person \d+\]|\p{Lu}\.|[\p{L}'’-]+)( (?=\S))?/u;
  let at = rest;
  for (let m = next.exec(at); m && words.length < 5; m = next.exec(at)) {
    const w = m[1] ?? "";
    if (!/^[\p{Lu}[]/u.test(w) && !PARTICLES.test(w)) break;
    words.push(w);
    if (!m[2]) break;
    at = at.slice(m[0].length);
  }
  while (words.length && PARTICLES.test(words.at(-1) ?? "")) words.pop();
  return words;
}
const PARTICLES = /^(?:von|vom|van|der|den|de|di|da|du|del|della|la|le|zu|zur|ten|ter)$/;

/**
 * Whether `candidate` is a person of the material whom the person didn't name: it stands in the
 * material as written, reads as a name, and (after a weak introduction) isn't used there as a noun.
 */
function foreignPerson(candidate: string, ctx: SenderContext, strong: boolean): boolean {
  if (PERSON_PLACEHOLDER.test(candidate)) return true;
  if (!looksLikeName(candidate)) return false;
  const parts = candidate.split(" ");
  if (NOT_A_NAME.has((parts[0] ?? "").toLowerCase())) return false;
  if (parts.every((p) => nounLike(p))) return false;
  if (!ctx.material.some((m) => word(candidate).test(m))) return false;
  if (!strong && parts.length === 1) {
    const asNoun = new RegExp(`(?<![\\p{L}\\p{N}])(?:${ARTICLES})\\s+${escape(candidate)}(?![\\p{L}\\p{N}])`, "iu");
    if (ctx.material.some((m) => asNoun.test(m))) return false;
  }
  return true;
}

/** The longest run of name words at `rest`'s start that is a foreign person, or null. */
function foreignAt(rest: string, ctx: SenderContext, strong: boolean): string | null {
  const words = nameWordsAt(rest);
  // The person named the sender ("sign as Lea"): the model may complete the name ("Lea Brandt").
  // Only the start counts, so a recipient's surname the person wrote ("Frau Brandt") doesn't.
  // A shorter start is matched as written, so "Will Smith" isn't the person's because they wrote "will".
  for (let n = 1; n <= words.length; n++) {
    const said = words.slice(0, n).join(" ");
    const re = word(said, n === words.length ? "iu" : "u");
    if (!PERSON_PLACEHOLDER.test(said) && ctx.ownWords.some((w) => re.test(w))) return null;
  }
  for (let n = words.length; n > 0; n--) {
    const candidate = words.slice(0, n).join(" ");
    if (foreignPerson(candidate, ctx, strong)) return candidate;
  }
  return null;
}

/** The longest run of name words at `rest`'s start that reads as a name, or null. */
function anyNameAt(rest: string): string | null {
  const words = nameWordsAt(rest);
  if (!words.length || NOT_A_NAME.has((words[0] ?? "").toLowerCase())) return null;
  for (let n = words.length; n > 0; n--) {
    const candidate = words.slice(0, n).join(" ");
    if (PERSON_PLACEHOLDER.test(candidate) || looksLikeName(candidate)) return candidate;
  }
  return null;
}

/** Replaces self-introductions as a person of the documents (in a draft: by the sender's place). */
function checkIntroductions(text: string, ctx: SenderContext, replaced: SenderSpot[], draft: boolean): string {
  const placeholder = draft ? SENDER_TOKEN : senderPlaceholder(ctx.language);
  let out = text;
  for (const { re, strong } of INTRODUCTIONS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    const hits: { at: number; name: string }[] = [];
    while ((m = re.exec(out))) {
      const at = m.index + m[0].length;
      const rest = out.slice(at, at + 200);
      // In a draft the server names the sender: after a phrase that only ever introduces a name, any name goes.
      const name = foreignAt(rest, ctx, strong) ?? (draft && strong ? anyNameAt(rest) : null);
      if (name) hits.push({ at, name });
    }
    for (const h of hits.reverse()) {
      out = out.slice(0, h.at) + placeholder + out.slice(h.at + h.name.length);
      replaced.push("introduction");
    }
  }
  return out;
}

/**
 * Replaces a signature as a person of the documents: after a closing, the name on the closing's own
 * line or on the next non-empty line; then the lines of the signature below it (a role, a phone
 * number of that person) go too, the placeholder alone stands for the sender.
 */
function checkSignatures(text: string, ctx: SenderContext, replaced: SenderSpot[], draft: boolean): string {
  const placeholder = draft ? SIGNATURE_TOKEN : senderPlaceholder(ctx.language);
  // In a draft the server signs (ADR 0540): any name written under a closing goes, not only a person
  // of the documents; elsewhere only that person does.
  const signer = (part: string): string | null => {
    if (!draft) return foreignAt(part, ctx, true);
    if (part.includes(SIGNATURE_TOKEN)) return null;
    if (PERSON_PLACEHOLDER.test(part) || looksLikeName(part)) return part;
    return foreignAt(part, ctx, true);
  };
  const lines = text.split("\n");
  const line = (k: number) => lines[k] ?? "";
  for (let i = 0; i < lines.length; i++) {
    const closing = CLOSING.exec(plain(line(i)));
    if (!closing) continue;
    const sameLine = (closing[1] ?? "").trim();
    if (sameLine) {
      const name = signer(sameLine.split(/\s*[,|–—]\s*/u)[0] ?? "");
      if (name) {
        const current = line(i);
        const at = current.search(word(name));
        lines[i] =
          draft && at >= 0
            ? `${current.slice(0, at).trimEnd()}\n${placeholder}`
            : current.replace(word(name), placeholder);
        replaced.push("signature");
      }
      continue;
    }
    let j = i + 1;
    while (j < lines.length && !plain(line(j))) j++;
    if (j >= lines.length) continue;
    const name = signer(plain(line(j)).split(/\s*[,|–—]\s*/u)[0] ?? "");
    if (!name) continue;
    // The signature block: the name's line and the short lines right below it, up to a blank line.
    let end = j + 1;
    while (end < lines.length && plain(line(end)) && plain(line(end)).length <= 80 && end - j < 4) end++;
    lines.splice(j, end - j, placeholder);
    replaced.push("signature");
  }
  return lines.join("\n");
}

/**
 * An answer's content blocks (as the provider gave them, with their citations) checked like its text:
 * the blocks' texts are checked together, since a signature can span blocks, and the changed stretch
 * is written back into the first block it touches; blocks it covers whole lose their text, a block
 * with a citation keeps it. Blocks other than text stay as they are.
 */
export function checkSenderBlocks(blocks: unknown[], ctx: SenderContext, opts: { draft?: boolean } = {}): unknown[] {
  const texts = blocks.map((b) => {
    const block = b as { type?: unknown; text?: unknown } | null;
    return block?.type === "text" && typeof block.text === "string" ? block.text : null;
  });
  const before = texts.map((t) => t ?? "").join("");
  const after = checkSender(before, ctx, opts).text;
  if (after === before) return blocks;
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  )
    tail++;
  const [from, to] = [head, before.length - tail];
  const middle = after.slice(head, after.length - tail);
  let at = 0;
  let written = false;
  const out: unknown[] = [];
  for (const [i, b] of blocks.entries()) {
    const t = texts[i];
    if (t === null || t === undefined) {
      out.push(b);
      continue;
    }
    const [start, end] = [at, at + t.length];
    at = end;
    // An empty stretch (only an insertion) belongs to the first block it stands in.
    const overlaps = from === to ? !written && start <= from && from <= end : end > from && start < to;
    if (!overlaps) {
      out.push(b);
      continue;
    }
    // This block overlaps the changed stretch: keep its part outside it, write the new text once.
    const keepHead = t.slice(0, Math.max(0, from - start));
    const keepTail = t.slice(Math.max(0, Math.min(t.length, to - start)));
    const text = `${keepHead}${written ? "" : middle}${keepTail}`;
    written = true;
    if (text || "citations" in (b as object)) out.push({ ...(b as object), text });
  }
  return out;
}

/**
 * The passages' texts in a conversation as the model reads it: every search result's text, from
 * messages in the providers' shape (`search_result` blocks with text content).
 */
export function searchResultTexts(messages: { content: unknown }[]): string[] {
  const out: string[] = [];
  for (const m of messages) {
    if (!Array.isArray(m.content)) continue;
    for (const b of m.content as { type?: unknown; content?: unknown }[]) {
      if (b?.type !== "search_result" || !Array.isArray(b.content)) continue;
      for (const c of b.content as { type?: unknown; text?: unknown }[])
        if (c?.type === "text" && typeof c.text === "string") out.push(c.text);
    }
  }
  return out;
}

/**
 * The text with every self-introduction and signature as a person of the material replaced by a
 * placeholder in the person's language (ADR 0540). A text that names no sender, or only one the
 * person named, comes back as it is.
 */
export function checkSender(text: string, ctx: SenderContext, opts: { draft?: boolean } = {}): SenderCheck {
  const replaced: SenderSpot[] = [];
  const draft = opts.draft === true;
  const out = checkSignatures(checkIntroductions(text, ctx, replaced, draft), ctx, replaced, draft);
  return { text: out, replaced };
}
