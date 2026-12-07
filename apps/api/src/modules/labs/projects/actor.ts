/**
 * Who works with lab projects and in which transaction: a person of an organisation or a platform
 * account. Its own part because the project rows, the routes and other lab modules all need it.
 */
import { withTenant, type Sql, type Tx } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import type { Claims } from "../../../auth/plugin.js";
import { accountIdOf } from "../../../auth/accounts.js";

/**
 * Who works with projects (ADR 0107): a person of an organisation, or a free learner's platform
 * account, whose projects belong to the account like their other Pro data.
 */
export type LabActor =
  { kind: "user"; claims: Claims; external: boolean } | { kind: "account"; claims: Claims; accountId: string };

/** A person of an organisation as an actor, without looking up whether they are external. */
export const userActor = (claims: Claims): LabActor => ({ kind: "user", claims, external: false });

/** The actor of a signed-in request: an account without an organisation, otherwise the organisation's person. */
export async function labActor(sql: Sql, claims: Claims): Promise<LabActor> {
  if (claims.kind === "account" || !claims.tid) {
    const accountId = await accountIdOf(sql, claims);
    if (!accountId) throw new HttpError(401, "unauthenticated", "sign in again");
    return { kind: "account", claims, accountId };
  }
  const [me] = await withTenant(
    sql,
    { tenantId: claims.tid },
    (tx) => tx<{ external: boolean }[]>`select external from users where id = ${claims.sub}`,
  );
  return { kind: "user", claims, external: !!me?.external };
}

/**
 * The lab's reference authors build the reference projects that play-through runs check (ADR 0192):
 * platform accounts the console appoints (`lab_reference_authors`, ADR 0450), with the lab without
 * Pro, sessions included, and only with a second step. The console's team itself has no portal account.
 */
export async function labCourseTeam(sql: Sql, actor: LabActor): Promise<boolean> {
  if (actor.kind !== "account") return false;
  const [author] =
    await sql`select 1 from lab_reference_authors where account_id = ${actor.accountId} and has_second_step(account_id)`;
  return !!author;
}

/** A person's own projects are in their organisation; an account's are kept apart from every organisation. */
export function withActor<T>(sql: Sql, actor: LabActor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return actor.kind === "user"
    ? withTenant(sql, { tenantId: actor.claims.tid }, fn)
    : (sql.begin((tx) => fn(tx as Tx)) as Promise<T>);
}
