import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, type KeyObject } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AccountInfo, AuthResponse } from "@academy/contracts";
import {
  addUser,
  bearer,
  catalogLearner,
  createTestApp,
  publishOrganisation,
  signup,
  type TestContext,
} from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

let ctx: TestContext;
let mailer: MemoryMailer;
beforeAll(async () => {
  // Passkeys are checked against the web app's origin.
  ctx = await createTestApp({ webUrl: "https://web.example" });
  mailer = ctx.services.mailer as MemoryMailer;
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, token?: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });
const PASSWORD = "Moving house 4 now!";
const hex = () => randomBytes(4).toString("hex");
const linkToken = (text: string) => decodeURIComponent(/email-change#token=([^\s"<]+)/.exec(text)![1]!);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A free learner with their own platform account and password. */
async function learner(email = `mover-${hex()}@example.com`) {
  await call("POST", "/v1/accounts", undefined, { name: "Mia Mover", email });
  const token = decodeURIComponent(/#token=([^\s"<]+)/.exec(mailer.last(email)!.text)![1]!);
  const session = (
    await call("POST", "/v1/accounts/confirm", undefined, { token, password: PASSWORD })
  ).json() as AuthResponse;
  const [a] = await ctx.services.sql<
    { id: string }[]
  >`select id from accounts where email = ${email} and tenant_id is null`;
  return { email, session, accountId: a!.id };
}

const login = async (email: string, password = PASSWORD) =>
  call("POST", "/v1/auth/login", undefined, { email, password });
const info = async (token: string) => ((await call("GET", "/v1/me/account", token)).json() as AccountInfo).emailChange;

describe("changing one's own email address", () => {
  it("needs the password, a confirmation from the new address, and then moves everything over", async () => {
    const { email, session, accountId } = await learner();
    const org = await signup(ctx.app);
    await publishOrganisation(ctx.app, org);
    const inOrg = (await call("POST", `/v1/public/orgs/${org.slug}/join`, session.token)).json() as AuthResponse;
    const next = `moved-${hex()}@Example.com`;
    const normalised = next.toLowerCase();

    expect(await info(inOrg.token)).toEqual({ allowed: true, reason: null, pending: null });
    // Signed in again: the password is required and must be right.
    expect((await call("POST", "/v1/me/email", inOrg.token, { email: next })).json().error).toBe("wrong_password");
    expect(
      (await call("POST", "/v1/me/email", inOrg.token, { email: next, password: "Wrong pass 1!" })).json().error,
    ).toBe("wrong_password");
    expect((await call("POST", "/v1/me/email", inOrg.token, { email, password: PASSWORD })).json().error).toBe(
      "same_email",
    );
    expect(
      (await call("POST", "/v1/me/email", inOrg.token, { email: "nobody@lti.invalid", password: PASSWORD })).json()
        .error,
    ).toBe("invalid_email");

    const asked = await call("POST", "/v1/me/email", inOrg.token, { email: next, password: PASSWORD });
    expect(asked.statusCode).toBe(202);
    // Nothing changes before the confirmation.
    expect((await ctx.services.sql`select email from accounts where id = ${accountId}`)[0]!.email).toBe(email);
    expect((await info(inOrg.token))?.pending?.email).toBe(normalised);
    const mail = mailer.last(normalised)!;
    expect(mail.subject).toContain("Confirm your new email address");
    const token = linkToken(mail.text);

    // Another device stays signed in until the change.
    const other = (await login(email)).json() as AuthResponse;
    expect(other.token).toBeTruthy();

    // The link alone does nothing: it needs the account's own session.
    expect((await call("POST", "/v1/me/email/confirm", undefined, { token })).statusCode).toBe(401);
    const stranger = await learner();
    expect((await call("POST", "/v1/me/email/confirm", stranger.session.token, { token })).json().error).toBe(
      "invalid_link",
    );
    expect((await call("POST", "/v1/me/email/confirm", inOrg.token, { token: `${token}x` })).json().error).toBe(
      "invalid_link",
    );

    await sleep(1100);
    const confirmed = await call("POST", "/v1/me/email/confirm", inOrg.token, { token });
    expect(confirmed.statusCode).toBe(200);
    const fresh = confirmed.json() as AuthResponse;
    expect(fresh.user.email).toBe(normalised);

    // The account, its learner record and the sign-in directory have the new address.
    const [a] = await ctx.services.sql<
      { email: string; emailVerifiedAt: Date | null }[]
    >`select email, email_verified_at from accounts where id = ${accountId}`;
    expect(a!.email).toBe(normalised);
    expect(a!.emailVerifiedAt).not.toBeNull();
    expect((await ctx.services.sql`select email from users where id = ${inOrg.user.id}`)[0]!.email).toBe(normalised);
    expect((await ctx.services.identities.find(normalised)).map((e) => e.userId)).toContain(inOrg.user.id);
    expect((await ctx.services.identities.find(email)).map((e) => e.userId)).not.toContain(inOrg.user.id);

    // Other sessions ended; this one goes on with its new token.
    expect((await call("GET", "/v1/me/account", other.token)).statusCode).toBe(401);
    expect((await call("GET", "/v1/me/account", inOrg.token)).statusCode).toBe(401);
    expect((await call("GET", "/v1/me/account", fresh.token)).statusCode).toBe(200);
    expect((await login(email)).statusCode).toBe(401);
    expect((await login(normalised)).statusCode).toBe(200);

    // The old address heard of it, with the new one shortened and whom to write to.
    const notice = mailer.last(email)!;
    expect(notice.subject).toContain("was changed");
    expect(notice.text).toContain(`m…@example.com`);
    expect(notice.text).not.toContain(normalised);
    expect(notice.text).toContain("write to us");
    // The organisation that received the address with the booking hears of the correction (Art. 19).
    const [notified] = await ctx.services.sql<
      { fields: string[] }[]
    >`select fields from person_rights_notices where user_id = ${inOrg.user.id} and change = 'rectified'`;
    expect(notified?.fields).toEqual(["email"]);

    // The link works once.
    expect((await call("POST", "/v1/me/email/confirm", fresh.token, { token })).json().error).toBe("invalid_link");
    const trail = await ctx.services.sql<{ action: string; details: Record<string, string> }[]>`
      select action, details from platform_audit_log where target = ${`account:${accountId}`} and action like 'account.email%' order by seq`;
    expect(trail.map((t) => t.action)).toEqual(["account.email_change_requested", "account.email_changed"]);
    expect(trail[1]!.details).toEqual({ from: email, to: normalised });
  }, 60_000);

  it("doesn't take an address another account has, without saying so", async () => {
    const { session, accountId, email } = await learner();
    const taken = await learner();
    const res = await call("POST", "/v1/me/email", session.token, { email: taken.email, password: PASSWORD });
    // The same answer as for a free address, and the change looks pending like any other.
    expect(res.statusCode).toBe(202);
    expect(Object.keys(res.json()).sort()).toEqual(["expiresAt", "sent"]);
    expect((await info(session.token))?.pending?.email).toBe(taken.email);
    // The address gets a notice, never a link.
    const mail = mailer.last(taken.email)!;
    expect(mail.subject).toContain("Someone wanted to use this email address");
    expect(mail.text).not.toContain("email-change#token=");
    expect((await ctx.services.sql`select email from accounts where id = ${accountId}`)[0]!.email).toBe(email);

    // An address taken between asking and confirming is refused at the confirmation.
    const later = `later-${hex()}@example.com`;
    expect((await call("POST", "/v1/me/email", session.token, { email: later, password: PASSWORD })).statusCode).toBe(
      202,
    );
    const token = linkToken(mailer.last(later)!.text);
    await ctx.services.sql`insert into accounts (email, name) values (${later}, 'Someone Else')`;
    expect((await call("POST", "/v1/me/email/confirm", session.token, { token })).json().error).toBe("email_taken");
    expect((await ctx.services.sql`select email from accounts where id = ${accountId}`)[0]!.email).toBe(email);
  }, 60_000);

  it("replaces an open change, and can be withdrawn", async () => {
    const { session } = await learner();
    const first = `first-${hex()}@example.com`,
      second = `second-${hex()}@example.com`;
    await call("POST", "/v1/me/email", session.token, { email: first, password: PASSWORD });
    const oldLink = linkToken(mailer.last(first)!.text);
    await call("POST", "/v1/me/email", session.token, { email: second, password: PASSWORD });
    expect((await info(session.token))?.pending?.email).toBe(second);
    expect((await call("POST", "/v1/me/email/confirm", session.token, { token: oldLink })).json().error).toBe(
      "invalid_link",
    );
    const newLink = linkToken(mailer.last(second)!.text);
    expect((await call("DELETE", "/v1/me/email", session.token)).statusCode).toBe(204);
    expect((await info(session.token))?.pending).toBeNull();
    expect((await call("POST", "/v1/me/email/confirm", session.token, { token: newLink })).json().error).toBe(
      "invalid_link",
    );
  }, 30_000);

  it("is open to local members, refused for addresses their organisation keeps, company sign-in addresses and access tokens", async () => {
    const owner = await signup(ctx.app);
    const sam = await addUser(ctx.app, owner, "student");
    // A local member changes their own address: their administrators no longer can once they signed in.
    expect(await info(sam.token)).toEqual({ allowed: true, reason: null, pending: null });
    expect(
      (
        await call("POST", "/v1/me/email", sam.token, { email: `sam-${hex()}@example.com`, password: "whatever" })
      ).json().error,
    ).not.toBe("organisation_managed");
    // One whose address the organisation's directory keeps (SCIM) is refused, as before.
    await ctx.services.sql`update users set scim_id = ${`scim-${hex()}`} where id = ${sam.user.id}`;
    expect(await info(sam.token)).toEqual({ allowed: false, reason: "organisation_managed", pending: null });
    expect(
      (
        await call("POST", "/v1/me/email", sam.token, { email: `sam-${hex()}@example.com`, password: "whatever" })
      ).json().error,
    ).toBe("organisation_managed");

    // A free learner at an organisation that signs this address's domain in through its company sign-in only.
    const domain = `${hex()}.example.com`;
    await publishOrganisation(ctx.app, owner);
    const member = await catalogLearner(ctx, owner.slug, { email: `lea@${domain}` });
    expect((await info(member.token))?.allowed).toBe(true);
    const c = (
      await call("POST", "/v1/admin/sso/connections", owner.token, {
        provider: "microsoft",
        name: "Entra",
        directoryId: randomUUID(),
        clientId: "c",
        clientSecret: "secret-1234",
      })
    ).json().connection;
    await ctx.services.sql`update sso_connections set active = true, enforce = true where id = ${c.id}`;
    await ctx.services
      .sql`insert into sso_domains (tenant_id, connection_id, domain, token, verified_at) values (${owner.user.tenantId}, ${c.id}, ${domain}, 'proof', now())`;
    expect(await info(member.token)).toEqual({ allowed: false, reason: "company_sign_in", pending: null });
    expect(
      (
        await call("POST", "/v1/me/email", member.token, {
          email: `lea-${hex()}@example.com`,
          password: "Learning pass phrase 7!",
        })
      ).json().error,
    ).toBe("company_sign_in_address");

    // An access token can't move the person's sign-in.
    const { session } = await learner();
    const { iat: _iat, exp: _exp, ...claims } = ctx.app.jwt.decode(session.token) as Record<string, unknown>;
    const viaToken = ctx.app.jwt.sign({ ...claims, via: "access_token" } as never, { expiresIn: "5m" });
    expect(
      (await call("POST", "/v1/me/email", viaToken, { email: `token-${hex()}@example.com`, password: PASSWORD }))
        .statusCode,
    ).toBe(403);
  }, 60_000);

  it("without a password, needs a recent sign-in", async () => {
    const email = `nopass-${hex()}@example.com`;
    await ctx.services
      .sql`insert into accounts (email, name, email_verified_at) values (${email}, 'Nia Nopass', now())`;
    await call("POST", "/v1/auth/magic-link", undefined, { email });
    const magic = decodeURIComponent(/#token=([^\s"<]+)/.exec(mailer.last(email)!.text)![1]!);
    const session = (
      await call("POST", "/v1/auth/magic-link/verify", undefined, { token: magic })
    ).json() as AuthResponse;
    expect((await call("POST", "/v1/me/email", session.token, { email: `n-${hex()}@example.com` })).statusCode).toBe(
      202,
    );
    // Eleven minutes later the same session is not enough.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 11 * 60_000);
      expect(
        (await call("POST", "/v1/me/email", session.token, { email: `n-${hex()}@example.com` })).json().error,
      ).toBe("sign_in_again");
    } finally {
      vi.useRealTimers();
    }
  }, 30_000);

  it("accepts one of the account's passkeys instead of the password", async () => {
    const { session, accountId } = await learner();
    const key = await registerPasskey(accountId);
    const options = (await call("POST", "/v1/me/email/passkey-options", session.token)).json() as {
      challengeId: string;
      options: { challenge: string; rpId: string; allowCredentials: { id: string }[] };
    };
    expect(options.options.allowCredentials.map((c) => c.id)).toEqual([key.id]);
    const next = `pk-${hex()}@example.com`;
    // Another account's passkey doesn't count.
    const other = await learner();
    const foreign = await registerPasskey(other.accountId);
    const wrong = await call("POST", "/v1/me/email", session.token, {
      email: next,
      passkey: { challengeId: options.challengeId, response: assertion(foreign, options.options) },
    });
    expect(wrong.json().error).toBe("passkey_failed");
    const again = (await call("POST", "/v1/me/email/passkey-options", session.token)).json() as typeof options;
    const res = await call("POST", "/v1/me/email", session.token, {
      email: next,
      passkey: { challengeId: again.challengeId, response: assertion(key, again.options) },
    });
    expect(res.statusCode).toBe(202);
    expect(mailer.last(next)!.subject).toContain("Confirm your new email address");
  }, 30_000);
});

// ── A software authenticator for passkey assertions ──

function cbor(v: unknown): Buffer {
  const head = (major: number, n: number) =>
    n < 24
      ? Buffer.from([(major << 5) | n])
      : n < 256
        ? Buffer.from([(major << 5) | 24, n])
        : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  const entries = [...(v as Map<number, unknown>).entries()];
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}

async function registerPasskey(accountId: string): Promise<{ id: string; privateKey: KeyObject }> {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const cose = cbor(
    new Map<number, unknown>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x!, "base64url")],
      [-3, Buffer.from(jwk.y!, "base64url")],
    ]),
  );
  const id = randomBytes(16).toString("base64url");
  await ctx.services.sql`
    insert into passkeys (account_id, credential_id, public_key, counter, transports, name, backed_up)
    values (${accountId}, ${id}, ${cose}, 0, ${["internal"]}, 'Test key', false)
  `;
  return { id, privateKey };
}

function assertion(key: { id: string; privateKey: KeyObject }, options: { challenge: string; rpId: string }) {
  const authData = Buffer.concat([
    createHash("sha256").update(options.rpId).digest(),
    Buffer.from([0x01 | 0x04]),
    Buffer.from([0, 0, 0, 1]),
  ]);
  const clientData = Buffer.from(
    JSON.stringify({
      type: "webauthn.get",
      challenge: options.challenge,
      origin: "https://web.example",
      crossOrigin: false,
    }),
  );
  const signature = sign(
    "sha256",
    Buffer.concat([authData, createHash("sha256").update(clientData).digest()]),
    key.privateKey,
  );
  return {
    id: key.id,
    rawId: key.id,
    type: "public-key",
    authenticatorAttachment: "platform",
    clientExtensionResults: {},
    response: {
      clientDataJSON: clientData.toString("base64url"),
      authenticatorData: authData.toString("base64url"),
      signature: signature.toString("base64url"),
    },
  };
}
