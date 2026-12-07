/**
 * An answer as it is written, turned into speech sentence by sentence while it is still being
 * written (ADR 0202): the first sentence sounds while the model writes on.
 */

/** A piece is spoken once it ends a sentence and is at least this long (short ones wait for the next). */
const MIN_PIECE = 30;
/** Longer than this without a sentence's end: spoken at the last comma or space. */
const MAX_PIECE = 400;
/** The first piece may end at a comma once it is this long, so the voice starts sooner (ADR 0212). */
const FIRST_SOFT = 50;

/**
 * Passages the language partner marks as being in the practice language (ADR 0219), e.g.
 * ⟦fr⟧Bonjour⟦/fr⟧: each is read by a voice of its language; the marks are never shown.
 */
const MARK = /⟦(\/?)([a-z]{2})⟧/g;
export const stripMarks = (text: string) => text.replace(MARK, "");

/**
 * The language most of a piece is in, by the marks (the one open when it starts included): a
 * code for a marked passage, "" for unmarked text, and what is open after it.
 */
export function markedLanguage(raw: string, open: string | null): { language: string; open: string | null } {
  const counts = new Map<string, number>();
  let at = 0;
  let current = open;
  const add = (to: number) => {
    const n = stripMarks(raw.slice(at, to)).replace(/[^\p{L}\p{N}]/gu, "").length;
    counts.set(current ?? "", (counts.get(current ?? "") ?? 0) + n);
  };
  for (const m of raw.matchAll(MARK)) {
    add(m.index);
    current = m[1] ? null : m[2]!;
    at = m.index + m[0].length;
  }
  add(raw.length);
  const [language] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [""];
  return { language, open: current };
}

/**
 * A marked answer cut into its passages, each with its language (null: the person's own), so it can
 * be read aloud again later by the right voices. Null when the answer has no marks.
 */
export function markedParts(raw: string): { text: string; language: string | null }[] | null {
  if (!raw.match(MARK)) return null;
  const parts: { text: string; language: string | null }[] = [];
  let at = 0;
  let current: string | null = null;
  const add = (to: number) => {
    const text = speakable(raw.slice(at, to));
    if (!text) return;
    const last = parts[parts.length - 1];
    if (last && last.language === current) last.text = `${last.text} ${text}`;
    else parts.push({ text, language: current });
  };
  for (const m of raw.matchAll(MARK)) {
    add(m.index);
    current = m[1] ? null : m[2]!;
    at = m.index + m[0].length;
  }
  add(raw.length);
  return parts.length ? parts : null;
}

/**
 * A piece cut where its language changes (ADR 0219): each part with the language open in it (""
 * for unmarked text), so one voice never reads two languages. Returns what is open after it.
 */
export function marksApart(
  raw: string,
  open: string | null,
): { parts: { raw: string; language: string }[]; open: string | null } {
  const parts: { raw: string; language: string }[] = [];
  let at = 0;
  let current = open;
  const add = (to: number) => {
    const piece = raw.slice(at, to);
    if (!piece) return;
    const last = parts[parts.length - 1];
    // Punctuation and spaces alone stay with what came before.
    if (last && (last.language === (current ?? "") || !/[\p{L}\p{N}]/u.test(piece))) last.raw += piece;
    else {
      // Punctuation right after a passage ends it, not the next part.
      const lead = last ? (/^[^\p{L}\p{N}]+/u.exec(piece)?.[0] ?? "") : "";
      if (lead) last!.raw += lead;
      parts.push({ raw: piece.slice(lead.length), language: current ?? "" });
    }
  };
  for (const m of raw.matchAll(MARK)) {
    add(m.index);
    current = m[1] ? null : m[2]!;
    at = m.index + m[0].length;
  }
  add(raw.length);
  return { parts, open: current };
}

/** Quoted or emphasised spans: „…“, "…", “…”, «…», *…*, _…_ (an example phrase in another language). */
const QUOTED =
  /„([^“”"]+)[“”"]|“([^”]+)”|"([^"]+)"|«\s?([^»]+?)\s?»|\*([^*]+)\*|(?<![\p{L}\p{N}])_([^_]+)_(?![\p{L}\p{N}])/gu;

/**
 * Marks what the partner left unmarked (ADR 0219 addendum): a quoted or emphasised phrase in the
 * practice language inside a sentence of the person's own, so it still gets its own pronunciation.
 * Text already marked is left as it is.
 */
