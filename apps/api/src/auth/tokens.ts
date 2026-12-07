import { createHash, randomBytes } from "node:crypto";
import type { Sql, Tx } from "../db/client.js";

export type TokenPurpose = "magic" | "reset" | "invite" | "welcome";

export const TOKEN_TTL_MINUTES: Record<TokenPurpose, number> = {
  magic: 15,
  reset: 60,
  invite: 7 * 24 * 60,
  welcome: 24 * 60,
};

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Creates a one-time link token. It starts with the cell id, so a link opened
 * against another cell can be routed (421) instead of failing.
 */
export async function createAuthToken(
  tx: Tx,
  cellId: string,
  input: { tenantId: string; userId: string; purpose: TokenPurpose },
): Promise<string> {
  const token = `${cellId}.${randomBytes(32).toString("base64url")}`;
  if (input.purpose !== "magic") {
    // A new reset or invitation link replaces older ones.
    await tx`update auth_tokens set used_at = now() where user_id = ${input.userId} and purpose = ${input.purpose} and used_at is null`;
  }
  await tx`
    insert into auth_tokens (tenant_id, user_id, purpose, token_hash, expires_at)
    values (${input.tenantId}, ${input.userId}, ${input.purpose}, ${hash(token)}, now() + make_interval(mins => ${TOKEN_TTL_MINUTES[input.purpose]}))
  `;
  return token;
}

/**
 * A one-time link for an account rather than a membership (someone with no organisation yet, and
 * confirming a platform signup). Owner connection: accounts have no tenant.
 */
export async function createAccountToken(
  sql: Sql,
  cellId: string,
  input: { accountId: string; purpose: Exclude<TokenPurpose, "invite"> },
): Promise<string> {
  const token = `${cellId}.${randomBytes(32).toString("base64url")}`;
  if (input.purpose !== "magic") {
    await sql`update auth_tokens set used_at = now() where account_id = ${input.accountId} and purpose = ${input.purpose} and used_at is null`;
  }
  await sql`
    insert into auth_tokens (account_id, purpose, token_hash, expires_at)
    values (${input.accountId}, ${input.purpose}, ${hash(token)}, now() + make_interval(mins => ${TOKEN_TTL_MINUTES[input.purpose]}))
  `;
  return token;
}

export const tokenCell = (token: string) => token.split(".")[0] ?? "";

export interface TokenRow {
  id: string;
  /** A membership's link has the membership; an account's link (`createAccountToken`) the account. */
  tenantId: string | null;
  userId: string | null;
  accountId: string | null;
  purpose: TokenPurpose;
  expiresAt: Date;
  usedAt: Date | null;
}

/** Looks a token up without using it (e.g. to show an invitation). */
export async function peekAuthToken(sql: Sql, token: string, purpose: TokenPurpose): Promise<TokenRow | null> {
  const [row] = await sql<TokenRow[]>`
    select id, tenant_id, user_id, account_id, purpose, expires_at, used_at from auth_tokens
    where token_hash = ${hash(token)} and purpose = ${purpose} and used_at is null and expires_at > now()
  `;
  return row ?? null;
}

/** Uses a token exactly once: concurrent attempts with the same link get null. */
export async function consumeAuthToken(sql: Sql | Tx, token: string, purpose: TokenPurpose): Promise<TokenRow | null> {
  const [row] = await sql<TokenRow[]>`
    update auth_tokens set used_at = now()
    where token_hash = ${hash(token)} and purpose = ${purpose} and used_at is null and expires_at > now()
    returning id, tenant_id, user_id, account_id, purpose, expires_at, used_at
  `;
  return row ?? null;
}
