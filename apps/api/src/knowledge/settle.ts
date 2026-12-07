import { peopleVerdict, type PeopleRemoved } from "./people-pass.js";
import { settledStatus } from "./status.js";
import type { StructureOutcome } from "./structure-pass.js";

/** What settle needs of the analysis: whom the document is about and how sensitive it is. */
type Reading = Parameters<typeof peopleVerdict>[0];

/** What the people in a document make of it (ADR 0466, 0479): left out, kept as structure, or kept. */
export function settle(
  a: Reading,
  removed: PeopleRemoved | null,
  described: StructureOutcome | null,
  d: {
    restricted: boolean | null;
    accessKnown: boolean;
    decision: "release" | "exclude" | null;
    instructions: boolean;
    protection: boolean;
    /** Processed whatever its people (ADR 0494): a search for them that didn't reach the end doesn't hold it. */
    anyway: boolean;
  },
) {
  const { aboutPeople } = peopleVerdict(a);
  const structure = described?.kind === "described" || described?.kind === "leaked" ? described : null;
  // About people and not kept as structure: left out, passages and summary gone.
  const leftOut = aboutPeople && !structure;
  const peoplePartial = !d.anyway && (removed?.partial ?? false);
  // What is kept of a structure document is its layout: internal, whatever the person's file was.
  const sensitivity = structure ? ("internal" as const) : a.sensitivity;
  const status = settledStatus({
    personalData: leftOut,
    sensitivity,
    restricted: d.restricted,
    accessKnown: d.accessKnown,
    decision: d.decision,
    instructionsSuspected: d.instructions,
    peoplePartial,
    structureLeak: structure?.kind === "leaked",
    // In the protection mode a person approves what is derived from a document about people (ADR 0482).
    personReview: d.protection && Boolean(structure),
  });
  const reason = reasonOf(
    status,
    leftOut,
    described,
    d.instructions,
    peoplePartial || (d.protection && Boolean(structure)),
  );
  return { leftOut, structure, peoplePartial, sensitivity, status, reason };
}

/** Why an analysed document stands where it does, for the list (a code). */
function reasonOf(
  status: string,
  leftOut: boolean,
  described: StructureOutcome | null,
  instructions: boolean,
  peoplePartial: boolean,
): string | null {
  if (leftOut) return described?.kind === "unrecognised" ? "structure_unrecognised" : "personal_data";
  if (status !== "review") return null;
  if (instructions) return "instructions_suspected";
  if (described?.kind === "leaked") return "structure_leak";
  if (described && peoplePartial) return "protection_review";
  return peoplePartial ? "people_partial" : null;
}
