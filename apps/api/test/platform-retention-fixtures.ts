// The platform retention tests' fixtures (ADR 0324): the sweep's dependencies and a manual run on the test app,
// dates in the past, an idle platform account and what it was mailed. platform-retention*.test.ts are one topic
// in two files (each builds its own app).
import { randomBytes } from "node:crypto";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { runPlatformRetention, type PlatformRetentionDeps } from "../src/retention/platform.js";
import { type TestContext } from "./helpers.js";

/** A logger that says nothing. */
export const quiet = { info: () => {}, warn: () => {}, error: () => {} };
/** `n` months ago (30.44 days each). */
export const months = (n: number) => new Date(Date.now() - n * 30.44 * 86_400_000);
/** `n` days ago. */
export const days = (n: number) => new Date(Date.now() - n * 86_400_000);

/** The retention helpers on a test file's app: `ctx` gives the app once the file's beforeAll made it. */
export function retentionFixtures(ctx: () => TestContext) {
  const sql = () => ctx().services.sql;
  const mailer = () => ctx().services.mailer as MemoryMailer;
  const deps = (): PlatformRetentionDeps => ({
    sql: ctx().services.sql,
    redis: ctx().services.redis,
    collab: ctx().services.collab,
    identities: ctx().services.identities,
    store: ctx().services.store,
    keyring: ctx().services.keyring,
    erasureLogFile: ctx().config.erasureLogFile,
    mailer: ctx().services.mailer,
    config: ctx().config,
    log: quiet,
  });
  const run = () => runPlatformRetention(deps(), { manual: true });

  /** A platform account nobody signed in to since `last`. */
  async function idleAccount(last: Date, opts: { tenantId?: string; locale?: string } = {}) {
    const email = `idle-${randomBytes(4).toString("hex")}@learners.test`;
    const [a] = await sql()<{ id: string }[]>`
      insert into accounts (email, name, locale, created_at, last_sign_in_at, tenant_id, email_verified_at)
      values (${email}, 'Ida Idle', ${opts.locale ?? null}, ${last}, ${last}, ${opts.tenantId ?? null}, ${last}) returning id`;
    return { id: a!.id, email };
  }
  const exists = async (accountId: string) =>
    (await sql()`select 1 from accounts where id = ${accountId}`).length === 1;
  const notice = async (accountId: string) =>
    (
      await sql()<
        { eraseAfter: Date }[]
      >`select erase_after from account_inactivity_notices where account_id = ${accountId}`
    )[0];
  const mails = (to: string, re: RegExp) => mailer().sent.filter((m) => m.to === to && re.test(m.subject));
  return { sql, mailer, deps, run, idleAccount, exists, notice, mails };
}
