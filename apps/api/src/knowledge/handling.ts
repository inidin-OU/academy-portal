import { withTenant, type Sql } from "../db/client.js";

/**
 * How an administrator wants a document handled (ADR 0494):
 * - auto: the rules decide (ADR 0466, 0479, 0491); a document they leave out for its people gets skip;
 * - skip: left out and not analysed again, also when it changes in its source, until an administrator
 *   chooses otherwise;
 * - force: never left out for its people. They are removed from every passage, special categories
 *   still go whole, and the document gives a result;
 * - search_only: handled like force for everything the portal keeps; a search hit shows the passage
 *   with its names, read live from the source, to people who may read the original there.
 */
export const HANDLINGS = ["auto", "skip", "force", "search_only"] as const;
export type Handling = (typeof HANDLINGS)[number];

/** What the analysis is doing right now, shown in the documents list. */
export type Stage = "analysing" | "people" | "structure";

/** Whether a document is processed whatever its people: force and search only. */
export const processedAnyway = (h: Handling) => h === "force" || h === "search_only";

/** What the analysis read about people, as far as the handling changes it. */
interface PeopleReading {
  people: "none" | "mentions" | "about_people";
  peopleCertain: boolean;
  peopleUse: "structure" | "drop" | null;
  sensitivity: "internal" | "confidential" | "personal";
}

/**
 * The analysis as the handling wants it read. A document processed anyway that is about people is
 * taken as one that names them: its people are removed and it is kept, not left out or reduced to its
 * layout. What it is about (personal) no longer stands once they are removed.
 */
export function asHandled<T extends PeopleReading>(a: T, handling: Handling): T {
  if (!processedAnyway(handling)) return a;
  if (a.people !== "about_people" && a.sensitivity !== "personal") return a;
  return {
    ...a,
    people: "mentions",
    peopleCertain: false,
    peopleUse: null,
    sensitivity: a.sensitivity === "personal" ? "internal" : a.sensitivity,
  };
}

/** A step of the analysis, shown as its stage while it runs. */
export async function staged<T>(
  sql: Sql,
  doc: { id: string; tenantId: string },
  stage: Stage,
  work: () => Promise<T>,
): Promise<T> {
  await setStage(sql, doc, stage);
  return work();
}

/** Writes what the analysis of a document is doing now (null: nothing, it is done or waits). */
export async function setStage(sql: Sql, doc: { id: string; tenantId: string }, stage: Stage | null): Promise<void> {
  await withTenant(
    sql,
    { tenantId: doc.tenantId },
    (tx) => tx`update knowledge_documents set stage = ${stage} where id = ${doc.id}`,
  );
}