export function markQuoted(raw: string, practice: string, own: string): string {
  if (practice.slice(0, 2) === own.slice(0, 2)) return raw;
  const code = practice.slice(0, 2);
  let open: string | null = null;
  let at = 0;
  let out = "";
  // Only outside passages already marked.
  for (const m of raw.matchAll(MARK)) {
    const chunk = raw.slice(at, m.index);
    out += open
      ? chunk
      : chunk.replace(QUOTED, (whole, ...groups: (string | undefined)[]) => {
          const inner = groups.slice(0, 6).find((g) => g !== undefined) ?? "";
          return /\p{L}/u.test(inner) && pieceLanguage(inner, [practice, own]) === practice
            ? whole.replace(inner, `⟦${code}⟧${inner}⟦/${code}⟧`)
            : whole;
        });
    out += m[0];
    open = m[1] ? null : m[2]!;
    at = m.index + m[0].length;
  }
  const rest = raw.slice(at);
  out += open
    ? rest
    : rest.replace(QUOTED, (whole, ...groups: (string | undefined)[]) => {
        const inner = groups.slice(0, 6).find((g) => g !== undefined) ?? "";
        return /\p{L}/u.test(inner) && pieceLanguage(inner, [practice, own]) === practice
          ? whole.replace(inner, `⟦${code}⟧${inner}⟦/${code}⟧`)
          : whole;
      });
  return out;
}

/** Strips the marks from a stream: a mark cut between two pieces waits for the next. */
export class MarkStripper {
  private held = "";
  push(delta: string): string {
    const text = this.held + delta;
    const cut = text.lastIndexOf("⟦");
    const tail = cut >= 0 && !text.slice(cut).includes("⟧") && text.length - cut <= 5 ? text.slice(cut) : "";
    this.held = tail;
    return stripMarks(tail ? text.slice(0, cut) : text);
  }
  flush(): string {
    const rest = stripMarks(this.held);
    this.held = "";
    return rest;
  }
}

/** Plain text to speak: no markdown, code, links, citation or language marks. */
export function speakable(text: string): string {
  return stripMarks(text)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[\^?\d+(?:\s*[,–-]\s*\d+)*\]|【[^】]*】/g, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s*\|?(?:\s*:?-{3,}:?\s*\|?)+\s*$/gm, "")
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, "")
    .replace(/(\*\*|\*|~~)(\S(?:.*?\S)?)\1/g, "$2")
    .replace(/(^|\W)(__|_)(\S(?:.*?\S)?)\2(?=\W|$)/g, "$1$3")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Where the text so far can be cut after a whole sentence (or a paragraph), or -1. The first piece
 * of an answer is cut at its first sentence, or at a comma once it is long enough: the voice starts
 * as soon as there is something to say (ADR 0212).
 */
export function sentenceEnd(text: string, first = false): number {
  let cut = -1;
  // A closing language mark (ADR 0219) belongs to the sentence it ends.
  const re = /[.!?…:;]["'»”)]*(?:⟦\/[a-z]{2}⟧)?(?=\s)|\n\s*\n/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const end = m.index + m[0].length;
    if (end >= MIN_PIECE) {
      cut = end;
      if (first) return cut;
    }
  }
  if (cut < 0 && first) {
    const comma = text.indexOf(", ", FIRST_SOFT);
    if (comma > 0) return comma + 1;
  }
  if (cut < 0 && text.length > MAX_PIECE) {
    const soft = Math.max(text.lastIndexOf(", ", MAX_PIECE), text.lastIndexOf(" ", MAX_PIECE));
    cut = soft > MIN_PIECE ? soft + 1 : MAX_PIECE;
  }
  return cut;
}

export interface SentenceVoiceDeps {
  /**
   * Speaks one piece; throws when the voice fails. `marked`: the language its marks say (ADR 0219),
   * "" for unmarked text once an answer has marks, null when it has none.
   */
  speak(text: string, marked: string | null): Promise<{ audio: Buffer; contentType: string }>;
  /** Hands a spoken piece on (in order), with how far into the answer's text it reaches. */
  play(seq: number, audio: { audio: Buffer; contentType: string }, upTo: number): void;
  /** Whether to go on: minutes left, not stopped by the listener, still connected. */
  goOn(): Promise<"yes" | "minutes" | "stopped">;
  /** After each piece: its characters (for the minutes and the cost). */
  spoken(chars: number): Promise<void>;
  /** Why the voice stops early (the text goes on). */
  off(reason: "minutes" | "failed"): void;
  /** Marks what the partner left unmarked before a piece is read (a quoted phrase in the practice language). */
  mark?(raw: string): string;
}

/** Collects an answer's text and speaks it piece by piece, one after the other. */
export class SentenceVoice {
  private buffer = "";
  private queue: Promise<void> = Promise.resolve();
  private seq = 0;
  private done = false;
  /** Characters of the answer's text handed to pieces so far. */
  private covered = 0;
  private pieces = 0;
  /** The language mark open at the end of the text so far, and whether the answer has marks at all. */
  private open: string | null = null;
  private marked = false;

