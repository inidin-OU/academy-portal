import type { Redis } from "ioredis";
import type { Sql, Tx } from "../db/client.js";
import { HttpError } from "../errors.js";
import { limit } from "./ratelimit.js";

/**
 * The closed beta (ADR 0401): with `betaMode` on, a signup goes through only with a beta code the
 * platform team handed out. A code opens one registration and is spent by it; after that the person
 * signs in like anyone else and never sees a code again. The admin console makes the codes.
 */

/** The alphabet of the codes: no 0/O, 1/I/L or U (migration 0431). */
const ALPHABET = /^[2-9A-HJKMNP-TV-Z]{12}$/;

/**
 * The stored form of what a person typed: "beta-k7m2-…", "BETA K7M2 …" and "K7M2…" all become the
 * twelve characters; anything else is null.
 */
export function normaliseBetaCode(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.length === 16 && s.startsWith("BETA")) s = s.slice(4);
  return ALPHABET.test(s) ? s : null;
}

const required = () =>
  new HttpError(400, "beta_code_required", "registration is open to the closed beta only: enter your beta code");
const invalid = () => new HttpError(400, "beta_code_invalid", "this beta code is unknown, already used or expired");

/**
 * Takes one try at a code (a few per address and hour, on top of the signup's own limits) and gives
 * back its stored form, or throws when it is missing, malformed, unknown or used.
 */
export async function checkBetaCode(
  sql: Sql,
  redis: Redis,
  ip: string,
  input: string | null | undefined,
): Promise<string> {
  if (!input?.trim()) throw required();
  await limit(redis, `beta-code-ip:${ip}`, 20, 60 * 60);
  const code = normaliseBetaCode(input);
  if (!code) throw invalid();
  // A code runs out at `valid_until`.
  const [row] = await sql`select 1 from beta_codes where code = ${code} and used_at is null and valid_until > now()`;
  if (!row) throw invalid();
  return code;
}

/**
 * Spends the code for a signup, once: false when another signup took it a moment earlier. Run it in
 * the same transaction as the account it opens, so a failed signup leaves the code open.
 */
export async function spendBetaCode(
  tx: Sql | Tx,
  code: string,
  use: { usedFor: "student" | "organisation"; accountId?: string | null; tenantId?: string | null },
): Promise<boolean> {
  const rows = await tx`
    update beta_codes set used_at = now(), used_for = ${use.usedFor}, account_id = ${use.accountId ?? null}, tenant_id = ${use.tenantId ?? null}
    where code = ${code} and used_at is null and valid_until > now()
    returning id
  `;
  return rows.length === 1;
}

/**
 * The organisation a code opened gets the code's plan from the platform, marked as a beta plan
 * (ADR 0408), with the code's end date if it has one.
 */
export async function giveBetaPlan(
  sql: Sql,
  code: string,
  opened: { tenantId: string; accountId: string | null },
): Promise<void> {
  await sql.begin(async (tx) => {
    const [row] = await tx<{ plan: string; planUntil: string | null }[]>`
      update beta_codes set tenant_id = ${opened.tenantId}, account_id = ${opened.accountId} where code = ${code} and used_for = 'organisation'
      returning plan, plan_until::text as plan_until`;
    if (!row) throw new Error("the beta code of this sign-up is gone");
    await tx`
      insert into organisation_plans (tenant_id, plan, until, note, beta)
      values (${opened.tenantId}, ${row.plan}, ${row.planUntil}, 'Closed beta', true)
      on conflict (tenant_id) do nothing`;
  });
}

/**
 * Gives a spent code back, when the signup it was spent for failed after all. `unlessOpened`: not when
 * the code already opened an organisation (a sign-up whose request was left behind after it succeeded).
 */
export async function releaseBetaCode(sql: Sql, code: string, opts: { unlessOpened?: boolean } = {}): Promise<void> {
  await sql`update beta_codes set used_at = null, used_for = null, account_id = null, tenant_id = null
    where code = ${code} ${opts.unlessOpened ? sql`and tenant_id is null` : sql``}`;
}

export const betaCodeInvalid = invalid;
export const betaCodeRequired = required;
