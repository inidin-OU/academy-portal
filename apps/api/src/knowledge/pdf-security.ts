/**
 * How an encrypted PDF is protected (ADR 0534), read from its encryption dictionary only: nothing is
 * decrypted (the owner's decision: no cryptography of the platform's own). A PDF encrypted with the
 * standard security handler may only restrict what may be done with it (copying, printing), or need a
 * password to open: that can't be told without decrypting, so it is "copy-protected" and is read once
 * the organisation confirmed its rights to it; the document reader then opens it, or refuses it as
 * encrypted when it needs a password. Another security handler (certificates) always needs more than
 * the file: it is refused as encrypted.
 */

export type PdfSecurity =
  /** Another security handler, or an encryption dictionary that can't be read: refused as encrypted. */
  | { kind: "password" }
  /** The standard security handler: perhaps only permissions, perhaps a password (the reader tells). */
  | { kind: "standard"; revision: number };

// ── A small reader of PDF objects: enough for the encryption dictionary and the trailer. ──────────

type PdfValue = number | boolean | null | string | Buffer | PdfValue[] | { [name: string]: PdfValue } | PdfRef;
interface PdfRef {
  ref: [number, number];
}
type PdfDict = { [name: string]: PdfValue };

const DELIMITER = /[\s()<>[\]{}/%]/;

/** Parses one PDF object at `at` in latin1 text; `end` is where it stopped. Strings come as bytes. */
function parseObject(text: string, at: number, depth = 0): { value: PdfValue; end: number } {
  if (depth > 32) throw new Error("nested too deep");
  const i = skipSpace(text, at);
  const c = text[i];
  if (c === "<" && text[i + 1] === "<") return parseDict(text, i + 2, depth);
  if (c === "<") {
    const close = text.indexOf(">", i);
    if (close < 0) throw new Error("hex string not closed");
    const hex = text.slice(i + 1, close).replace(/\s+/g, "");
    return { value: Buffer.from(hex.length % 2 ? `${hex}0` : hex, "hex"), end: close + 1 };
  }
  if (c === "(") return readLiteral(text, i);
  if (c === "[") return parseArray(text, i + 1, depth);
  if (c === "/") {
    const n = readName(text, i);
    return { value: `/${n.name}`, end: n.end };
  }
  return parseAtom(text, i);
}

/** A dictionary's entries up to its ">>". */
function parseDict(text: string, from: number, depth: number): { value: PdfDict; end: number } {
  const dict: PdfDict = {};
  for (let i = from; ;) {
    i = skipSpace(text, i);
    if (text.startsWith(">>", i)) return { value: dict, end: i + 2 };
    if (text[i] !== "/") throw new Error("dictionary key expected");
    const key = readName(text, i);
    const v = parseObject(text, key.end, depth + 1);
    dict[key.name] = v.value;
    i = v.end;
    if (i >= text.length) throw new Error("dictionary not closed");
  }
}

/** An array's items up to its "]". */
function parseArray(text: string, from: number, depth: number): { value: PdfValue[]; end: number } {
  const items: PdfValue[] = [];
  for (let i = from; ;) {
    i = skipSpace(text, i);
    if (text[i] === "]") return { value: items, end: i + 1 };
    if (i >= text.length) throw new Error("array not closed");
    const v = parseObject(text, i, depth + 1);
    items.push(v.value);
    i = v.end;
  }
}

/** A number, a reference ("12 0 R"), true, false or null. */
function parseAtom(text: string, i: number): { value: PdfValue; end: number } {
  const ref = /^(\d+)\s+(\d+)\s+R(?![^\s()<>[\]{}/%])/.exec(text.slice(i, i + 32));
  if (ref) return { value: { ref: [Number(ref[1]), Number(ref[2])] }, end: i + ref[0].length };
  let j = i;
  while (j < text.length && !DELIMITER.test(text.charAt(j))) j++;
  const word = text.slice(i, j);
  if (word === "true" || word === "false") return { value: word === "true", end: j };
  if (word === "null") return { value: null, end: j };
  const n = Number(word);
  if (word === "" || !Number.isFinite(n)) throw new Error(`unexpected "${word.slice(0, 20)}"`);
  return { value: n, end: j };
}

