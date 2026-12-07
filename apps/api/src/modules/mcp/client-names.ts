/**
 * Which names a registered OAuth client may take (ADR 0343): none that would let the consent page pass it
 * off as the platform's own app.
 */

/** Names a registered agent may not take: it would look like the platform's own app on the consent page. */
const RESERVED_NAME = /\bi3\b|learning\s*companion|academy|akademie/i;
/** The same with the spaces taken out, so "A c a d e m y" or "Learning-Companion" are caught too. */
const RESERVED_SQUEEZED = /learningcompanion|academy|akademie/i;
/**
 * The server names our own pages give, as MCP clients append them: Claude Code registers as
 * "Claude Code (academy)", with the downloaded plugin as "Claude Code (plugin:academy:academy)".
 * Only these exact endings are let through (ADR 0343, note of 01.12.2026).
 */
const OUR_SERVER_SUFFIXES = [" (academy)", " (akademie)", " (plugin:academy:academy)"];

/** Latin letters that other scripts draw the same, so "Аcademy" with a Cyrillic А is still caught. */
const LOOKALIKES: Record<string, string> = {
  а: "a",
  с: "c",
  е: "e",
  о: "o",
  р: "p",
  х: "x",
  у: "y",
  і: "i",
  ј: "j",
  ӏ: "l",
  к: "k",
  м: "m",
  н: "h",
  т: "t",
  ԁ: "d",
  ɡ: "g",
  α: "a",
  ε: "e",
  ι: "i",
  κ: "k",
  ο: "o",
  ρ: "p",
  τ: "t",
  υ: "u",
  ν: "v",
  ϲ: "c",
  ı: "i",
  ł: "l",
};

/** The name as it reads: compatibility forms folded, accents and invisible characters dropped, look-alikes Latin. */
function readsAs(name: string): string {
  return [...name.normalize("NFKD").toLowerCase()]
    .filter((ch) => !/[\p{M}\p{Cf}]/u.test(ch))
    .map((ch) => LOOKALIKES[ch] ?? ch)
    .join("")
    .replace(/[^\p{L}\p{N}]+/gu, " ");
}

/**
 * Whether a client's name takes the platform's: then the consent page could pass it off as the platform's
 * own app. The one exception is the server name our pages give, appended in brackets as above; the client's
 * own name before it must pass the full check.
 */
export function reservedClientName(name: string): boolean {
  const suffix = OUR_SERVER_SUFFIXES.find((s) => name.endsWith(s));
  const own = suffix ? name.slice(0, -suffix.length) : name;
  const read = readsAs(own);
  return !read.trim() || RESERVED_NAME.test(read) || RESERVED_SQUEEZED.test(read.replace(/\s+/g, ""));
}
