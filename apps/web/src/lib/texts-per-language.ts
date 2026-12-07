/*
 * Texts per language (portal ADR 0376): one reference language the person picks, the other
 * languages filled by DeepL or by hand. Each language keeps where its text came from and a
 * fingerprint of the reference text it was made from; when the reference moves on, the text shows
 * as outdated. The API computes the same fingerprint (the portal's apps/api/src/mascot/texts.ts, the
 * console's apps/api/src/mascot-texts.ts). The console keeps an exact copy of this file (portal ADR 0568).
 */

/** Distinguishes a translation returned by DeepL from wording a person supplied. */
export type By = "deepl" | "hand";
/** Records the reference language and the origin of each translation as it was last saved. */
export interface TextOrigin {
  reference: string;
  languages: Record<string, { by: By; from?: string }>;
}
/** The editor shows this language by name and offers automatic translation when DeepL supports it. */
export interface Language {
  code: string;
  name: string;
  deepl: boolean;
}
/** A row's display state accounts for missing text and changes to the reference since translation. */
export type Status = "reference" | "empty" | "outdated" | By;

/** Current text, its origin and the fingerprint of the reference it was made from. */
export interface Row {
  text: string;
  by: By | null;
  from: string | null;
}
/** Editable rows indexed by language code, with one language supplying the reference text. */
export interface TextsState {
  reference: string;
  rows: Record<string, Row>;
}

/** FNV-1a (32 bits) over the text's UTF-16 code units, line breaks as "\n", trimmed: the API computes the same. */
export function fingerprint(text: string): string {
  const s = text.replace(/\r\n?/g, "\n").trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Every language the platform has, then any other one a stored text is in (named by `name`). */
export function languageList(
  platform: Language[],
  stored: Record<string, string>,
  name: (code: string) => string,
): Language[] {
  const known = new Set(platform.map((l) => l.code));
  const extra = Object.keys(stored)
    .filter((c) => !known.has(c) && stored[c]?.trim())
    .sort();
  return [...platform, ...extra.map((code) => ({ code, name: name(code), deepl: false }))];
}

/**
 * The state from what is stored: the reference as saved (when its text is there), else the
 * preferred one (the UI's language), else English, else the first language with a text. A text
 * without an origin (saved before origins were kept, or from a set's manifest) counts as by hand.
 */
export function initialState(
  texts: Record<string, string>,
  origin: TextOrigin | null | undefined,
  languages: Language[],
  preferred: string,
): TextsState {
  const has = (c: string | undefined) => !!c && !!texts[c]?.trim();
  const reference = has(origin?.reference)
    ? origin!.reference
    : has(preferred)
      ? preferred
      : has("en")
        ? "en"
        : (languages.find((l) => has(l.code))?.code ??
          (languages.some((l) => l.code === preferred) ? preferred : "en"));
  const rows: Record<string, Row> = {};
  for (const { code } of languages) {
    const text = texts[code] ?? "";
    const o = origin?.reference === reference ? origin.languages[code] : undefined;
    rows[code] = { text, by: text.trim() ? (o?.by ?? "hand") : null, from: o?.from ?? null };
  }
  return { reference, rows };
}

/** A language's status: the reference, empty, outdated (the reference changed since), or by DeepL or by hand. */
export function statusOf(state: TextsState, code: string): Status {
  if (code === state.reference) return "reference";
  const row = state.rows[code];
  if (!row?.text.trim()) return "empty";
  if (row.from && row.from !== fingerprint(state.rows[state.reference]?.text ?? "")) return "outdated";
  return row.by ?? "hand";
}

/** A language edited by hand: made in view of the reference as it is now. */
export function editRow(state: TextsState, code: string, text: string): TextsState {
  if (code === state.reference) return { ...state, rows: { ...state.rows, [code]: { text, by: "hand", from: null } } };
  return {
    ...state,
    rows: {
      ...state.rows,
      [code]: {
        text,
        by: text.trim() ? "hand" : null,
        from: text.trim() ? fingerprint(state.rows[state.reference]?.text ?? "") : null,
      },
    },
  };
}

/**
 * Another reference language. When the new reference was up to date with the old one, the texts
 * up to date with the old are up to date with the new; the old reference counts as by hand.
 */
export function changeReference(state: TextsState, code: string): TextsState {
  if (code === state.reference || !state.rows[code]) return state;
  const oldPrint = fingerprint(state.rows[state.reference]?.text ?? "");
  const next = state.rows[code]!;
  const newPrint = fingerprint(next.text);
  const inStep = !next.from || next.from === oldPrint;
  const rows: Record<string, Row> = {};
  for (const [c, row] of Object.entries(state.rows)) {
    if (c === code) rows[c] = { text: row.text, by: row.text.trim() ? "hand" : null, from: null };
    else if (c === state.reference)
      rows[c] = {
        text: row.text,
        by: row.text.trim() ? "hand" : null,
        from: row.text.trim() && inStep ? newPrint : null,
      };
    else rows[c] = { ...row, from: row.from && inStep && row.from === oldPrint ? newPrint : row.from };
  }
  return { reference: code, rows };
}

/**
 * What "Translate with DeepL" would fill: languages DeepL has that are empty, made by DeepL or
 * outdated by DeepL (`safe`); those with a text by hand (`hand`, also when outdated) only when the
 * person chooses all; languages DeepL lacks (`unsupported`).
 */
export function translationPlan(
  state: TextsState,
  languages: Language[],
): { safe: string[]; hand: string[]; unsupported: string[] } {
  const plan = { safe: [] as string[], hand: [] as string[], unsupported: [] as string[] };
  for (const l of languages) {
    if (l.code === state.reference) continue;
    if (!l.deepl) {
      plan.unsupported.push(l.code);
      continue;
    }
    const row = state.rows[l.code];
    if (row?.text.trim() && row.by !== "deepl") plan.hand.push(l.code);
    else plan.safe.push(l.code);
  }
  return plan;
}

/** DeepL's texts into the state: made from the reference as it is now. */
export function applyTranslations(state: TextsState, texts: Record<string, string>, madeFrom: string): TextsState {
  const from = fingerprint(madeFrom);
  const rows = { ...state.rows };
  for (const [code, text] of Object.entries(texts)) {
    if (code === state.reference || !rows[code]) continue;
    rows[code] = { text, by: "deepl", from };
  }
  return { ...state, rows };
}

/** What is saved: the texts (empty ones too, so they are removed) and where each came from. */
export function toSave(state: TextsState): { texts: Record<string, string>; origin: TextOrigin } {
  const texts: Record<string, string> = {};
  const languages: TextOrigin["languages"] = {};
  for (const [code, row] of Object.entries(state.rows)) {
    texts[code] = row.text;
    if (code === state.reference || !row.text.trim()) continue;
    languages[code] = { by: row.by ?? "hand", ...(row.from ? { from: row.from } : {}) };
  }
  return { texts, origin: { reference: state.reference, languages } };
}

/** How many languages are in each status, the reference left out. */
export function counts(state: TextsState, languages: Language[]): Record<Exclude<Status, "reference">, number> {
  const c = { deepl: 0, hand: 0, empty: 0, outdated: 0 };
  for (const l of languages) {
    const s = statusOf(state, l.code);
    if (s !== "reference") c[s]++;
  }
  return c;
}
