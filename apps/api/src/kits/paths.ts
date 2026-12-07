import type { KitWorkPath } from "@academy/contracts";
import { OWN_WORDS } from "./originality.js";

/**
 * The work paths of the course factory (ADR 0245): what a topic may read, take over and keep, by
 * whom it belongs to and for whom its course is. The factory asks these rules instead of fixed ones.
 */
export interface PathRules {
  /** Read only what the shared register lets in, and let the source agent find more (public paths). */
  register: boolean;
  /** Write in the platform's own words, with the copy check (ADR 0244); else quoting is allowed. */
  ownWords: boolean;
  /** Keep the pages' words of the research (only an organisation's own course). */
  keepQuotes: boolean;
  /** Search the organisation's knowledge sources and providers first. */
  orgKnowledge: boolean;
  /** Scout and verify on the platform's monthly budget. */
  scheduled: boolean;
}

const RULES: Record<KitWorkPath, PathRules> = {
  public: { register: true, ownWords: true, keepQuotes: false, orgKnowledge: false, scheduled: true },
  org_public: { register: true, ownWords: true, keepQuotes: false, orgKnowledge: false, scheduled: false },
  org_internal: { register: false, ownWords: false, keepQuotes: true, orgKnowledge: true, scheduled: false },
};

export const pathRules = (path: KitWorkPath): PathRules => RULES[path];

/** The rule for an organisation's own course: what it may take over, and that it names it. */
export const QUOTING =
  "This course is only for the organisation's own people and is built from its own material: you may quote its documents and the pages you were given where the exact words matter (a policy, a procedure, a rule), always naming the document or page. A picture of the organisation's own material is named in it as [picture:<id>]: where it helps (a process diagram, a screen), show it in the explanation as ![what it shows](knowledge-picture:<id>), with exactly that id. Explain in your own words everywhere else.";

/**
 * The one exception in an organisation's public course (ADR 0402):
 * material the organisation declared its own, or licensed for keeping, may be quoted there.
 */
export const OWN_MATERIAL =
  "Material marked own=\"yes\" is its owner's own (the platform's or the organisation's, or licensed to it for keeping): you may quote it where the exact words matter (a procedure, a rule, a definition), always naming the document. A picture of such material is named in it as [picture:<id>]: where it helps (a process diagram, a screen), show it in the explanation as ![what it shows](knowledge-picture:<id>), with exactly that id. Everything else stays in your own words as above.";

/** What a writing or planning step is told about its sources, by the topic's work path. */
export const sourceRule = (path: KitWorkPath): string =>
  RULES[path].ownWords ? `${OWN_WORDS}\n\n${OWN_MATERIAL}` : QUOTING;
