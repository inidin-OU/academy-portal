/** What the analysis found about a document, as far as its status depends on it. */
export interface Findings {
  /** Left out for personal data: the document is about people (ADR 0466). */
  personalData: boolean | null;
  sensitivity: "internal" | "confidential" | "personal" | null;
  restricted: boolean | null;
  /** The source said who may read it (ADR 0020): its permissions are enforced, no review needed for them. */
  accessKnown?: boolean;
  decision: "release" | "exclude" | null;
  /** Its text seems to address an AI with instructions, or hides text (ADR 0395): a person looks first. */
  instructionsSuspected?: boolean;
  /** People were removed, but the document was longer than the search for them (ADR 0466): a person looks. */
  peoplePartial?: boolean;
  /** The structure description seemed to repeat a value of the original (ADR 0479): a person looks. */
  structureLeak?: boolean;
  /** The protection mode: a person approves what is derived from a document about people (ADR 0482). */
  personReview?: boolean;
}

/** The version of these rules, kept with each decision on a document (ADR 0482). */
export const KNOWLEDGE_RULES_VERSION = "0482";

/**
 * Being read in part (`read_gaps`, `cut_passages`: ADR 0511) is no status: such a document is used
 * as far as it was read and is marked as partial instead, so the readable part isn't lost and nothing
 * takes it as complete.
 *
 * Where an analysed document ends up: one about people is left out; confidential documents, those
 * whose people were only partly searched for, and those with permissions of their own the source
 * doesn't spell out wait for an administrator, whose decision wins. Permissions the source spells out are enforced per person instead (ADR 0020).
 */
export function settledStatus(f: Findings): "ready" | "review" | "excluded" {
  if (f.decision === "exclude") return "excluded";
  if (f.personalData || f.sensitivity === "personal") return "excluded";
  if (f.decision === "release") return "ready";
  if (f.instructionsSuspected || f.peoplePartial || f.structureLeak || f.personReview) return "review";
  if (f.sensitivity === "confidential") return "review";
  if (f.restricted && !f.accessKnown) return "review";
  return "ready";
}
