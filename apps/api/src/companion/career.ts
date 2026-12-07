/**
 * The companion in the organisation (ADR 0146): the person's own role and its skills, the role they
 * aim for, their open required trainings, all for the person alone. The companion advises the
 * person only: it judges no one for managers or HR, proposes no one for roles, ranks no one (AI Act
 * Annex III no. 4). A learning estimate never meets a role's requirement (ADR 0070).
 */

import {
  topicsFor,
  type CareerSkill,
  type CareerView,
  type DemandTopic,
  type EscoMatch,
  type LearningWishView,
} from "@academy/contracts";
import type { Tx } from "../db/client.js";
import { now } from "../time/clock.js";
import { tenantDaySql, tenantPeriod, tenantZoneSql } from "../time/customer.js";
import type { PersonKeyring } from "../crypto/person-keys.js";
import { redact } from "../ai/gateway.js";
import { myTrainings } from "../modules/teams/records.js";
import { wishTerms } from "./courses.js";
import type { Person } from "./memory.js";

const F_TARGET = "companion_career.target_profile";
/** Trainers see a topic from this many people on. */
export const DEMAND_THRESHOLD = 5;

async function skillsOf(tx: Tx, profileId: string, userId: string): Promise<CareerSkill[]> {
  const rows = await tx<
    {
      skillId: string;
      key: string;
      name: string;
      target: number;
      level: number | null;
      expired: boolean;
      withdrawn: boolean;
      escoUri: string | null;
      escoLabel: string | null;
    }[]
  >`
    select t.skill_id, s.key, s.name, t.level as target, v.level, s.esco_uri, s.esco_label,
      coalesce(v.valid_until < ${tenantDaySql(tx)}, false) as expired, (v.withdrawn_at is not null) as withdrawn
    from job_profile_targets t join skills s on s.id = t.skill_id
    left join lateral (select level, valid_until, withdrawn_at from skill_assessments where user_id = ${userId} and skill_id = t.skill_id order by seq desc limit 1) v on true
    where t.profile_id = ${profileId} order by s.name
  `;
  const out: CareerSkill[] = [];
  for (const r of rows) {
    const status: CareerSkill["status"] = r.withdrawn
      ? "withdrawn"
      : r.expired
        ? "expired"
        : r.level === null
          ? "unknown"
          : r.level >= r.target
            ? "met"
            : "gap";
    const courses =
      status === "met"
        ? []
        : await tx<{ id: string; title: string }[]>`
      select distinct c.id, c.title from courses c join course_modules m on m.course_id = c.id join learning_objects lo on lo.module_id = m.id
      where c.status = 'published' and ${r.key} = any(lo.skill_tags) and (course_access(c.id, ${userId}) or c.listed_publicly)
      limit 3
    `;
    out.push({
      skillId: r.skillId,
      name: r.name,
      target: r.target,
      level: status === "met" || status === "gap" ? r.level : null,
      status,
      esco: r.escoUri ? { uri: r.escoUri, label: r.escoLabel ?? r.name } : null,
      courses: [...courses],
    });
  }
  return out;
}

