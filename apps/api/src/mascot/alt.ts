/**
 * The mascot's alt texts: at most ALT_MAX characters, counted and cut by code points, so a cut never splits a
 * character (an emoji is two UTF-16 code units). `{name}` stands for the figure's name; a text that is too long
 * with the name in it is said, not cut, where a person writes it.
 *
 * The admin console keeps this file as an exact copy (its apps/api/src/mascot-alt.ts; its copies.json, checked by
 * its scripts/copy-check.mjs in every lint). So it imports nothing; after a change here, take it over there with
 * `node scripts/copy-check.mjs --from <portal checkout>`.
 */

/** The longest alt text the manifest allows, in characters (code points). */
export const ALT_MAX = 200;

/** An alt text with the figure's name in it; at most ALT_MAX characters, never cut inside a character. */
export function altWithName(alt: Record<string, string>, name: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(alt).map(([l, s]) => [l, [...s.replaceAll("{name}", name)].slice(0, ALT_MAX).join("")]),
  );
}

/** The languages whose alt text is longer than ALT_MAX with the name in it: said, not cut. */
export const altTooLong = (alt: Record<string, string>, name: string) =>
  Object.entries(alt)
    .filter(([, s]) => [...s.replaceAll("{name}", name)].length > ALT_MAX)
    .map(([l]) => l);
