import type { Redis } from "ioredis";
import { withTenant, type Sql } from "../../db/client.js";
import { revokeAccount } from "../../auth/plugin.js";
import { accountsByEmail, loadAccount, proveMailbox, type AccountRow } from "../../auth/accounts.js";
import type { UserRow } from "../../auth/session.js";
import { SsoError, type CompanyIdentity } from "../../auth/sso.js";
import { appendEvent } from "../../events/outbox.js";
import { audit } from "../../compliance/audit.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import type { ConnectionRow } from "./repo.js";

export interface PeopleDeps {
  sql: Sql;
  redis: Redis;
  identities: IdentityDirectory;
  cellId: string;
}

/**
 * The account behind a company identity, connecting it the first time: the one already connected,
 * else the one with the address in this organisation (the company vouches for the mailbox, so what
 * someone else may have set up before goes), else a new, verified account of this organisation
 * (ADR 0023). A platform account with the address is never touched, not even one that learns here
 * from the catalog. Used by the sign-in and the directory sync.
 */
export async function companyAccount(
  { sql, redis }: PeopleDeps,
  c: ConnectionRow,
  person: CompanyIdentity,
): Promise<AccountRow> {
  const [linked] = await sql<AccountRow[]>`
    select a.* from user_identities i join accounts a on a.id = i.account_id
    where i.provider = 'sso' and i.connection_id = ${c.id} and i.subject = ${person.subject}
  `;
  if (linked) return linked;
  let [account] = (await accountsByEmail(sql, person.email, { tenantId: c.tenantId })).filter(
    (a) => a.tenantId === c.tenantId,
  );
  let proved = false;
  const existed = !!account;
  if (account) {
    // Only an address the provider vouches for takes over an account that is already there: an
    // OpenID provider that lets anyone register any address would otherwise hand out every
    // account of the organisation, its global administrator's too.
    if (!person.verified) throw new SsoError("sso_email_unverified");
    proved = await proveMailbox(sql, account);
    if (proved) await revokeAccount(redis, account.id, Math.floor(Date.now() / 1000));
  } else {
    const [created] = await sql<
      { id: string }[]
    >`select link_org_account(${c.tenantId}, ${person.email}, ${person.name ?? person.email}, null) as id`;
    if (person.verified)
      await sql`update accounts set email_verified_at = now() where id = ${created!.id} and email_verified_at is null`;
    account = (await loadAccount(sql, created!.id))!;
  }
  await sql`
    insert into user_identities (account_id, provider, connection_id, subject, email)
    values (${account.id}, 'sso', ${c.id}, ${person.subject}, ${person.email})
    on conflict (account_id, connection_id) where provider = 'sso' do update set subject = excluded.subject, email = excluded.email
  `;
  // Connecting a company identity is a way into the account from now on: on the organisation's
  // record, with whether it took over an account that had its own sign-in.
  const target = account.id;
  await withTenant(sql, { tenantId: c.tenantId }, (tx) =>
    audit(tx, {
      tenantId: c.tenantId,
      actorId: null,
      action: "account.identity_connected",
      target: `account:${target}`,
      details: { source: "sso", connection: c.id, existingAccount: existed, ownSignInRemoved: proved },
    }),
  );
  return (await loadAccount(sql, account.id))!;
}

/** The account's membership in the connection's organisation, if any. */
export async function membershipOf(sql: Sql, c: ConnectionRow, account: AccountRow): Promise<UserRow | null> {
  const [m] = await sql<
    UserRow[]
  >`select * from users where tenant_id = ${c.tenantId} and account_id = ${account.id} and erased_at is null`;
  return m ?? null;
}

/**
 * Makes the account a member with the connection's roles: joined now (signing in), or, when the
 * directory sync brings someone in before their first sign-in, not yet joined.
 */
export async function addMember(
  { sql, identities, cellId }: PeopleDeps,
  c: ConnectionRow,
  account: AccountRow,
  joined: boolean,
): Promise<UserRow> {
  const user = await withTenant(sql, { tenantId: c.tenantId }, async (tx) => {
    const [u] = await tx<UserRow[]>`
      insert into users (tenant_id, email, name, roles, locale, account_id, joined_at)
      values (${c.tenantId}, ${account.email}, ${account.name || account.email}, ${tx.array(c.defaultRoles)}, ${account.locale}, ${account.id},
              ${joined ? tx`now()` : tx`null`})
      returning *
    `;
    await appendEvent(
      tx,
      c.tenantId,
      "user.created",
      { userId: u!.id, email: account.email, roles: c.defaultRoles },
      `users/${u!.id}`,
    );
    await audit(tx, {
      tenantId: c.tenantId,
      actorId: joined ? u!.id : null,
      action: joined ? "user.joined" : "user.synced",
      target: `user:${u!.id}`,
      details: { method: "sso", connection: c.id },
    });
    return u!;
  });
  await identities.add(account.email, { tenantId: c.tenantId, userId: user.id, cellId });
  return user;
}
