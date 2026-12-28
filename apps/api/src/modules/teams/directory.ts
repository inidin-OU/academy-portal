/** Directory teams: Entra and Google groups read in and synced into teams, roles and employment data. */
import type { FastifyBaseLogger } from "fastify";
import { directoryFailure, unresolvedManagerWarning } from "./directory-failure.js";
import type { Redis } from "ioredis";
import { SignJWT, importPKCS8 } from "jose";
import { UpdateEmploymentRequest, type EntraGroup, type Role } from "@academy/contracts";
import { isUniqueViolation, withTenant, type Sql, type Tx } from "../../db/client.js";
import { revokeTokens } from "../../auth/plugin.js";
import { domainOf } from "../../auth/sso.js";
import {
  clientCredentialsToken,
  GraphError,
  GraphReader,
  type GoogleEndpoints,
  type GraphEndpoints,
} from "../../auth/graph.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import { F_DIRECTORY, F_SECRET, directoryOf, type ConnectionRow } from "../sso/repo.js";
import { addMember, companyAccount, membershipOf } from "../sso/people.js";
import { grantRole, reconcile, withdrawRole } from "./records.js";
import { updateEmployment, withoutHrFields } from "./management.js";
import { unreadBody } from "../../logging/ignored.js";

const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/admin.directory.group.readonly",
  "https://www.googleapis.com/auth/admin.directory.group.member.readonly",
];

/** What the directory sync needs: database, Redis, keyring and the identity directory. */
export interface DirectoryDeps {
  log?: Pick<FastifyBaseLogger, "warn">;
  sql: Sql;
  redis: Redis;
  keyring: Keyring;
  identities: IdentityDirectory;
  cellId: string;
  graph: GraphEndpoints;
  google: GoogleEndpoints;
}

/** A person in a directory group: only enabled people with an address count. */
interface DirectoryPerson {
  id: string;
  email: string;
  name: string | null;
  active: boolean;
  employment?: UpdateEmploymentRequest;
  /** undefined: not supplied; null: explicitly no manager; otherwise Entra object id. */
  managerSubject?: string | null;
}

/** Reading one organisation's directory, Microsoft Entra or Google Workspace. */
interface DirectoryReader {
  searchGroups(q: string): Promise<EntraGroup[]>;
  members(groupId: string): Promise<DirectoryPerson[]>;
  /** Who a person is in the directory: their own ids and every group they are in (ADR 0020). */
  principalsOf(person: { email: string; subject: string | null }): Promise<DirectoryPrincipal[]>;
}

/** A person's id or a group of theirs, as knowledge sources name them (see knowledge/principals.ts). */
export interface DirectoryPrincipal {
  kind: "user" | "group";
  system: "entra" | "ad" | "google";
  id: string;
}

const unseal = (deps: DirectoryDeps, c: ConnectionRow, field: string, value: string) =>
  withTenant(deps.sql, { tenantId: c.tenantId }, (tx) => deps.keyring.decrypt(tx, c.tenantId, field, value));

