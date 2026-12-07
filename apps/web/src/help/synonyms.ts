import germanWords from "./german-words.json";

/**
 * German words of the interface for the help's search (help audit H06): the handbooks are English only
 * (ADR 0274), so "Passwort" also looks for "password". A word of the search matches a page when the
 * page has the word itself or one of its English words. Keys are lower case; a key also matches the
 * start of a longer word ("Passworts", "Nachweise"). The list is german-words.json, which the docs site's
 * search reads too (apps/docs/src/components/PageTitle.astro).
 */
const GERMAN: Record<string, string[]> = germanWords;

/** The words a word of the search stands for: itself and, for a German word of the interface, its English words. */
export function alternatives(word: string): string[] {
  const w = word.toLowerCase();
  const keys = Object.keys(GERMAN).filter((k) => w === k || (k.length >= 4 && w.startsWith(k)));
  return [w, ...keys.flatMap((k) => GERMAN[k]!)];
}