/** The person's own career view: role, target role, profiles and open trainings; empty for external users. */
export async function careerOf(tx: Tx, keys: PersonKeyring, p: Person): Promise<CareerView> {
  const [u] = await tx<{ external: boolean }[]>`select external from users where id = ${p.userId}`;
  const none: CareerView = { inOrganisation: false, role: null, target: null, profiles: [], trainings: [] };
  if (!u || u.external) return none;
  const [role] = await tx<{ profileId: string; name: string }[]>`
    select p.id as profile_id, p.name from job_profile_assignments a join job_profiles p on p.id = a.profile_id and p.active where a.user_id = ${p.userId}
  `;
  const [c] = await tx<
    { targetProfile: string | null }[]
  >`select target_profile from companion_career where user_id = ${p.userId}`;
  const targetId = c?.targetProfile
    ? await keys.decryptOr(tx, { tenantId: p.tenantId, userId: p.userId, field: F_TARGET }, c.targetProfile, "")
    : "";
  const [target] = targetId
    ? await tx<
        { profileId: string; name: string }[]
      >`select id as profile_id, name from job_profiles where id = ${targetId} and active`
    : [];
  const profiles = await tx<
    { id: string; name: string }[]
  >`select id, name from job_profiles where active order by name`;
  const trainings = (await myTrainings(tx, p.userId))
    .filter((t) => t.kind === "mandatory" && t.state !== "done")
    .map((t) => ({ courseId: t.course.id, title: t.course.title, dueAt: t.dueAt, overdue: t.state === "overdue" }))
    .sort((a, b) => (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999"));
  return {
    inOrganisation: true,
    role: role ? { ...role, skills: await skillsOf(tx, role.profileId, p.userId) } : null,
    target: target ? { ...target, skills: await skillsOf(tx, target.profileId, p.userId) } : null,
    profiles: [...profiles],
    trainings,
  };
}

/** Sets or clears the role the person aims for, sealed; false when the profile is unknown or inactive. */
export async function setTarget(tx: Tx, keys: PersonKeyring, p: Person, profileId: string | null): Promise<boolean> {
  if (profileId) {
    const [ok] = await tx`select 1 from job_profiles where id = ${profileId} and active`;
    if (!ok) return false;
  }
  const sealed = profileId ? await keys.encrypt(tx, p.userId, F_TARGET, profileId) : null;
  await tx`
    insert into companion_career (user_id, tenant_id, target_profile) values (${p.userId}, ${p.tenantId}, ${sealed})
    on conflict (user_id) do update set target_profile = excluded.target_profile, updated_at = now()
  `;
  return true;
}

const clean = (t: string) => redact(t).replace(/[<>]/g, " ").replace(/\s+/g, " ").trim();
const skillLine = (s: CareerSkill) =>
  `- ${clean(s.name)}${s.esco ? ` (ESCO: ${clean(s.esco.label)})` : ""}: needs ${s.target}/5, ${s.status === "met" ? `met (${s.level}/5)` : s.status === "gap" ? `assessed ${s.level}/5` : "not yet shown"}${s.courses.length ? `; courses: ${s.courses.map((c) => clean(c.title)).join(", ")}` : ""}`;

/** The <career> block of a planning turn, or "" outside an organisation or when there's nothing to say. */
export function careerBlock(v: CareerView): string {
  if (!v.inOrganisation || (!v.role && !v.target && !v.trainings.length)) return "";
  return [
    "<career>",
    ...(v.role ? [`Their role: ${clean(v.role.name)}`, ...v.role.skills.map(skillLine)] : []),
    ...(v.target ? [`The role they aim for: ${clean(v.target.name)}`, ...v.target.skills.map(skillLine)] : []),
    ...(v.trainings.length
      ? [
          "Required trainings still to do:",
          ...v.trainings.map(
            (t) =>
              `- ${clean(t.title)}${t.dueAt ? `, due ${t.dueAt.slice(0, 10)}` : ""}${t.overdue ? " (overdue)" : ""}`,
          ),
        ]
      : []),
    "</career>",
  ].join("\n");
}

/** The anonymous topic a wish counts in: the topic map's entry, else a few of its words. */
export function demandTopic(w: LearningWishView): { key: string; label: string } {
  const entry = topicsFor([w.wish.topic, w.wish.area].filter(Boolean).join(" "))[0];
  if (entry) return { key: entry.key, label: entry.title };
  const words = wishTerms(w.wish).slice(0, 3).sort();
  return { key: words.join("+") || "other", label: words.join(", ") || "Other" };
}

/** Reports a wish as anonymous demand, or takes it back. Counted per topic and month, never per person. */
export async function reportDemand(tx: Tx, p: Person, w: LearningWishView, report: boolean): Promise<void> {
  // The month as text: as a JavaScript Date it would come back as an instant and miss the date column in a
  // session in any zone but UTC (the count was never taken back in Paris).
  const [row] = await tx<{ demandKey: string | null; demandMonth: string | null }[]>`
    select demand_key, demand_month::text as demand_month from companion_wishes where id = ${w.id} and user_id = ${p.userId} for update
  `;
  if (!row) return;
  if (report && !row.demandKey) {
    const t = demandTopic(w);
    // The organisation's month (ADR 0535, stage 2, R3), as a calendar date.
    const month = (await tenantPeriod(tx, p.tenantId, "month")).key;
    await tx`
      insert into org_demand_signals (tenant_id, topic_key, label, month, count) values (${p.tenantId}, ${t.key}, ${t.label}, ${month}::date, 1)
      on conflict (tenant_id, topic_key, month) do update set count = org_demand_signals.count + 1
    `;
    await tx`update companion_wishes set demand_key = ${t.key}, demand_month = ${month}::date where id = ${w.id}`;
  }
  if (!report && row.demandKey) {
    await tx`update org_demand_signals set count = greatest(count - 1, 0) where topic_key = ${row.demandKey} and month = ${row.demandMonth}::date`;
    await tx`update companion_wishes set demand_key = null, demand_month = null where id = ${w.id}`;
  }
}

/** Takes back the demand of the person's wishes (one, or all) before they are deleted. */
export async function withdrawDemand(tx: Tx, p: Person, wishId?: string): Promise<void> {
  await tx`
    update org_demand_signals s set count = greatest(s.count - x.n, 0)
    from (
      select demand_key, demand_month, count(*)::int as n from companion_wishes
      where user_id = ${p.userId} and demand_key is not null ${wishId ? tx`and id = ${wishId}` : tx``}
      group by demand_key, demand_month
    ) x
    where s.tenant_id = ${p.tenantId} and s.topic_key = x.demand_key and s.month = x.demand_month
  `;
}

/** For trainers: topics people asked for in the last three months, from 5 people on, without people. */
export async function demandTopics(tx: Tx): Promise<DemandTopic[]> {
  return tx<DemandTopic[]>`
    select topic_key, max(label) as label, sum(count)::int as count from org_demand_signals
    -- zone: customer – the organisation's month (ADR 0535, R3): its first day, two months back, as calendar dates
    where month >= ((date_trunc('month', ${now()}::timestamptz, ${tenantZoneSql(tx)}) at time zone ${tenantZoneSql(tx)})::date - interval '2 months')::date
    group by topic_key having sum(count) >= ${DEMAND_THRESHOLD} order by count desc, label
  `;
}

/** Skills of the EU's skill map (ESCO) for a word, from its public API. Only the word goes there. */
export async function escoSearch(q: string, language: string, fetcher: typeof fetch = fetch): Promise<EscoMatch[]> {
  const url = `https://ec.europa.eu/esco/api/search?type=skill&limit=8&language=${encodeURIComponent(language)}&text=${encodeURIComponent(q)}`;
  const res = await fetcher(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`ESCO answered ${res.status}`);
  const body = (await res.json()) as { _embedded?: { results?: { uri?: string; title?: string }[] } };
  return (body._embedded?.results ?? []).filter((r) => r.uri && r.title).map((r) => ({ uri: r.uri!, label: r.title! }));
}
