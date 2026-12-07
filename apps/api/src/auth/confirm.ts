import type { Redis } from "ioredis";
import type { Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { accountIdOf, loadAccount, type AccountRow } from "./accounts.js";
import type { TwoStep } from "./mfa.js";
import type { Passkeys } from "./passkeys.js";
import { verifyPassword } from "./passwords.js";
import type { Claims } from "./plugin.js";
import { clearLimit, limit } from "./ratelimit.js";

/** How recent a sign-in must be for an account with neither password nor passkey. */
export const RECENT_SIGN_IN_SECONDS = 600;

/** What a person sends to confirm it's them: a passkey, or the password with the second step where they have one. */
export interface Confirmation {
  password?: string | undefined;
  code?: string | undefined;
  passkey?: { challengeId: string; response: Record<string, unknown> } | undefined;
}

/**
 * Confirms it's the person, not just their open session: a passkey, or the password and the second
 * step; an account with neither signed in within the last ten minutes. For what an open session
 * alone must not do, such as changing the email address or creating an access token: a script on
 * the page could otherwise do it with the session (ADR 0371). Throws when not confirmed.
 */
export async function confirmPerson(
  deps: { redis: Redis; twoStep: TwoStep; passkeys: Passkeys },
  account: AccountRow,
  body: Confirmation,
  iat: number | undefined,
  what: string,
): Promise<void> {
  const key = `confirm-person:${account.id}`;
  await limit(deps.redis, key, 10, 15 * 60);
  if (body.passkey) {
    // A passkey is a complete confirmation: something the person has and is (or knows).
    await deps.passkeys.verifyConfirm(account.id, body.passkey.challengeId, body.passkey.response);
    await clearLimit(deps.redis, key);
    return;
  }
  if (account.passwordHash) {
    if (!body.password || !(await verifyPassword(body.password, account.passwordHash)))
      throw new HttpError(400, "wrong_password", "your password is not right");
  } else if (Date.now() / 1000 - (iat ?? 0) > RECENT_SIGN_IN_SECONDS) {
    throw new HttpError(409, "sign_in_again", `sign in again (in the last ten minutes) to ${what}`);
  }
  await deps.twoStep.confirm(account, body.code);
  await clearLimit(deps.redis, key);
}

/** The account behind a session, for `confirmPerson`; null for people an LMS created (they have none). */
export async function sessionAccount(sql: Sql, user: Claims): Promise<AccountRow | null> {
  const id = await accountIdOf(sql, user);
  return id ? loadAccount(sql, id) : null;
}
