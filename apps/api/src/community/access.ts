import { can, type Role } from "@academy/contracts";
import { accountIdOf } from "../auth/accounts.js";
import type { Claims } from "../auth/plugin.js";

import type { Sql, Tx } from "../db/client.js";
import { forbidden, notFound } from "../errors.js";

/**
 * Who someone is on the community board (ADR 0082), from the current session and current roles.
 * Nothing is cached: losing a class, an organisation or a room takes effect on the next request.
 */
export interface CommunityActor {
  accountId: string;
  /** The organisation of an organisation session (its member record), else null. */
  tenantId: string | null;
  userId: string | null;
  roles: Role[];
  /** An external learner of the organisation (a platform account learning there). */
  external: boolean;
  /** A platform account (an open learner), not an organisation's: only these see the public areas. */
  platformAccount: boolean;
  /**
   * A named moderator (the console appoints them, `community_moderators`): moderates the general areas'
   * content. The areas themselves, and the platform's own decisions, are the console's (ADR 0450).
   */
  generalModerator: boolean;
}

export async function communityActor(sql: Sql, claims: Claims): Promise<CommunityActor> {
  // An access token's session names the person, not their account (ADR 0175): look the account up.
  const accountId = await accountIdOf(sql, claims);
  if (!accountId) throw forbidden();
  const [account] = await sql<
    { id: string; tenantId: string | null }[]
  >`select id, tenant_id from accounts where id = ${accountId}`;
  if (!account) throw forbidden();
  // A named moderator acts as one only with a second step (ADR 0450): the role is platform-wide.
  const [named] =
    await sql`select 1 from community_moderators where account_id = ${account.id} and has_second_step(account_id)`;
  const actor: CommunityActor = {
    accountId: account.id,
    tenantId: null,
    userId: null,
    roles: [],
    external: false,
    platformAccount: account.tenantId === null,
    generalModerator: !!named,
  };
  if (claims.kind !== "account" && claims.tid) {
    const [user] = await sql<{ id: string; tenantId: string; roles: Role[]; external: boolean }[]>`
      select id, tenant_id, roles, external from users
      where id = ${claims.sub} and tenant_id = ${claims.tid} and account_id = ${account.id} and erased_at is null and suspended_at is null`;
    if (!user) throw forbidden();
    Object.assign(actor, { tenantId: user.tenantId, userId: user.id, roles: user.roles, external: user.external });
  }
  return actor;
}

export const orgAdmin = (a: CommunityActor) => !!a.tenantId && !a.external && can({ roles: a.roles }, "manageOrg");

/**
 * The areas this person sees, with whether they moderate each. One SQL fragment, used by every
 * query of the board: an area that isn't in it does not exist for them.
 *
 * Three closed audiences (ADR 0105): the public areas belong to platform accounts (open learners),
 * never to an organisation's accounts; an organisation's areas to its internal
 * members; a class's (and a Creative Space class room's) to its members.
 */
export function visibleAreas(tx: Sql | Tx, a: CommunityActor) {
  const tenant = a.tenantId,
    user = a.userId,
    internal = !!a.tenantId && !a.external;
  return tx`
    select ar.*,
      case ar.kind
        when 'general' then ${a.generalModerator}::boolean
        when 'organisation' then ${orgAdmin(a)}::boolean and ar.tenant_id = ${tenant}::uuid
        when 'class' then exists (select 1 from class_members cm where cm.class_id = ar.class_id and cm.user_id = ${user}::uuid and cm.role = 'teacher')
        else exists (select 1 from creative_members m where m.space_id = ar.space_id and m.status = 'active' and m.role in ('owner', 'trainer')
          and (m.account_id = ${a.accountId}::uuid or m.user_id = ${user}::uuid))
      end as moderates
    from community_areas ar
    where case ar.kind
      when 'general' then ${a.platformAccount}::boolean
      when 'organisation' then ${internal}::boolean and ar.tenant_id = ${tenant}::uuid
      when 'class' then exists (select 1 from class_members cm join classes c on c.id = cm.class_id
        where cm.class_id = ar.class_id and cm.user_id = ${user}::uuid and c.archived_at is null)
      else exists (select 1 from creative_members m join creative_spaces s on s.id = m.space_id
        where m.space_id = ar.space_id and m.status = 'active' and m.role in ('owner', 'trainer', 'student', 'viewer')
          and case when s.scope = 'platform' then m.account_id = ${a.accountId}::uuid and ${tenant}::uuid is null else m.user_id = ${user}::uuid end)
    end`;
}

export interface AreaRow {
  id: string;
  kind: "general" | "organisation" | "class" | "creative";
  tenantId: string | null;
  classId: string | null;
  spaceId: string | null;
  title: string;
  description: string;
  moderatorsPost: boolean;
  questions: boolean;
  position: number;
  archived: boolean;
  moderates: boolean;
}

/** One area as this person sees it, or 404. Archived areas are for their moderators only. */
export async function areaFor(tx: Sql | Tx, a: CommunityActor, id: string): Promise<AreaRow> {
  const [area] = await tx<AreaRow[]>`select * from (${visibleAreas(tx, a)}) v where v.id = ${id}`;
  if (!area || (area.archived && !area.moderates)) throw notFound("area");
  return area;
}

/** Writing: not archived, not muted, and in announcement areas only moderators open topics. */
export async function mutedUntil(tx: Sql | Tx, a: CommunityActor, areaId: string): Promise<Date | null> {
  const [m] = await tx<
    { until: Date }[]
  >`select until from community_mutes where area_id = ${areaId} and account_id = ${a.accountId} and until > now()`;
  return m?.until ?? null;
}
