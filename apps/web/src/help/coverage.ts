/**
 * Which texts of the app's catalog are labels the help must explain (ADR 0489), and how a label is
 * looked for in the handbooks. Used by coverage.test.ts.
 *
 * A label is a short English text: at most five words and 40 characters, starting with a capital, not a
 * sentence (no final full stop or exclamation mark), without placeholders. It counts as explained when one
 * of the learners', trainers' or administrators' handbooks names it, in any case.
 */
import en from "@/lib/i18n/messages/en";

/** The in-app handbooks; the operators' and developers' handbooks explain no screen of the app. */
export const COVERING_HANDBOOKS = ["learn", "teach", "manage"] as const;

/** Keys whose texts are no function of the app, with the reason. */
export const NOT_FUNCTIONS: [pattern: RegExp, why: string][] = [
  [/^errors\./, "error messages: the guides' troubleshooting quotes the ones that need a step"],
  [/^mascot\.emoji\./, "alternative texts of faces in course content, for screen readers"],
  [/\.(\w*[Pp]laceholder\w*|example\w*)$/, "example values shown in empty fields, not functions"],
];

/** Texts that only say something is under way (“Saving…”, “Loading the board…”). */
const PROGRESS = /^\S+ing\b.*(…|\.\.\.)$/;

type Catalog = { [key: string]: string | Catalog };

/** Every leaf text of a catalog under its dotted key. */
export function flatten(catalog: Catalog, prefix = ""): [key: string, text: string][] {
  return Object.entries(catalog).flatMap(([k, v]) =>
    typeof v === "string" ? [[`${prefix}${k}`, v] as [string, string]] : flatten(v, `${prefix}${k}.`),
  );
}

/** Compared without case, typographic quotes, a trailing ellipsis or colon, or doubled spaces. */
export const normalise = (text: string) =>
  text
    .replace(/[“”„]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/ /g, " ")
    .replace(/e-mail/gi, "email")
    .replace(/(…|\.\.\.|:)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Whether a text of the catalog is a label (see above). */
export function isLabel(key: string, text: string): boolean {
  if (NOT_FUNCTIONS.some(([pattern]) => pattern.test(key))) return false;
  if (/[{}<>]/.test(text) || text.length > 40 || text.split(/\s+/).length > 5) return false;
  if (!/^\p{Lu}/u.test(text) || /[.!]$/.test(text)) return false;
  return !PROGRESS.test(text);
}

/** The labels of the English catalog, sorted by key. */
export const labels = () =>
  flatten(en as unknown as Catalog)
    .filter(([key, text]) => isLabel(key, text))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** The labels the handbooks' text (already normalised) doesn't name. */
export const unexplained = (help: string) => labels().filter(([, text]) => !help.includes(normalise(text)));
