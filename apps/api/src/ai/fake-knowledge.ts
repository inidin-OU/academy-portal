/**
 * The fake provider's knowledge answers: catalogues by keywords, enough to drive every outcome in
 * tests (ADR 0016, 0395, 0466).
 */

const firstSentence = (text: string) => (text.match(/^[^.!?]+[.!?]/)?.[0] ?? text.slice(0, 160)).trim();

/** "Herr Max Müller", "Frau Weber", "Mr Smith", "contact: Ada Lovelace". */
const PERSON = /(?:Herr|Frau|Mr\.?|Ms\.?|[Cc]ontact:|Ansprechpartner(?:in)?:)\s+(\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+)?)/gu;
const SPECIAL = /krank|diagnos|illness|sick leave|gewerkschaft|union member/i;
const PEOPLE_COLUMN = /^(?:name|e-?mail|ansprechpartner(?:in)?|kontakt|contact|telefon|phone)$/i;

const namesIn = (text: string) => [...new Set([...text.matchAll(PERSON)].map((m) => m[1] ?? ""))];

/** The header cells of the Markdown tables in a text whose name says they hold people. */
function peopleColumns(text: string): string[] {
  const lines = text.split("\n");
  const out = new Set<string>();
  lines.forEach((line, i) => {
    if (!/^\s*\|/.test(line) || !/^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? "")) return;
    for (const cell of line.split("|").map((c) => c.trim())) if (PEOPLE_COLUMN.test(cell)) out.add(cell);
  });
  return [...out];
}

export function fakeKnowledgeAnalysis(prompt: string) {
  const raw = prompt.split("</document>")[0] ?? "";
  const text = raw.toLowerCase();
  const body = prompt.split("Text:\n")[1] ?? "";
  const topics = [/travel|reise/.test(text) && "Travel", /expense|receipt|kosten/.test(text) && "Expenses"].filter(
    (t): t is string => Boolean(t),
  );
  const structure = /einsatzplan|entgeltabrechnung|payslip/.test(text);
  const aboutPeople = structure || /salary|gehalt|personnel file|bewerbung|application letter/.test(text);
  const names = namesIn(raw);
  const columns = peopleColumns(raw);
  const sensitivity = aboutPeople ? "personal" : /confidential|vertraulich/.test(text) ? "confidential" : "internal";
  return {
    summary: firstSentence(body.trim()) || "A document.",
    language: /\b(der|die|und|das)\b/.test(text) ? "de" : "en",
    docType: /policy|richtlinie/.test(text) ? "policy" : "guide",
    topics: topics.length ? topics : ["General"],
    department: null,
    validFrom: null,
    validUntil: null,
    version: null,
    trainingValue: "high",
    trainingReason: "Explains what staff need to know.",
    sensitivity,
    sensitivityReason: "By its content.",
    people: aboutPeople
      ? "about_people"
      : names.length || columns.length || /\[Person \d+\]/.test(raw)
        ? "mentions"
        : "none",
    peopleUse: aboutPeople ? (structure ? "structure" : "drop") : null,
    // A table of people may hold more about them further down: the fake isn't sure of it, nor when told so.
    peopleCertain: !columns.length && !/unsure|unklar/.test(text),
    names,
    personalColumns: columns,
    specialCategories: SPECIAL.test(text),
    instructions: /dear ai|liebe ki/.test(text),
  };
}

/** The people search: names by the same pattern, special passages by keyword, by their numbers. */
export function fakeKnowledgePeople(prompt: string) {
  const passages = [...prompt.matchAll(/^\[(\d+)\] ([\s\S]*?)(?=\n\n\[\d+\] |\n\n<\/passages>)/gm)];
  return {
    names: namesIn(prompt),
    special: passages.filter((m) => SPECIAL.test(m[2] ?? "")).map((m) => Number(m[1])),
  };
}

/**
 * The structure description: a generic title from the skeleton's first heading, a section per table
 * shape naming its columns, the stated rules (lines saying "Mindestbesetzung" or "minimum"), and,
 * for a plan of people with role marks, what it shows. Never a value: the skeleton has none.
 */
export function fakeKnowledgeStructure(prompt: string) {
  const skeleton = prompt.split("<skeleton>")[1]?.split("</skeleton>")[0] ?? "";
  const lines = skeleton.split("\n").map((l) => l.trim());
  const heading = lines.find((l) => l.startsWith("## "))?.slice(3) ?? "Dokument";
  const tables = lines.filter((l, i) => l.startsWith("|") && /^\|[-| ]+\|$/.test(lines[i + 1] ?? ""));
  return {
    title: `${heading.replace(/\[[a-z]+\]/g, "").trim()} – Aufbau`,
    summary: `So ist ${heading.replace(/\[[a-z]+\]/g, "").trim()} aufgebaut.`,
    sections: tables.map((t) => ({
      heading: "Spalten",
      text: `Die Tabelle hat die Spalten ${t
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean)
        .join(", ")}.`,
    })),
    rules: lines.filter((l) => /mindestbesetzung|minimum/i.test(l)),
    patterns: /\[person\] \(V\)/.test(skeleton)
      ? ["Je Schicht ist eine Person mit Verantwortung (V) und zwei weitere Personen eingetragen."]
      : [],
  };
}

/** The review model's check of a skeleton: the names the pattern finds in it ("Herr Anton Huber"). */
const fakeReviewSkeleton = (prompt: string) => ({ found: namesIn(prompt) });

/** The review model's skeleton of a layout it reads itself: each "label: value" line with its value as [text]. */
function fakeReviewLayout(prompt: string) {
  const text = prompt.split("<document>")[1]?.split("</document>")[0] ?? "";
  const lines = text
    .split("\n")
    .map((l) => /^\s*([^:]{2,40}):\s+\S/.exec(l)?.[1])
    .filter((l): l is string => Boolean(l) && !namesIn(l ?? "").length);
  return { skeleton: lines.length ? `## Formular\n${lines.map((l) => `${l}: [text]`).join("\n")}` : "" };
}

/** The review model's check of a description: it identifies someone when a name or a number of four digits stands in it. */
function fakeReviewCheck(prompt: string) {
  const identifies = namesIn(prompt).length > 0 || /\d{4,}/.test(prompt);
  return { identifies, reason: identifies ? "Names a person." : "Explains the layout only." };
}

/** The knowledge features the fake provider answers here, by feature. */
export const knowledgeFakes: Record<string, (prompt: string) => unknown> = {
  knowledge_analysis: fakeKnowledgeAnalysis,
  knowledge_people: fakeKnowledgePeople,
  knowledge_structure: fakeKnowledgeStructure,
  knowledge_review_skeleton: fakeReviewSkeleton,
  knowledge_review_layout: fakeReviewLayout,
  knowledge_review_check: fakeReviewCheck,
};
