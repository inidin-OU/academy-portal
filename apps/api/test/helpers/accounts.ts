// Platform accounts for the tests: an operator, a plain platform account, a learner who joins an organisation
// from its pages, a second sign-in step, a GET as someone signed in and a free learner's companion home.
// Its own module because these sign in as accounts outside an organisation (ADR 0282).
import { randomBytes } from "node:crypto";
import { CONSENT_TEXTS, type AuthResponse } from "@academy/contracts";
import { hashPassword } from "../../src/auth/passwords.js";
import { clearLimit } from "../../src/auth/ratelimit.js";
import { companionRecord } from "../../src/companion/home.js";
import { personalAcademy } from "../../src/commons/academy.js";
import { bearer, type TestContext } from "./app.js";
import { signup } from "./organisations.js";

/** The password of `operatorSession`'s accounts, for steps that confirm it (ADR 0371: making an access token). */
export const OPERATOR_PASSWORD = "Operator pass phrase 7!";
/** A platform administrator from PLATFORM_OPERATORS: a platform account (ADR 0023), signed in. */
export async function operatorSession(ctx: TestContext, email: string, remoteAddress?: string): Promise<AuthResponse> {
  const password = OPERATOR_PASSWORD;
  await ctx.services.sql`
    insert into accounts (email, name, password_hash, email_verified_at) values (${email}, 'Otto Operator', ${await hashPassword(password)}, now())
    on conflict do nothing
  `;
  // The suite's files share one Redis and sign in from one address: a fixture's sign-in isn't what is tested, so it doesn't count.
  await clearLimit(ctx.services.redis, `login-ip:${remoteAddress ?? "127.0.0.1"}`);
  const response = await ctx.app.inject({
    method: "POST",
    url: "/v1/auth/login",
    ...(remoteAddress ? { remoteAddress } : {}),
    payload: { email, password },
  });
  if (response.statusCode !== 200)
    throw new Error(`platform fixture login failed: ${response.statusCode} ${response.body}`);
  return response.json() as AuthResponse;
}

type PlatformAccountOptions = { email?: string; name?: string; locale?: string | null; remoteAddress?: string };

/** A plain platform account (no platform role), signed in: how people come to an organisation's pages (ADR 0282). */
export async function platformAccountSession(
  ctx: TestContext,
  {
    email = `learner-${randomBytes(4).toString("hex")}@learners.test`,
    name = "Lea Lernt",
    locale = null,
    remoteAddress,
  }: PlatformAccountOptions = {},
): Promise<AuthResponse> {
  const password = "Learning pass phrase 7!";
  const address = email.toLowerCase();
  const passwordHash = await hashPassword(password);
  // An address another test file already used keeps its platform account, with this password.
  await ctx.services.sql`
    insert into accounts (email, name, locale, password_hash, email_verified_at) values (${address}, ${name}, ${locale}, ${passwordHash}, now())
    on conflict do nothing
  `;
  await ctx.services
    .sql`update accounts set password_hash = ${passwordHash} where email = ${address} and tenant_id is null`;
  await clearLimit(ctx.services.redis, `login-ip:${remoteAddress ?? "127.0.0.1"}`);
  const login = await ctx.app.inject({
    method: "POST",
    url: "/v1/auth/login",
    ...(remoteAddress ? { remoteAddress } : {}),
    payload: { email: address, password },
  });
  if (login.statusCode !== 200)
    throw new Error(`platform account fixture login failed: ${login.statusCode} ${login.body}`);
  return login.json() as AuthResponse;
}

/**
 * A learner from an organisation's pages, the signed-in way (ADR 0282): a platform account of their
 * own, signed in, that joins the organisation as a customer. Returns the session in the organisation.
 */
export async function catalogLearner(
  ctx: TestContext,
  slug: string,
  { contactConsent, ...account }: PlatformAccountOptions & { contactConsent?: boolean } = {},
): Promise<AuthResponse> {
  const session = await platformAccountSession(ctx, account);
  const joined = await ctx.app.inject({
    method: "POST",
    url: `/v1/public/orgs/${slug}/join`,
    headers: bearer(session.token),
    ...(account.remoteAddress ? { remoteAddress: account.remoteAddress } : {}),
    // Given at the booking, to the text's current version (ADR 0293).
    payload:
      contactConsent === undefined
        ? {}
        : {
            contactConsent,
            ...(contactConsent ? { contactConsentVersion: CONSENT_TEXTS.organisation_offers.version } : {}),
          },
  });
  if (joined.statusCode !== 201 && joined.statusCode !== 200)
    throw new Error(`learner fixture join failed: ${joined.statusCode} ${joined.body}`);
  return joined.json() as AuthResponse;
}

/** Gives an account a second step (an authenticator app), as the console's appointments require (ADR 0450). */
export async function withSecondStep(ctx: TestContext, accountId: string): Promise<void> {
  await ctx.services
    .sql`update accounts set totp_secret = ${Buffer.from("test-secret")}, totp_enabled_at = coalesce(totp_enabled_at, now()) where id = ${accountId}`;
}
const readers = new WeakMap<TestContext, Promise<AuthResponse>>();
/** A GET as someone signed in: the API's own reference is behind the sign-in too (ADR 0337). */
export async function signedInGet(ctx: TestContext, url: string) {
  if (!readers.has(ctx)) readers.set(ctx, signup(ctx.app));
  const who = await readers.get(ctx)!;
  return ctx.app.inject({ method: "GET", url, headers: bearer(who.token) });
}

/**
 * Where a free learner's companion keeps their memory (ADR 0352): their learner record in the personal
 * academy, made on first use. Wishes and courses on request of a free learner live there, also when
 * they ask from inside an organisation.
 */
export async function companionHomeOf(
  ctx: TestContext,
  session: AuthResponse,
): Promise<{ tenantId: string; userId: string }> {
  const id = session.user.id;
  const [u] = await ctx.services.sql<{ accountId: string }[]>`
    select coalesce((select account_id from users where id = ${id}), (select id from accounts where id = ${id} and tenant_id is null)) as account_id`;
  const record = await companionRecord(
    ctx.services.sql,
    () => personalAcademy(ctx.services.sql, ctx.config.cell),
    u!.accountId,
  );
  if (!record) throw new Error("no companion home for this session");
  return { tenantId: record.tenantId, userId: record.id };
}