  constructor(private readonly deps: SentenceVoiceDeps) {}

  push(delta: string) {
    if (this.done) return;
    this.buffer += delta;
    for (
      let cut = sentenceEnd(this.buffer, this.pieces === 0);
      cut > 0;
      cut = sentenceEnd(this.buffer, this.pieces === 0)
    ) {
      const piece = this.buffer.slice(0, cut);
      this.buffer = this.buffer.slice(cut);
      // Counted as shown: without the language marks.
      this.covered += stripMarks(piece).length;
      this.pieces++;
      this.say(piece, this.covered);
    }
  }

  /** Speaks what is left and waits until every piece is spoken. */
  async end(): Promise<void> {
    this.covered += stripMarks(this.buffer).length;
    if (this.buffer.trim()) this.say(this.buffer, this.covered);
    this.buffer = "";
    await this.queue;
  }

  private say(raw: string, upTo: number) {
    this.marked ||= /⟦\/?[a-z]{2}⟧/.test(raw) || this.open !== null;
    const read = this.deps.mark ? this.deps.mark(raw) : raw;
    if (!this.marked && read === raw) return this.sayPart(raw, null, upTo);
    // A sentence that changes language is read in parts, each by a voice of its language. Without the
    // partner's own marks, an unmarked part still goes by its words (null).
    const { parts, open } = marksApart(read, this.open);
    this.open = this.marked ? open : null;
    let at = upTo - stripMarks(raw).length;
    for (const part of parts) {
      at += stripMarks(part.raw).length;
      this.sayPart(part.raw, part.language || (this.marked ? "" : null), at);
    }
  }

  private sayPart(raw: string, marked: string | null, upTo: number) {
    const text = speakable(raw);
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return;
    this.queue = this.queue.then(async () => {
      if (this.done) return;
      const go = await this.deps.goOn();
      if (go !== "yes") {
        this.done = true;
        if (go === "minutes") this.deps.off("minutes");
        return;
      }
      try {
        const audio = await this.deps.speak(text, marked);
        if (this.done) return;
        this.deps.play(this.seq++, audio, upTo);
        await this.deps.spoken(text.length);
      } catch {
        this.done = true;
        this.deps.off("failed");
      }
    });
  }
}

/** Short words that mark a language, for telling apart the practice language and the person's own. */
const MARKERS: Record<string, { words: Set<string>; letters: RegExp }> = {
  de: {
    words: new Set(
      "der die das und ist nicht ich du sie wir ein eine einen mit auf für zu den dem auch wie was sehr gut ja nein bitte danke sagt heißt wort satz sprechen".split(
        " ",
      ),
    ),
    letters: /[äöüß]/g,
  },
  en: {
    words: new Set(
      "the and is are you i not to of it that this with for what how yes no please thank says means word sentence".split(
        " ",
      ),
    ),
    letters: /(?!)/g,
  },
  fr: {
    words: new Set(
      "le les et est je tu vous nous une des pas ne que qui avec pour dans sur très oui non merci bonjour c'est j'ai au aux du".split(
        " ",
      ),
    ),
    letters: /[éèêàçùœ]/g,
  },
  es: {
    words: new Set("el los las y es yo tú usted una no que con para muy sí gracias hola por qué está estoy".split(" ")),
    letters: /[ñ¿¡áíóú]/g,
  },
  it: {
    words: new Set("il lo gli e è io tu lei una non che con per molto sì grazie ciao sono della".split(" ")),
    letters: /[àèìòù]/g,
  },
  et: {
    words: new Set(
      "ja on ei ma mina sa sina te teie me meie see kas mis mida kuidas väga jah palun aitäh tänan tere olen oled pole ütleb tähendab sõna lause rääkida".split(
        " ",
      ),
    ),
    letters: /[õäöüšž]/g,
  },
};

/**
 * Which of the given languages a piece is in, as far as short words and letters tell (ADR 0212): a
 * conversation partner speaks the practice language and explains in the person's own, and each
 * piece is read by a voice of its language. A tie goes to the first language given.
 */
export function pieceLanguage(text: string, languages: string[]): string {
  const words = text.toLowerCase().match(/[\p{L}']+/gu) ?? [];
  let best = languages[0]!;
  let bestScore = -1;
  for (const language of languages) {
    const marks = MARKERS[language.slice(0, 2)];
    if (!marks) continue;
    const score =
      words.filter((w) => marks.words.has(w)).length + (text.toLowerCase().match(marks.letters)?.length ?? 0) * 0.5;
    if (score > bestScore) {
      best = language;
      bestScore = score;
    }
  }
  return best;
}
