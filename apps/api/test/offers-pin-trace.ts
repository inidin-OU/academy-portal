/**
 * Shared by the pinning tests of commerce/offers.ts and offers-mollie.ts (offers-pin-*.test.ts): a transaction
 * that records every SQL statement it runs, in order, so a test pins which reads and writes a reconciliation makes
 * and in which order; the dependencies the offer code is given; and the error a call ends with.
 */
import { expect } from "vitest";
import { withTenant, type Tx } from "../src/db/client.js";
import type { OfferDeps, PurchaseRow } from "../src/modules/commerce/offers.js";
import type { TestContext } from "./helpers.js";

/** One statement as the tests compare it: its text with each parameter as `$`, spaces folded, cut to 70 characters. */
export const headOf = (strings: TemplateStringsArray) => strings.join("$").replace(/\s+/g, " ").trim().slice(0, 70);

/**
 * The transaction behind a recorder: each tagged statement (a fragment as well) is written to `log` as its head
 * before it runs; everything else passes through unchanged.
 */
export function traced(tx: Tx, log: string[]): Tx {
  return new Proxy(tx, {
    apply(target, self, args: unknown[]) {
      const first = args[0];
      if (Array.isArray(first) && "raw" in first) log.push(headOf(first as unknown as TemplateStringsArray));
      return Reflect.apply(target as unknown as (...a: unknown[]) => unknown, self, args);
    },
  });
}

/** The offer code's dependencies as the routes give them, without a mailer (no confirmation mails in the pins). */
export const depsOf = (ctx: TestContext): OfferDeps => ({
  sql: ctx.services.sql,
  keyring: ctx.services.keyring,
  kms: ctx.services.kms,
  config: ctx.config,
});

/** An error as the offer code throws them: HttpError (statusCode, code), StripeError or MollieError (status). */
export type Thrown = Error & { status?: number; statusCode?: number; code?: string };

/** What `onPurchase` saw: the result or the error, the statements in order, and the row object after the call. */
export interface Attempt<T> {
  out: T | undefined;
  err: Thrown | undefined;
  sql: string[];
  p: PurchaseRow;
}

/**
 * Runs `fn` on a purchase as the routes do: in its organisation's transaction, on the row locked for update; the
 * transaction given to `fn` records its statements. An error rolls the transaction back and is returned, not
 * thrown, with the trace and the row object as `fn` left them (the code under test changes it in place).
 */
export async function onPurchase<T>(
  ctx: TestContext,
  tenantId: string,
  id: string,
  fn: (tx: Tx, p: PurchaseRow) => Promise<T>,
): Promise<Attempt<T>> {
  const sql: string[] = [];
  let row: PurchaseRow | undefined;
  try {
    const out = await withTenant(ctx.services.sql, { tenantId }, async (tx) => {
      const [p] = await tx<PurchaseRow[]>`select * from course_offer_purchases where id = ${id} for update`;
      expect(p, `purchase ${id}`).toBeDefined();
      row = p!;
      return fn(traced(tx, sql), p!);
    });
    return { out, err: undefined, sql, p: row! };
  } catch (err) {
    return { out: undefined, err: err as Thrown, sql, p: row! };
  }
}

/** The error a call ends with; a call that succeeds fails the test. */
export async function failure(p: Promise<unknown>): Promise<Thrown> {
  try {
    await p;
  } catch (err) {
    return err as Thrown;
  }
  throw new Error("the call succeeded, a failure was expected");
}

/**
 * The statements of a trace that touch the offer tables, the order the pins compare. Matched on "course_offer" alone:
 * a head is cut at 70 characters, which can leave a table name unfinished.
 */
export const offerStatements = (sql: string[]) => sql.filter((s) => /course_offer/.test(s));
