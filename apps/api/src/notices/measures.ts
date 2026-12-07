import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";

/** The platform's measure in force on an account (ADR 0332), if any: `restricted` writes nothing, `suspended` gets no session. */
export async function accountMeasure(
  sql: Sql | Tx,
  accountId: string | null | undefined,
): Promise<"restricted" | "suspended" | null> {
  if (!accountId) return null;
  const [m] = await sql<{ kind: "restricted" | "suspended" }[]>`
    select kind from account_moderation where account_id = ${accountId} and lifted_at is null and (until is null or until > now())`;
  return m?.kind ?? null;
}

/** Writing (posts, messages): refused while the platform restricts or suspends the account. */
export async function assertMayWrite(sql: Sql | Tx, accountId: string | null | undefined): Promise<void> {
  if (await accountMeasure(sql, accountId))
    throw new HttpError(
      403,
      "account_restricted",
      "your account is restricted: you can't post or send messages for now",
    );
}
