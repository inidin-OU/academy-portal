/** A topic's own texts in another language (ADR 0241): what is translated and how a text is keyed. */
import { createHash } from "node:crypto";
import type { KitLanguage, KitProjectLesson } from "@academy/contracts";
import type { Sql } from "../../db/client.js";

// ── A topic's own texts in another language (ADR 0241) ──

/** A text of the topic itself a learner reads, by kind, row and field, as `kit_translations` keeps it. */
export interface TopicText {
  kind: "topic" | "competency" | "module" | "project" | "milestone";
  ref: string;
  field: string;
  text: string;
}

/** The hash of the original a translation was made from. */
export const textHash = (text: string) => createHash("sha256").update(text).digest("hex");
export const textKey = (e: Pick<TopicText, "kind" | "ref" | "field">) => `${e.kind}:${e.ref}:${e.field}`;

export function textsOf(kind: TopicText["kind"], ref: string, fields: [string, unknown][]): TopicText[] {
  return fields
    .filter((f): f is [string, string] => typeof f[1] === "string" && f[1].trim() !== "")
    .map(([field, text]) => ({ kind, ref, field, text }));
}

export function moduleTexts(m: {
  key: string;
  title: string;
  goal: string;
  finalTask: { title?: string; task?: string } | null;
}): TopicText[] {
  return textsOf("module", m.key, [
    ["title", m.title],
    ["goal", m.goal],
    ["finalTask.title", m.finalTask?.title],
    ["finalTask.task", m.finalTask?.task],
  ]);
}

export function projectTexts(p: { key: string; title: string; summary: string; spec: string }): TopicText[] {
  return textsOf("project", p.key, [
    ["title", p.title],
    ["summary", p.summary],
    ["spec", p.spec],
  ]);
}

/** A milestone's title, goal and the texts of its lesson; the lesson's code stays. `ref` is `<project>/<milestone>`. */
export function milestoneTexts(
  ref: string,
  m: { title: string; goal: string; lesson: Partial<KitProjectLesson> | null },
): TopicText[] {
  const l = m.lesson;
  const fields: [string, unknown][] = [
    ["title", m.title],
    ["goal", m.goal],
  ];
  if (l) {
    fields.push(["lesson.why", l.why], ["lesson.task", l.task]);
    l.hints?.forEach((h, i) => fields.push([`lesson.hints.${i}`, h]));
    l.steps?.forEach((s, i) => fields.push([`lesson.steps.${i}.title`, s.title], [`lesson.steps.${i}.text`, s.text]));
    l.concepts?.forEach((c, i) => fields.push([`lesson.concepts.${i}.note`, c.note]));
  }
  return textsOf("milestone", ref, fields);
}

/** A copy of a value with texts set at their fields (dotted paths, numbers for list items). */
export function withTexts<T>(value: T, texts: readonly (readonly [string, string])[]): T {
  const out = structuredClone(value) as Record<string, unknown>;
  for (const [field, text] of texts) {
    const path = field.split(".");
    let at: Record<string, unknown> | undefined = out;
    for (const step of path.slice(0, -1)) at = at?.[step] as Record<string, unknown> | undefined;
    if (at && typeof at === "object") at[path.at(-1)!] = text;
  }
  return out as T;
}

/** A topic's texts translated into a language, by `textKey`. */
export async function translationsOf(
  sql: Sql,
  topicId: string,
  language: KitLanguage,
): Promise<Map<string, { text: string; sourceHash: string }>> {
  const rows = await sql<{ kind: TopicText["kind"]; ref: string; field: string; text: string; sourceHash: string }[]>`
    select kind, ref, field, text, source_hash from kit_translations where topic_id = ${topicId} and language = ${language}
  `;
  return new Map(rows.map((r) => [textKey(r), { text: r.text, sourceHash: r.sourceHash }]));
}
