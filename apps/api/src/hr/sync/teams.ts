/** The teams that follow the HR system's department or location, kept in step at the end of an applied run. */
import type { Tx } from "../../db/client.js";
import { grantRole, reconcile, withdrawRole } from "../../modules/teams/records.js";
import type { HrPerson } from "../source.js";

/** What syncTeams works on: the field the teams follow, the run's people, their accounts here and the local day. */
export interface TeamSync {
  tenantId: string;
  field: "department" | "location";
  people: HrPerson[];
  idOf: Map<string, string>;
  day: string;
}

/** One team per value of the field; members are the active people with that value (others leave). */
export async function syncTeams(tx: Tx, { tenantId, field, people, idOf, day }: TeamSync) {
  const want = new Map<string, Set<string>>();
  for (const p of people) {
    const value = p.fields[field]?.trim();
    const id = idOf.get(p.externalId);
    if (!value || !id || !p.active || (p.endDate !== null && p.endDate < day)) continue;
    (want.get(value) ?? want.set(value, new Set()).get(value)!).add(id);
  }
  const teams = await tx<{ id: string; externalId: string; grantsRole: import("@academy/contracts").Role | null }[]>`
    select id, external_id, grants_role from teams where source = 'hr' and external_id like ${`${field}:%`}
  `;
  const byKey = new Map(teams.map((t) => [t.externalId, t]));
  for (const value of want.keys()) {
    const key = `${field}:${value}`;
    if (byKey.has(key)) continue;
    const [t] = await tx<{ id: string }[]>`
      insert into teams (tenant_id, name, source, external_id) values (${tenantId}, ${value.slice(0, 120)}, 'hr', ${key}) returning id
    `;
    byKey.set(key, { id: t!.id, externalId: key, grantsRole: null });
  }
  for (const t of byKey.values()) {
    const members = want.get(t.externalId.slice(field.length + 1)) ?? new Set<string>();
    const current = (await tx<{ userId: string }[]>`select user_id from team_members where team_id = ${t.id}`).map(
      (m) => m.userId,
    );
    for (const id of current.filter((x) => !members.has(x))) {
      await tx`delete from team_members where team_id = ${t.id} and user_id = ${id}`;
      await withdrawRole(tx, t.id, id, { via: "hr" });
      await reconcile(tx, tenantId, { userId: id });
    }
    for (const id of [...members].filter((x) => !current.includes(x))) {
      await tx`insert into team_members (tenant_id, team_id, user_id, source) values (${tenantId}, ${t.id}, ${id}, 'sync') on conflict do nothing`;
      if (t.grantsRole) await grantRole(tx, { tenantId, teamId: t.id, role: t.grantsRole, userId: id }, { via: "hr" });
    }
    await reconcile(tx, tenantId, { teamId: t.id });
  }
}
