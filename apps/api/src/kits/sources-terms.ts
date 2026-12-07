/** How often sources are checked, and what a source's licence allows, its host and trust (ADR 0228). */
import type { KitSourceUse } from "@academy/contracts";

/** Every source and every statement resting on a model's check is looked at again after this long. */
export const CHECK_EVERY = "30 days";
/** A page that couldn't be read is tried again sooner; after this many failures in a row it counts as gone. */
export const RETRY_AFTER = "3 days";
export const GONE_AFTER = 3;

/** What a licence allows a course to take from a source. */
export function useOf(license: string): KitSourceUse {
  switch (license) {
    case "public_domain":
    case "official_work":
    case "cc0":
      return "free";
    case "cc_by":
    case "open_docs":
      return "attribution";
    case "cc_by_sa":
      return "share_alike";
    default:
      return "facts";
  }
}

export const TRUSTS = new Set(["official", "expert", "general", "low"]);

export function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

/** Licences that clearly allow use: the check lets such a page in on its own. */
export const OPEN_LICENSES: readonly string[] = [
  "public_domain",
  "official_work",
  "cc0",
  "cc_by",
  "cc_by_sa",
  "open_docs",
];

export const trustOf = (t: string | null | undefined) => (t && TRUSTS.has(t) ? t : "unknown");

/** What a source's rules allow, what they ask in return, what to watch, and where they are written. */
export interface SourceTerms {
  rights: string;
  duties: string[];
  cautions: string | null;
  termsUrl: string | null;
}

/** The terms an open licence gives, the same for every page under it. */
export function licenceTerms(license: string): SourceTerms | null {
  switch (license) {
    case "public_domain":
    case "cc0":
      return {
        rights: "Free use: facts, text, code and pictures, also changed and commercially.",
        duties: [],
        cautions: "Public domain can differ by country; keep the source's address.",
        termsUrl: license === "cc0" ? "https://creativecommons.org/publicdomain/zero/1.0/" : null,
      };
    case "official_work":
      return {
        rights: "Free use of the official text (laws, decisions, official notices).",
        duties: ["Name the source.", "Don't present a changed or shortened text as the official wording."],
        cautions: "Only the official text is free; commentary on the same site may not be.",
        termsUrl: null,
      };
    case "cc_by":
      return {
        rights: "Facts, text, code and pictures, also changed and commercially, with attribution.",
        duties: [
          "Name the author, the title, the address and the licence (CC BY) with its link.",
          "Say when it was changed.",
        ],
        cautions: null,
        termsUrl: "https://creativecommons.org/licenses/by/4.0/",
      };
    case "cc_by_sa":
      return {
        rights: "Facts in the course's own words. Text, code and pictures only under the same licence.",
        duties: [
          "Name the author, the title, the address and the licence (CC BY-SA) with its link.",
          "Take no text: a course that takes it falls under CC BY-SA as a whole.",
        ],
        cautions: "Use for facts only.",
        termsUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
      };
    case "open_docs":
      return {
        rights: "Documentation under an open licence: text and code with attribution.",
        duties: ["Name the source and its licence as the site asks."],
        cautions: "Text and code can have different licences on the same site (e.g. MDN).",
        termsUrl: null,
      };
    default:
      return null;
  }
}