/** Entra: the company sign-in's own app registration, app-only (GroupMember.Read.All, User.Read.All). */
async function entraReader(deps: DirectoryDeps, c: ConnectionRow): Promise<DirectoryReader> {
  const directory = directoryOf(c.issuer);
  if (!directory) throw new GraphError(400, "the team's company sign-in is not a Microsoft Entra connection");
  const token = await clientCredentialsToken(deps.graph, {
    tenantId: directory,
    clientId: c.clientId,
    clientSecret: await unseal(deps, c, F_SECRET, c.clientSecret),
  });
  const graph = new GraphReader(deps.graph, token.value);
  return {
    async searchGroups(q) {
      const search = q.trim().replace(/"/g, "");
      const path = search
        ? `/v1.0/groups?$search=${encodeURIComponent(`"displayName:${search}"`)}&$select=id,displayName,mail&$top=25`
        : `/v1.0/groups?$select=id,displayName,mail&$top=25`;
      const groups = await graph.all<{ id: string; displayName: string | null; mail: string | null }>(
        path,
        { ConsistencyLevel: "eventual" },
        25,
      );
      return groups.map((g) => ({ id: g.id, displayName: g.displayName ?? g.id, mail: g.mail }));
    },
    async members(groupId) {
      const users = await graph.all<{
        id: string;
        mail: string | null;
        userPrincipalName: string | null;
        displayName: string | null;
        accountEnabled?: boolean;
      }>(
        `/v1.0/groups/${encodeURIComponent(groupId)}/transitiveMembers/microsoft.graph.user?$select=id,mail,userPrincipalName,displayName,accountEnabled&$top=999`,
      );
      type Profile = {
        id: string;
        jobTitle?: string | null;
        department?: string | null;
        officeLocation?: string | null;
        employeeId?: string | null;
        manager?: { id?: string } | null;
      };
      const profiles = new Map<string, Profile>();
      // List users supports application permissions and manager expansion. Small batches avoid
      // reading the entire directory and keep the filter/URL bounded.
      for (let i = 0; i < users.length; i += 15) {
        const filter = users
          .slice(i, i + 15)
          .map((u) => `id eq '${u.id.replace(/'/g, "''")}'`)
          .join(" or ");
        const rows = await graph.all<Profile>(
          `/v1.0/users?$filter=${encodeURIComponent(filter)}&$select=id,jobTitle,department,officeLocation,employeeId&$expand=manager($select=id)&$top=100`,
        );
        for (const row of rows) profiles.set(row.id, row);
      }
      return users.map((u) => {
        const profile = profiles.get(u.id);
        const employment = profile
          ? UpdateEmploymentRequest.parse({
              jobTitle: profile.jobTitle,
              department: profile.department,
              location: profile.officeLocation,
              employeeNumber: profile.employeeId,
            })
          : undefined;
        return {
          id: u.id,
          email: (u.mail ?? u.userPrincipalName ?? "").toLowerCase(),
          name: u.displayName,
          active: u.accountEnabled !== false,
          employment,
          managerSubject: profile?.manager === null ? null : profile?.manager?.id,
        };
      });
    },
    async principalsOf(person) {
      // The object id from the sign-in, else the address as user principal name.
      const [user] = await graph.all<{ id: string; onPremisesSecurityIdentifier: string | null }>(
        `/v1.0/users?$filter=${encodeURIComponent(person.subject ? `id eq '${person.subject}'` : `userPrincipalName eq '${person.email.replace(/'/g, "''")}'`)}&$select=id,onPremisesSecurityIdentifier`,
        {},
        1,
      );
      if (!user) return [];
      const groups = await graph.all<{ id: string; onPremisesSecurityIdentifier: string | null }>(
        `/v1.0/users/${encodeURIComponent(user.id)}/transitiveMemberOf/microsoft.graph.group?$select=id,onPremisesSecurityIdentifier&$top=999`,
      );
      // Synced from Active Directory: file servers name them by their SIDs.
      return [
        { kind: "user" as const, system: "entra" as const, id: user.id },
        // File servers name accounts and groups alike by SID; connectors report them as groups.
        ...(user.onPremisesSecurityIdentifier
          ? [{ kind: "group" as const, system: "ad" as const, id: user.onPremisesSecurityIdentifier }]
          : []),
        ...groups.flatMap((g) => [
          { kind: "group" as const, system: "entra" as const, id: g.id },
          ...(g.onPremisesSecurityIdentifier
            ? [{ kind: "group" as const, system: "ad" as const, id: g.onPremisesSecurityIdentifier }]
            : []),
        ]),
      ];
    },
  };
}

/**
 * Google Workspace: a service account with domain-wide delegation acts as a Workspace
 * administrator (JWT bearer grant) and reads groups and their members through the Directory API.
 */