function skipSpace(text: string, at: number): number {
  let i = at;
  while (i < text.length) {
    if (/\s/.test(text.charAt(i))) i++;
    else if (text[i] === "%") while (i < text.length && text[i] !== "\n" && text[i] !== "\r") i++;
    else break;
  }
  return i;
}

function readName(text: string, at: number): { name: string; end: number } {
  let j = at + 1;
  while (j < text.length && !DELIMITER.test(text.charAt(j))) j++;
  const name = text
    .slice(at + 1, j)
    .replace(/#([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  return { name, end: j };
}

/** A literal string: balanced parentheses, backslash escapes, octal codes, line continuations. */
function readLiteral(text: string, at: number): { value: Buffer; end: number } {
  const out: number[] = [];
  let depth = 1;
  let i = at + 1;
  const ESC: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12, "(": 40, ")": 41, "\\": 92 };
  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === "\\") {
      const e = text.charAt(i + 1);
      if (e in ESC) {
        out.push(ESC[e] ?? 0);
        i += 2;
      } else if (/[0-7]/.test(e)) {
        const oct = /^[0-7]{1,3}/.exec(text.slice(i + 1, i + 4))?.[0] ?? "0";
        out.push(parseInt(oct, 8) & 0xff);
        i += 1 + oct.length;
      } else if (e === "\r" || e === "\n") {
        i += e === "\r" && text[i + 2] === "\n" ? 3 : 2;
      } else i++;
      continue;
    }
    if (ch === "(") depth++;
    if (ch === ")" && --depth === 0) return { value: Buffer.from(out), end: i + 1 };
    out.push(ch.charCodeAt(0) & 0xff);
    i++;
  }
  throw new Error("string not closed");
}

/** The dictionary of indirect object `num gen obj`, its last definition in the file (the latest revision). */
function objectDict(text: string, num: number, gen: number): PdfDict | null {
  const re = new RegExp(`(?:^|[^0-9])${num}\\s+${gen}\\s+obj\\b`, "g");
  let last = -1;
  for (const m of text.matchAll(re)) last = (m.index ?? 0) + m[0].length;
  if (last < 0) return null;
  const v = parseObject(text, last).value;
  return v && typeof v === "object" && !Buffer.isBuffer(v) && !Array.isArray(v) && !("ref" in v)
    ? (v as PdfDict)
    : null;
}

/** The dictionary that names the encryption: the last trailer or cross-reference stream with /Encrypt. */
function encryptionHolder(text: string): PdfDict | null {
  const marks = [...text.matchAll(/\/Encrypt\b/g)];
  for (const m of marks.reverse()) {
    const at = m.index ?? 0;
    // Back to the "<<" that opens the dictionary holding this key.
    let open = text.lastIndexOf("<<", at);
    for (let tries = 0; open >= 0 && tries < 16; tries++) {
      try {
        const v = parseObject(text, open);
        if (v.end > at && v.value && typeof v.value === "object" && "Encrypt" in (v.value as object))
          return v.value as PdfDict;
      } catch {
        // Not a dictionary that parses from here: one further back.
      }
      open = text.lastIndexOf("<<", open - 1);
    }
  }
  return null;
}

const num = (v: PdfValue | undefined, fallback: number): number => (typeof v === "number" ? v : fallback);
const dictOf = (v: PdfValue | undefined): PdfDict | null =>
  v && typeof v === "object" && !Buffer.isBuffer(v) && !Array.isArray(v) && !("ref" in v) ? (v as PdfDict) : null;

/**
 * How an encrypted PDF is protected (ADR 0534), from its bytes as latin1 text; null when it names no
 * encryption. Anything that can't be understood counts as needing a password.
 */
export function pdfSecurity(text: string): PdfSecurity | null {
  if (!/\/Encrypt\s*(\d+\s+\d+\s+R\b|<<)/.test(text)) return null;
  try {
    const holder = encryptionHolder(text);
    if (!holder) return { kind: "password" };
    let enc = dictOf(holder.Encrypt);
    const ref = holder.Encrypt as PdfRef | undefined;
    if (!enc && ref && typeof ref === "object" && "ref" in ref) enc = objectDict(text, ref.ref[0], ref.ref[1]);
    if (!enc || enc.Filter !== "/Standard") return { kind: "password" };
    return { kind: "standard", revision: num(enc.R, 0) };
  } catch {
    return { kind: "password" };
  }
}
