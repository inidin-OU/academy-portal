import type { PathItem, PathWhy } from "@academy/contracts";
import { MASTERED } from "./bkt.js";

export interface PlannerLo {
  id: string;
  title: string;
  type: string;
  skillKeys: string[];
  completed: boolean;
}

export interface PlannerSkill {
  key: string;
  name: string;
  prerequisiteKeys: string[];
}

export interface PlannerMastery {
  pMastery: number;
  evidenceCount: number;
  dueAt: Date | null;
}

/** Skills ordered so that prerequisites come first; ties keep first-appearance order. Cycles are broken by appearance. */
export function topoOrder(skills: PlannerSkill[]): string[] {
  const known = new Set(skills.map((s) => s.key));
  const pending = new Map(
    skills.map((s) => [s.key, new Set(s.prerequisiteKeys.filter((k) => known.has(k) && k !== s.key))]),
  );
  const order: string[] = [];
  while (pending.size) {
    const ready = [...pending.keys()].find((k) => pending.get(k)!.size === 0) ?? pending.keys().next().value!;
    order.push(ready);
    pending.delete(ready);
    for (const deps of pending.values()) deps.delete(ready);
  }
  return order;
}

const pct = (p: number) => `${Math.round(p * 100)}%`;

/**
 * Plans a learner's way through a course (HLD §9.3):
 * 1. reviews that are due (FSRS) come first: short, and forgetting is costly;
 * 2. then unfinished items, ordered by their skills' place in the prerequisite
 *    graph (so foundations come first, whatever the authored order), then by course order;
 * 3. items whose skills are all mastered are kept but marked optional, last.
 */
export function planCourse(
  los: PlannerLo[],
  skills: PlannerSkill[],
  mastery: Map<string, PlannerMastery>,
  now: Date = new Date(),
): PathItem[] {
  const byKey = new Map(skills.map((s) => [s.key, s]));
  const rank = new Map(topoOrder(skills).map((k, i) => [k, i]));
  const p = (key: string) => mastery.get(key)?.pMastery ?? 0;
  const isMastered = (key: string) => p(key) >= MASTERED;
  const name = (key: string) => byKey.get(key)?.name ?? key;

  // Due reviews: one item per skill, preferring a quiz (retrieval practice) over re-watching.
  const reviews: PathItem[] = [];
  for (const key of rank.keys()) {
    const m = mastery.get(key);
    if (!m || m.evidenceCount === 0 || !m.dueAt || m.dueAt > now) continue;
    const tagged = los.filter((lo) => lo.skillKeys.includes(key));
    const pick = tagged.find((lo) => lo.type === "quiz") ?? tagged[0];
    if (pick && !reviews.some((r) => r.learningObjectId === pick.id)) {
      reviews.push({
        learningObjectId: pick.id,
        title: pick.title,
        type: pick.type,
        reason: "review",
        detail: `Review due: ${name(key)}`,
        why: { code: "review", skill: name(key) },
        skillKeys: pick.skillKeys,
      });
    }
  }

  // Effective rank: tagged items by their latest skill; untagged ones follow the item before them.
  let carried = -1;
  const ranked = los.map((lo, position) => {
    const ranks = lo.skillKeys.map((k) => rank.get(k) ?? -1);
    const r = ranks.length ? Math.max(...ranks) : carried;
    carried = r;
    return { lo, position, rank: r };
  });

  const next: PathItem[] = [];
  const optional: PathItem[] = [];
  for (const { lo } of ranked
    .filter((x) => !x.lo.completed)
    .sort((a, b) => a.rank - b.rank || a.position - b.position)) {
    if (reviews.some((r) => r.learningObjectId === lo.id)) continue;
    const keys = lo.skillKeys;
    if (keys.length && keys.every(isMastered)) {
      optional.push({
        learningObjectId: lo.id,
        title: lo.title,
        type: lo.type,
        reason: "optional",
        detail: `You've shown mastery of ${keys.map(name).join(", ")}`,
        why: { code: "optional", skills: keys.map(name) },
        skillKeys: keys,
      });
      continue;
    }
    const weakest = [...keys].sort((a, b) => p(a) - p(b))[0];
    const missingPrereq = weakest
      ? byKey.get(weakest)?.prerequisiteKeys.find((k) => byKey.has(k) && !isMastered(k))
      : undefined;
    const why: PathWhy = !weakest
      ? { code: "next" }
      : missingPrereq
        ? { code: "buildsOn", skill: name(missingPrereq) }
        : { code: "progress", skill: name(weakest), percent: Math.round(p(weakest) * 100) };
    const detail = !weakest
      ? "Next in the course"
      : missingPrereq
        ? `Builds on ${name(missingPrereq)}`
        : `${name(weakest)}: ${pct(p(weakest))} mastered`;
    next.push({
      learningObjectId: lo.id,
      title: lo.title,
      type: lo.type,
      reason: "next",
      detail,
      why,
      skillKeys: keys,
    });
  }
  return [...reviews, ...next, ...optional];
}