async function googleReader(deps: DirectoryDeps, c: ConnectionRow): Promise<DirectoryReader> {
  if (!c.directoryKey || !c.directoryAdmin)
    throw new GraphError(400, "the Google sign-in has no service account for reading the directory");
  const key = JSON.parse(await unseal(deps, c, F_DIRECTORY, c.directoryKey)) as {
    client_email: string;
    private_key: string;
  };
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: GOOGLE_SCOPES.join(" ") })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(key.client_email)
    .setSubject(c.directoryAdmin)
    .setAudience(deps.google.tokenUrl)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(await importPKCS8(key.private_key, "RS256"));
  const res = await fetch(deps.google.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(unreadBody("teams.graph", {}))) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !body.access_token)
    throw new GraphError(
      res.status === 400 || res.status === 401 ? 403 : res.status,
      `Google sign-in failed: ${body.error_description ?? body.error ?? res.status}`,
    );
  const get = async <T>(url: string): Promise<T> => {
    const r = await fetch(url, {
      headers: { authorization: `Bearer ${body.access_token}`, accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    const out = (await r.json().catch(unreadBody("teams.graph", {}))) as T & { error?: { message?: string } };
    if (!r.ok) throw new GraphError(r.status, `Google Directory ${r.status}: ${out.error?.message ?? ""}`);
    return out;
  };
  const dir = deps.google.directoryUrl.replace(/\/$/, "");
  return {
    async searchGroups(q) {
      const search = q.trim().replace(/['"\\]/g, "");
      const out = await get<{ groups?: { id: string; email: string; name: string }[] }>(
        `${dir}/groups?customer=my_customer&maxResults=25${search ? `&query=${encodeURIComponent(`name:${search}*`)}` : ""}`,
      );
      return (out.groups ?? []).map((g) => ({ id: g.email, displayName: g.name || g.email, mail: g.email }));
    },
    async members(groupKey) {
      const people: DirectoryPerson[] = [];
      let page: string | undefined;
      do {
        const out = await get<{
          members?: { id: string; email: string; type: string; status?: string }[];
          nextPageToken?: string;
        }>(
          `${dir}/groups/${encodeURIComponent(groupKey)}/members?includeDerivedMembership=true&maxResults=200${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`,
        );
        for (const m of out.members ?? []) {
          if (m.type === "USER")
            people.push({
              id: m.id,
              email: m.email.toLowerCase(),
              name: null,
              active: !m.status || m.status === "ACTIVE",
            });
        }
        page = out.nextPageToken;
      } while (page && people.length < 50_000);
      return people;
    },
    async principalsOf(person) {
      const groups: DirectoryPrincipal[] = [];
      let page: string | undefined;
      do {
        const out = await get<{ groups?: { email: string }[]; nextPageToken?: string }>(
          `${dir}/groups?userKey=${encodeURIComponent(person.email)}&maxResults=200${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`,
        );
        for (const g of out.groups ?? []) groups.push({ kind: "group", system: "google", id: g.email.toLowerCase() });
        page = out.nextPageToken;
      } while (page && groups.length < 5000);
      return groups;
    },
  };
}

/** A person's ids and groups in the organisation's directory behind a company sign-in (ADR 0020). */
export async function directoryPrincipals(
  deps: DirectoryDeps,
  c: ConnectionRow,
  person: { email: string; subject: string | null },
): Promise<DirectoryPrincipal[]> {
  return (await readerFor(deps, c)).principalsOf(person);
}

function readerFor(deps: DirectoryDeps, c: ConnectionRow): Promise<DirectoryReader> {
  if (c.provider === "microsoft") return entraReader(deps, c);
  if (c.provider === "google") return googleReader(deps, c);
  throw new GraphError(400, "groups can be read from Microsoft Entra or Google Workspace sign-ins only");
}

const connection = async (sql: Sql, id: string | null) =>
  id ? ((await sql<ConnectionRow[]>`select * from sso_connections where id = ${id}`)[0] ?? null) : null;

/** Groups of the organisation's directory whose name starts with `q` (for picking a team's group). */
export async function searchGroups(deps: DirectoryDeps, c: ConnectionRow, q: string): Promise<EntraGroup[]> {
  return (await readerFor(deps, c)).searchGroups(q);
}

/**
 * The group's people as members here: every enabled person whose address lies in a proven domain, with an account
 * and a membership created for those who never signed in. Also the people whose employment data the group carries.
 */
async function wantedMembers(deps: DirectoryDeps, c: ConnectionRow, people: DirectoryPerson[], proven: string[]) {
  const { sql } = deps;
  const wanted = new Set<string>();
  const employment = new Map<string, DirectoryPerson>();
  for (const p of people) {
    if (!p.active || !p.email.includes("@") || !proven.includes(domainOf(p.email))) continue;
    const account = await companyAccount(deps, c, { subject: p.id, email: p.email, name: p.name, verified: true });
    try {
      const member = (await membershipOf(sql, c, account)) ?? (await addMember(deps, c, account, false));
      wanted.add(member.id);
      if (p.employment || p.managerSubject !== undefined) employment.set(member.id, p);
    } catch (err) {
      // Someone with this address is already here without an account (an LMS-created person).
      if (!isUniqueViolation(err)) throw err;
    }
  }
  return { wanted, employment };
}

/**
 * Applies one directory snapshot's employment data: managers resolved by their directory subject, changed reporting
 * lines removed first so valid reversals pass, then each change validated. Returns how many managers stayed unresolved.
 */
async function applyEmployment(
  tx: Tx,
  tenantId: string,
  employment: Map<string, DirectoryPerson>,
  idsBySubject: Map<string, string>,
): Promise<number> {
  let unresolved = 0;
  if (employment.size) await tx`select id from tenants where id = ${tenantId} for update`;
  const changes = new Map<string, import("@academy/contracts").UpdateEmploymentRequest>();
  for (const [id, person] of employment) {
    const change = { ...person.employment };
    if (person.managerSubject !== undefined) {
      change.managerId = person.managerSubject ? (idsBySubject.get(person.managerSubject) ?? null) : null;
    }
    const allowed = await withoutHrFields(tx, {}, change, "entra");
    if (allowed.managerId !== undefined && person.managerSubject && !allowed.managerId) unresolved++;
    changes.set(id, allowed);
  }
  const managers = changes.size
    ? new Map(
        (
          await tx<{ id: string; managerId: string | null }[]>`
    select id, manager_id from users where id in ${tx([...changes.keys()])}
  `
        ).map((u) => [u.id, u.managerId]),
      )
    : new Map<string, string | null>();
  const rewired = [...changes]
    .filter(([id, change]) => change.managerId !== undefined && change.managerId !== managers.get(id))
    .map(([id]) => id);
  if (rewired.length)
    await tx`update users set manager_id = null, employment_field_sources = employment_field_sources - 'managerId' where id in ${tx(rewired)}`;
  for (const [id, change] of changes)
    await updateEmployment(tx, { tenantId, actorId: null, userId: id }, change, "entra");
  return unresolved;
}

/**
 * Puts a team's members in line with its directory group: every enabled person in the group
 * (nested groups included) whose address lies in a proven domain becomes a member, with an
 * account and a membership created for those who never signed in, so they are assigned and
 * reminded from day one. Members the sync added leave when they leave the group; people added
 * by hand stay. Failures (a missing permission, a removed group) are kept on the team.
 */
export async function syncDirectoryTeam(deps: DirectoryDeps, tenantId: string, teamId: string): Promise<void> {
  const { sql } = deps;
  const [team] = await withTenant(
    sql,
    { tenantId },
    (tx) => tx<{ connectionId: string | null; externalId: string | null; grantsRole: Role | null }[]>`
    select connection_id, external_id, grants_role from teams where id = ${teamId} and source in ('entra', 'google')
  `,
  );
  if (!team) return;
  const changed: string[] = [];
  let c: ConnectionRow | null = null;
  try {
    c = await connection(sql, team.connectionId);
    if (!c) throw new GraphError(400, "the team's company sign-in was removed");
    const people = await (await readerFor(deps, c)).members(team.externalId!);
    const proven = (
      await sql<
        { domain: string }[]
      >`select domain from sso_domains where connection_id = ${c.id} and verified_at is not null`
    ).map((d) => d.domain);
    const { wanted, employment } = await wantedMembers(deps, c, people, proven);
    const directoryPeople =
      c.provider === "microsoft"
        ? await sql<{ subject: string; userId: string }[]>`
      select i.subject, u.id as user_id from user_identities i join users u on u.account_id = i.account_id
      where i.provider = 'sso' and i.connection_id = ${c.id} and u.tenant_id = ${tenantId}
        and not u.external and u.erased_at is null and u.suspended_at is null`
        : [];
    const idsBySubject = new Map(directoryPeople.map((p) => [p.subject, p.userId]));
    let unresolvedManagers = 0;
    await withTenant(sql, { tenantId }, async (tx) => {
      // Apply one directory snapshot atomically, including valid reversals of reporting lines.
      // Each new edge is validated in applyEmployment; a final cycle rolls the entire snapshot back.
      unresolvedManagers += await applyEmployment(tx, tenantId, employment, idsBySubject);
      const current = new Map(
        (
          await tx<
            { userId: string; source: string }[]
          >`select user_id, source from team_members where team_id = ${teamId}`
        ).map((m) => [m.userId, m.source]),
      );
      for (const id of wanted) {
        if (current.has(id)) continue;
        await tx`insert into team_members (tenant_id, team_id, user_id, source) values (${tenantId}, ${teamId}, ${id}, 'sync') on conflict do nothing`;
        if (
          team.grantsRole &&
          (await grantRole(tx, { tenantId, teamId, role: team.grantsRole, userId: id }, { via: "directory" }))
        )
          changed.push(id);
      }
      for (const [id, source] of current) {
        if (source !== "sync" || wanted.has(id)) continue;
        await tx`delete from team_members where team_id = ${teamId} and user_id = ${id}`;
        if (await withdrawRole(tx, teamId, id, { via: "directory" })) changed.push(id);
      }
      await reconcile(tx, tenantId);
      await tx`update teams set synced_at = now(), sync_error = ${unresolvedManagers ? unresolvedManagerWarning(unresolvedManagers) : null} where id = ${teamId}`;
    });
  } catch (err) {
    const message = directoryFailure(deps.log ?? console, c, err);
    await withTenant(
      sql,
      { tenantId },
      (tx) => tx`update teams set synced_at = now(), sync_error = ${message.slice(0, 500)} where id = ${teamId}`,
    );
  }
  for (const id of changed) await revokeTokens(deps.redis, id);
}

/** The daily sync of every organisation's directory teams. */
export async function syncAllDirectoryTeams(deps: DirectoryDeps): Promise<number> {
  const teams = await deps.sql<{ id: string; tenantId: string }[]>`
    select id, tenant_id from teams where source in ('entra', 'google') order by synced_at nulls first
  `;
  for (const t of teams) await syncDirectoryTeam(deps, t.tenantId, t.id);
  return teams.length;
}

/**
 * At a company sign-in: the groups in the token decide the person's teams of this connection.
 * Returns whether their roles changed (the session about to be issued must carry the new ones).
 */
export async function teamsFromGroups(
  sql: Sql,
  redis: Redis,
  c: ConnectionRow,
  userId: string,
  groups: string[],
): Promise<boolean> {
  return withTenant(sql, { tenantId: c.tenantId }, async (tx) => {
    const teams = await tx<{ id: string; externalId: string; grantsRole: Role | null; source: string | null }[]>`
      select t.id, t.external_id, t.grants_role, m.source from teams t
      left join team_members m on m.team_id = t.id and m.user_id = ${userId}
      where t.connection_id = ${c.id} and t.source = 'entra'
    `;
    let changed = false;
    for (const t of teams) {
      const inGroup = groups.includes(t.externalId);
      if (inGroup && !t.source) {
        await tx`insert into team_members (tenant_id, team_id, user_id, source) values (${c.tenantId}, ${t.id}, ${userId}, 'sync') on conflict do nothing`;
        if (
          t.grantsRole &&
          (await grantRole(
            tx,
            { tenantId: c.tenantId, teamId: t.id, role: t.grantsRole, userId },
            { via: "directory" },
          ))
        )
          changed = true;
      } else if (!inGroup && t.source === "sync") {
        await tx`delete from team_members where team_id = ${t.id} and user_id = ${userId}`;
        if (await withdrawRole(tx, t.id, userId, { via: "directory" })) changed = true;
      }
    }
    if (teams.length) await reconcile(tx, c.tenantId, { userId });
    return changed;
  }).then(async (changed) => {
    // Sessions elsewhere carry the old roles.
    if (changed) await revokeTokens(redis, userId, Math.floor(Date.now() / 1000) - 1);
    return changed;
  });
}
