/** A learner's mastery of skills: BKT estimates, FSRS review schedules and the evidence behind them. */

import type { SkillMastery } from "@academy/contracts";
import type { Tx } from "../db/client.js";
import { appendEvent } from "../events/outbox.js";
import { BKT_DEFAULTS, MASTERED, bktUpdate, type BktParams } from "./bkt.js";
import { intervalDays, review } from "./fsrs.js";
import { profilingOff } from "../policy/person-rights.js";

const DAY_MS = 86_400_000;

/** "k8s.services" → "K8s Services". */
export function humanizeSkill(key: string): string {
  return key
    .split(/[._\-\s/]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ");
}

/** Makes sure every tag used by content exists as a node in the tenant's skill graph. */
export async function ensureSkills(tx: Tx, tenantId: string, keys: string[]): Promise<void> {
  const unique = [...new Set(keys)];
  if (!unique.length) return;
  await tx`
    insert into skills ${tx(
      unique.map((key) => ({ tenantId, key, name: humanizeSkill(key) })),
      "tenantId",
      "key",
      "name",
    )}
    on conflict (tenant_id, key) do nothing
  `;
}

interface MasteryRow {
  skillId: string;
  key: string;
  name: string;
  pMastery: number;
  evidenceCount: number;
  stability: number | null;
  difficulty: number | null;
  lastReviewAt: Date | null;
  dueAt: Date | null;
}

interface EvidenceRow extends MasteryRow {
  staffPMastery: number | null;
  pInit: number | null;
  pLearn: number | null;
  pSlip: number | null;
  pGuess: number | null;
}

/** A mastery row as the API shows it. */
export const toSkillMastery = (
  r: Pick<MasteryRow, "skillId" | "key" | "name" | "pMastery" | "evidenceCount" | "dueAt">,
): SkillMastery => ({
  skillId: r.skillId,
  key: r.key,
  name: r.name,
  pMastery: r.pMastery,
  mastered: r.pMastery >= MASTERED,
  evidenceCount: r.evidenceCount,
  dueAt: r.dueAt?.toISOString() ?? null,
});

/** A diagnostic's placement: known, still learning, or skipped. */
export type Placement = "known" | "learning" | "skipped";

/**
 * Evidence an AI wrote or judged (ADR 0272): practice sets, whose questions an AI writes. It moves
 * the learner's own estimate, which steers their own practice, never the one trainers,
 * administrators and managers see (`staff_p_mastery`).
 */
export const PERSONAL_SOURCES: ReadonlySet<string> = new Set(["practice"]);

/** The estimate after one observation: a placement sets it, anything else is a BKT step. */
function nextEstimate(before: number, correct: boolean, placement: Placement | undefined, params: BktParams): number {
  switch (placement) {
    case "known":
      return Math.max(before, MASTERED);
    case "learning":
      return Math.min(before, 0.2);
    case "skipped":
      return Math.min(before, params.init);
    default:
      return bktUpdate(before, correct, params);
  }
}

/** One observation: whose, of which skills, right or wrong, from where, and when. */
interface EvidenceInput {
  tenantId: string;
  userId: string;
  skillKeys: string[];
  correct: boolean;
  source: string;
  placement?: Placement;
  eventId?: string;
  now?: Date;
}

/** One skill's estimates and review schedule after an observation, before they are saved. */
function stepOf(row: EvidenceRow, input: EvidenceInput, now: Date) {
  // Parameters fitted from this skill's own evidence when there is enough of it (see adaptive/fit.ts).
  const params: BktParams =
    row.pInit !== null ? { init: row.pInit, learn: row.pLearn!, slip: row.pSlip!, guess: row.pGuess! } : BKT_DEFAULTS;
  const before = row.pMastery ?? params.init;
  const after = nextEstimate(before, input.correct, input.placement, params);
  // What staff see moves only with evidence no AI wrote or judged.
  const shared = !PERSONAL_SOURCES.has(input.source);
  const staffAfter = shared
    ? nextEstimate(row.staffPMastery ?? params.init, input.correct, input.placement, params)
    : row.staffPMastery;
  let memory =
    row.stability != null && row.difficulty != null
      ? { stability: row.stability, difficulty: row.difficulty }
      : undefined;
  let reviewed = false;
  if (input.placement === "known") {
    memory = review(memory, 3, 0);
    reviewed = true;
  } else if (!input.placement) {
    const elapsed = row.lastReviewAt ? Math.max(0, (now.getTime() - row.lastReviewAt.getTime()) / DAY_MS) : 0;
    memory = review(memory, input.correct ? 3 : 1, elapsed);
    reviewed = true;
  }
  const dueAt = reviewed && memory ? new Date(now.getTime() + intervalDays(memory.stability) * DAY_MS) : row.dueAt;
  return { before, after, shared, staffAfter, memory, reviewed, dueAt };
}

/**
 * Folds one observation into a learner's mastery of each skill (HLD §9.2):
 * BKT moves the mastery estimate, FSRS reschedules the next review. A
 * placement (from a diagnostic) sets the estimate directly instead.
 * Returns the skills that changed; unknown skill keys are ignored.
 */
export async function recordEvidence(tx: Tx, input: EvidenceInput): Promise<SkillMastery[]> {
  const keys = [...new Set(input.skillKeys)];
  if (!keys.length) return [];
  // No estimate about a person who objected to profiling or restricted processing (ADR 0293): the
  // attempt itself stays (it is their work), nothing is inferred from it.
  if (await profilingOff(tx, input.userId)) return [];
  const now = input.now ?? new Date();
  const rows = await tx<EvidenceRow[]>`
    select s.id as skill_id, s.key, s.name, m.p_mastery, m.evidence_count, m.staff_p_mastery, m.stability, m.difficulty, m.last_review_at, m.due_at,
           bp.p_init, bp.p_learn, bp.p_slip, bp.p_guess
    from skills s
    left join mastery m on m.skill_id = s.id and m.user_id = ${input.userId}
    left join skill_bkt_params bp on bp.skill_id = s.id
    where s.key in ${tx(keys)}
  `;
  const changed: SkillMastery[] = [];
  for (const row of rows) {
    if (input.eventId) {
      const [seen] =
        await tx`select 1 from mastery_evidence where event_id = ${input.eventId} and skill_id = ${row.skillId}`;
      if (seen) continue;
    }
    const { before, after, shared, staffAfter, memory, reviewed, dueAt } = stepOf(row, input, now);
    const [saved] = await tx<{ evidenceCount: number }[]>`
      insert into mastery (tenant_id, user_id, skill_id, p_mastery, evidence_count, staff_p_mastery, staff_evidence_count,
                           stability, difficulty, last_review_at, due_at, updated_at)
      values (${input.tenantId}, ${input.userId}, ${row.skillId}, ${after}, 1, ${staffAfter}, ${shared ? 1 : 0},
              ${memory?.stability ?? null}, ${memory?.difficulty ?? null}, ${reviewed ? now : null}, ${dueAt}, ${now})
      on conflict (user_id, skill_id) do update set
        p_mastery = excluded.p_mastery,
        evidence_count = mastery.evidence_count + 1,
        staff_p_mastery = excluded.staff_p_mastery,
        staff_evidence_count = mastery.staff_evidence_count + ${shared ? 1 : 0},
        stability = excluded.stability,
        difficulty = excluded.difficulty,
        last_review_at = coalesce(excluded.last_review_at, mastery.last_review_at),
        due_at = excluded.due_at,
        updated_at = excluded.updated_at
      returning evidence_count
    `;
    await tx`
      insert into mastery_evidence (tenant_id, user_id, skill_id, source, correct, p_before, p_after, event_id)
      values (${input.tenantId}, ${input.userId}, ${row.skillId}, ${input.source}, ${input.correct}, ${before}, ${after}, ${input.eventId ?? null})
    `;
    changed.push(toSkillMastery({ ...row, pMastery: after, evidenceCount: saved!.evidenceCount, dueAt }));
  }
  if (changed.length) {
    await appendEvent(
      tx,
      input.tenantId,
      "mastery.updated",
      {
        userId: input.userId,
        skills: changed.map((s) => ({ key: s.key, pMastery: s.pMastery, mastered: s.mastered })),
      },
      `users/${input.userId}`,
    );
  }
  return changed;
}
