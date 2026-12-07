import { withTenant, type Tx } from "../db/client.js";
import type { ConnectionRow } from "../modules/sso/repo.js";
import { directoryPrincipals, type DirectoryDeps } from "../modules/teams/directory.js";

interface Logger {
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

type Found = { kind: string; system: string; external_id: string; via: "email" | "directory" | "team" };

/** People resolved per run, and how often each is resolved again. */
const BATCH = 10;

/**
 * Gives a group or label administrators mapped to teams to the teams' members (ADR 0020): they
 * count as in the group, or cleared for the label. For one person, or the whole organisation.
 */
export async function refreshMappings(tx: Tx, tenantId: string, userId?: string): Promise<void> {
  await tx`delete from knowledge_person_principals where via = 'mapping' ${userId ? tx`and user_id = ${userId}` : tx``}`;
  await tx`
    insert into knowledge_person_principals (tenant_id, user_id, kind, system, external_id, via)
    select distinct ${tenantId}::uuid, tm.user_id, p.kind, p.system, p.external_id, 'mapping'
    from knowledge_principal_teams pt
    join knowledge_principals p on p.id = pt.principal_id
    join team_members tm on tm.team_id = pt.team_id
    ${userId ? tx`where tm.user_id = ${userId}` : tx``}
    on conflict do nothing
  `;
}

/**
 * Who a person is in the sources (ADR 0020): their address and its domain, the groups behind the
 * synced teams they are in, and, through each company sign-in, their ids and groups in Microsoft
 * Entra (with the SIDs of groups synced from Active Directory) or Google Workspace. A directory
 * that can't be read keeps what it gave last time.
 */
export async function resolvePerson(
  deps: DirectoryDeps & { log: Logger },
  tenantId: string,
  userId: string,
): Promise<void> {
  const { sql, log } = deps;
  const person = await withTenant(sql, { tenantId }, async (tx) => {
    const [u] = await tx<
      { email: string; accountId: string | null }[]
    >`select email, account_id from users where id = ${userId} and erased_at is null`;
    if (!u) return null;
    const teams = await tx<{ source: string; externalId: string }[]>`
      select t.source, t.external_id from team_members tm join teams t on t.id = tm.team_id
      where tm.user_id = ${userId} and t.source in ('entra', 'google', 'scim') and t.external_id is not null
    `;
    const connections = await tx<
      ConnectionRow[]
    >`select * from sso_connections where active and provider in ('microsoft', 'google')`;
    return { ...u, teams, connections };
  });
  if (!person) return;
  const email = person.email.toLowerCase();
  const found: Found[] = [
    { kind: "user", system: "email", external_id: email, via: "email" },
    { kind: "group", system: "domain", external_id: email.split("@")[1] ?? "", via: "email" },
    ...person.teams.map((t): Found => ({
      kind: "group",
      system: t.source,
      external_id: t.source === "google" ? t.externalId.toLowerCase() : t.externalId,
      via: "team",
    })),
  ];
  let directoryRead = true;
  for (const c of person.connections) {
    // The person's id at that sign-in, if they used it (sign-in identities belong to the account).
    const [identity] = person.accountId
      ? await sql<
          { subject: string }[]
        >`select subject from user_identities where account_id = ${person.accountId} and connection_id = ${c.id} and provider = 'sso'`
      : [];
    try {
      for (const p of await directoryPrincipals(deps, c, { email, subject: identity?.subject ?? null })) {
        found.push({ kind: p.kind, system: p.system, external_id: p.id, via: "directory" });
      }
    } catch (err) {
      directoryRead = false;
      log.warn(
        { err: err instanceof Error ? err.message : String(err), connection: c.id },
        "knowledge: a directory couldn't be read for a person's groups",
      );
    }
  }
  const rows = [
    ...new Map(
      found.filter((f) => f.external_id).map((f) => [`${f.kind}|${f.system}|${f.external_id}|${f.via}`, f]),
    ).values(),
  ];
  await withTenant(sql, { tenantId }, async (tx) => {
    await tx`
      delete from knowledge_person_principals where user_id = ${userId}
        and via in ${tx(directoryRead ? ["email", "team", "directory"] : ["email", "team"])}
    `;
    if (rows.length) {
      await tx`
        insert into knowledge_person_principals ${tx(
          rows.map((r) => ({ tenant_id: tenantId, user_id: userId, ...r })),
          "tenant_id",
          "user_id",
          "kind",
          "system",
          "external_id",
          "via",
        )}
        on conflict do nothing
      `;
    }
    await refreshMappings(tx, tenantId, userId);
    await tx`update users set knowledge_principals_at = now() where id = ${userId}`;
  });
}

/**
 * Keeps people's principals current (ADR 0020): those never resolved first, then everyone once a
 * day, in organisations with knowledge sources. Administrators can ask for all again.
 */
export class PrincipalResolver {
  private running = false;
  private loops: Promise<void>[] = [];

  constructor(private readonly deps: DirectoryDeps & { log: Logger; pollMs?: number }) {}

  async processNext(): Promise<boolean> {
    // Claimed for an hour: a person that fails is tried again then, not at once.
    const people = await this.deps.sql<{ id: string; tenantId: string }[]>`
      update users u set knowledge_principals_at = now() - interval '23 hours'
      where u.id in (
        select u2.id from users u2 join tenants t on t.id = u2.tenant_id and t.knowledge_sources
        where u2.erased_at is null and (u2.knowledge_principals_at is null or u2.knowledge_principals_at < now() - interval '1 day')
        order by u2.knowledge_principals_at nulls first limit ${BATCH}
        for update of u2 skip locked
      )
      returning u.id, u.tenant_id
    `;
    for (const p of people) {
      await resolvePerson(this.deps, p.tenantId, p.id).catch((err) =>
        this.deps.log.error({ err, userId: p.id }, "knowledge: resolving a person's principals failed"),
      );
    }
    return people.length > 0;
  }

  start(): void {
    this.running = true;
    this.loops.push(
      (async () => {
        while (this.running) {
          let worked = false;
          try {
            worked = await this.processNext();
          } catch (err) {
            this.deps.log.error({ err }, "knowledge principal resolver error");
          }
          if (!worked && this.running) await new Promise((r) => setTimeout(r, this.deps.pollMs ?? 60_000));
        }
      })(),
    );
  }

  async stop(): Promise<void> {
    this.running = false;
    await Promise.all(this.loops);
    this.loops = [];
  }
}
