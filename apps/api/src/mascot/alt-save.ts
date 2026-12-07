import { HttpError } from "../errors.js";
import { ALT_MAX, altTooLong, altWithName } from "./alt.js";
import type { Alt } from "./slots.js";

/**
 * A slot's alt texts as an organisation saves them (ADR 0370): trimmed, empty ones left out, `{name}` filled
 * in. A text longer than ALT_MAX characters with the name in it is said, not cut (as in the console); English
 * is needed, and alt texts are plain text.
 */
export function savedAlt(given: Alt, name: string): Alt {
  const texts = Object.fromEntries(
    Object.entries(given)
      .map(([l, s]) => [l, s.trim()])
      .filter(([, s]) => s),
  );
  const long = altTooLong(texts, name);
  if (long.length)
    throw new HttpError(
      400,
      "mascot_alt_too_long",
      `an alt text is at most ${ALT_MAX} characters with the name in it (${long.join(", ")})`,
    );
  const alt = altWithName(texts, name);
  if (!alt.en) throw new HttpError(400, "mascot_alt_invalid", "an English alt text is needed");
  if (Object.values(alt).some((s) => /[<>\u0000-\u001f\u007f]/.test(s)))
    throw new HttpError(400, "mascot_alt_invalid", "alt texts are plain text");
  return alt;
}
