import type { Sql, Tx } from "../db/client.js";
import { withTenant } from "../db/client.js";
import { BKT_DEFAULTS, type BktParams } from "./bkt.js";
import { fitBkt, logLikelihood } from "./fit.js";

/** Below this much evidence a skill keeps the defaults: a fit would mostly describe noise. */
export const MIN_LEARNERS = 5;
export const MIN_OBSERVATIONS = 30;

export interface SkillFit {
  key: string;
  learners: number;
  observations: number;
  fitted: boolean;
  reason?: string;
  params?: BktParams;
  logLikelihood?: number;
  baselineLogLikelihood?: number;
}

/**
 * Re-fits the knowledge-tracing parameters of every skill in a tenant from
 * its recorded evidence (HLD §9.3 "estimate", the step before a learned
 * deep-knowledge-tracing model). Placement results are not observations of
 * answering and are left out, and so is the evidence of people who object to profiling or
 * restrict evaluation (ADR 0301): the model is not recalculated from them.
 */
export async function fitTenantSkills(tx: Tx, tenantId: string): Promise<SkillFit[]> {
  const rows = await tx<{ skillId: string; key: string; userId: string; correct: boolean }[]>`
    select e.skill_id, s.key, e.user_id, e.correct
    from mastery_evidence e join skills s on s.id = e.skill_id
    where e.tenant_id = ${tenantId} and e.source <> 'diagnostic'
      -- Nobody's answers who objects to profiling or restricts evaluation (ADR 0301).
      and not person_profiling_off(e.user_id)
    order by e.skill_id, e.user_id, e.id
  `;
  const bySkill = new Map<string, { key: string; seqs: Map<string, boolean[]> }>();
  for (const r of rows) {
    const skill = bySkill.get(r.skillId) ?? { key: r.key, seqs: new Map() };
    const seq = skill.seqs.get(r.userId) ?? [];
    seq.push(r.correct);
    skill.seqs.set(r.userId, seq);
    bySkill.set(r.skillId, skill);
  }
  const report: SkillFit[] = [];
  for (const [skillId, { key, seqs }] of bySkill) {
    const sequences = [...seqs.values()];
    const observations = sequences.reduce((n, s) => n + s.length, 0);
    const base = { key, learners: sequences.length, observations };
    if (sequences.length < MIN_LEARNERS || observations < MIN_OBSERVATIONS) {
      report.push({ ...base, fitted: false, reason: `needs ${MIN_LEARNERS} learners and ${MIN_OBSERVATIONS} answers` });
      continue;
    }
    const fit = fitBkt(sequences);
    const baseline = logLikelihood(sequences, BKT_DEFAULTS);
    if (fit.logLikelihood < baseline) {
      report.push({ ...base, fitted: false, reason: "the fit explained the data worse than the defaults" });
      continue;
    }
    await tx`
      insert into skill_bkt_params (skill_id, tenant_id, p_init, p_learn, p_slip, p_guess, learners, observations, log_likelihood, baseline_ll, fitted_at)
      values (${skillId}, ${tenantId}, ${fit.params.init}, ${fit.params.learn}, ${fit.params.slip}, ${fit.params.guess},
              ${sequences.length}, ${observations}, ${fit.logLikelihood}, ${baseline}, now())
      on conflict (skill_id) do update set p_init = excluded.p_init, p_learn = excluded.p_learn, p_slip = excluded.p_slip,
        p_guess = excluded.p_guess, learners = excluded.learners, observations = excluded.observations,
        log_likelihood = excluded.log_likelihood, baseline_ll = excluded.baseline_ll, fitted_at = now()
    `;
    report.push({
      ...base,
      fitted: true,
      params: fit.params,
      logLikelihood: fit.logLikelihood,
      baselineLogLikelihood: baseline,
    });
  }
  return report;
}

/** Background re-fit: every tenant with evidence newer than its last fit. */
export async function refitAll(sql: Sql): Promise<number> {
  const tenants = await sql<{ tenantId: string }[]>`
    select distinct e.tenant_id from mastery_evidence e
    where e.created_at > coalesce((select max(fitted_at) from skill_bkt_params p where p.tenant_id = e.tenant_id), '-infinity')
  `;
  for (const { tenantId } of tenants) await withTenant(sql, { tenantId }, (tx) => fitTenantSkills(tx, tenantId));
  return tenants.length;
}
