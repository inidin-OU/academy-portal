import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AccountInfo, AuthResponse, MfaChallenge, RecoveryCodes, TotpSetup } from "@academy/contracts";
import { unmetPasswordRules } from "@academy/contracts";
import { bearer, createTestApp, uniqueSlug, type TestContext, signupWith as signupAndConfirm } from "./helpers.js";
import { base32Decode, base32Encode, hotp, totpStep, verifyTotp } from "../src/auth/totp.js";
import { hashPassword } from "../src/auth/passwords.js";
import type { MemoryMailer } from "../src/mail/mailer.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ webUrl: "https://web.example" });
});
afterAll(async () => {
  await ctx.close();
});

const inject = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object, token?: string) =>
  ctx.app.inject({ method, url, ...(payload ? { payload } : {}), ...(token ? { headers: bearer(token) } : {}) });

const PASSWORD = "Two-step 2fa test!";

async function owner() {
  const slug = uniqueSlug("mfa");
  const email = `owner@${slug}.test`;
  const res = await signupAndConfirm(ctx.app, {
    tenantName: `Org ${slug}`,
    tenantSlug: slug,
    ownerName: "Olga",
    ownerEmail: email,
    ownerPassword: PASSWORD,
  });
  expect(res.statusCode).toBe(201);
  return { ...(res.json() as AuthResponse), email };
}

/** The current code, or the one of the next time step (each code works only once). */
const codeAt = (secret: string, offset = 0) => hotp(base32Decode(secret), totpStep() + offset);

/** Just enough CBOR for an attestation object: integers, strings, bytes and maps. */
function cbor(v: unknown): Buffer {
  const head = (major: number, n: number) =>
    n < 24
      ? Buffer.from([(major << 5) | n])
      : n < 256
        ? Buffer.from([(major << 5) | 24, n])
        : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === "string") return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  const entries = v instanceof Map ? [...v.entries()] : Object.entries(v as object);
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}

/** What a browser sends for a new passkey ("none" attestation), made by a software authenticator. */
function newPasskeyResponse(
  options: { challenge: string; rp: { id: string } },
  attachment: "platform" | "cross-platform",
) {
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const coseKey = cbor(
    new Map<number, unknown>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x!, "base64url")],
      [-3, Buffer.from(jwk.y!, "base64url")],
    ]),
  );
  const credentialId = randomBytes(16);
  const authData = Buffer.concat([
    createHash("sha256").update(options.rp.id).digest(),
    Buffer.from([0x01 | 0x04 | 0x40]), // user present, user verified, credential data included
    Buffer.alloc(4),
    Buffer.alloc(16),
    Buffer.from([0, credentialId.length]),
    credentialId,
    coseKey,
  ]);
  const clientData = Buffer.from(
    JSON.stringify({
      type: "webauthn.create",
      challenge: options.challenge,
      origin: "https://web.example",
      crossOrigin: false,
    }),
  );
  const id = credentialId.toString("base64url");
  return {
    id,
    rawId: id,
    type: "public-key",
    authenticatorAttachment: attachment,
    clientExtensionResults: {},
    response: {
      clientDataJSON: clientData.toString("base64url"),
      attestationObject: cbor({ fmt: "none", attStmt: {}, authData }).toString("base64url"),
      transports: ["internal"],
    },
  };
}

describe("password rules", () => {
  it("needs eight characters with lower and upper case, a digit and a special character", () => {
    expect(unmetPasswordRules("Abcdef1!")).toEqual([]);
    expect(unmetPasswordRules("Äbcdéf1 ")).toEqual([]);
    expect(unmetPasswordRules("abc")).toEqual(["length", "upper", "digit", "special"]);
    expect(unmetPasswordRules("abcdefgh1!")).toEqual(["upper"]);
    expect(unmetPasswordRules("ABCDEFGH1!")).toEqual(["lower"]);
    expect(unmetPasswordRules("Abcdefgh!!")).toEqual(["digit"]);
    expect(unmetPasswordRules("Abcdefgh12")).toEqual(["special"]);
  });

  it("rejects new passwords that miss a rule and flags old ones at sign-in", async () => {
    const slug = uniqueSlug("rules");
    const weak = await inject("POST", "/v1/tenants", {
      tenantName: "Weak",
      tenantSlug: slug,
      ownerName: "W",
      ownerEmail: `w@${slug}.test`,
      ownerPassword: "only lower case words",
    });
    expect(weak.statusCode).toBe(400);

    const o = await owner();
    const ok = await inject("POST", "/v1/auth/login", { email: o.email, password: PASSWORD });
    expect(ok.json().passwordOutdated).toBeUndefined();
    // A password from before the rules (written straight to the database here).
    await ctx.services
      .sql`update accounts set password_hash = ${await hashPassword("old lower case phrase")} where id = (select account_id from users where id = ${o.user.id})`;
    const old = await inject("POST", "/v1/auth/login", { email: o.email, password: "old lower case phrase" });
    expect(old.statusCode).toBe(200);
    expect(old.json().passwordOutdated).toBe(true);
  });
});

describe("TOTP", () => {
  it("matches the RFC 6238 SHA-1 test vectors", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    // RFC 6238 appendix B (the last six digits of the eight-digit values).
    expect(hotp(base32Decode(secret), Math.floor(59 / 30))).toBe("287082");
    expect(hotp(base32Decode(secret), Math.floor(1111111109 / 30))).toBe("081804");
    expect(hotp(base32Decode(secret), Math.floor(2000000000 / 30))).toBe("279037");
    expect(verifyTotp(secret, "287 082", 59_000)).toBe(1);
    expect(verifyTotp(secret, "287082", 89_000)).toBe(1); // one step of clock drift
    expect(verifyTotp(secret, "287082", 200_000)).toBeNull();
    expect(verifyTotp(secret, "abc", 59_000)).toBeNull();
  });
});

describe("two-step sign-in", () => {
  it("is set up with an app code, then asked for at every sign-in except passkeys", async () => {
    const o = await owner();
    const setup = (await inject("POST", "/v1/me/two-factor/setup", {}, o.token)).json() as TotpSetup;
    expect(setup.uri).toMatch(/^otpauth:\/\/totp\/.+secret=/);
    expect((await inject("POST", "/v1/me/two-factor/enable", { code: "000000" }, o.token)).json().error).toBe(
      "wrong_code",
    );
    const enabled = await inject("POST", "/v1/me/two-factor/enable", { code: codeAt(setup.secret) }, o.token);
    expect(enabled.statusCode).toBe(200);
    const { recoveryCodes } = enabled.json() as RecoveryCodes;
    expect(recoveryCodes).toHaveLength(10);

    const account = (await inject("GET", "/v1/me/account", undefined, o.token)).json() as AccountInfo;
    expect(account.twoFactor).toEqual({ totp: true, recoveryCodesLeft: 10 });

    // Password sign-in now stops at the second step.
    const first = await inject("POST", "/v1/auth/login", { email: o.email, password: PASSWORD });
    expect(first.statusCode).toBe(200);
    const challenge = first.json() as MfaChallenge;
    expect(challenge).toMatchObject({ mfaRequired: true, methods: ["totp"] });
    expect(first.json().token).toBeUndefined();

    expect(
      (await inject("POST", "/v1/auth/mfa/verify", { ticket: challenge.ticket, code: "123456" })).json().error,
    ).toBe("wrong_code");
    const code = codeAt(setup.secret, 1);
    const done = await inject("POST", "/v1/auth/mfa/verify", { ticket: challenge.ticket, code });
    expect(done.statusCode).toBe(200);
    expect((await inject("GET", "/v1/me", undefined, done.json().token)).statusCode).toBe(200);
    // The ticket and the code both work once.
    expect((await inject("POST", "/v1/auth/mfa/verify", { ticket: challenge.ticket, code })).json().error).toBe(
      "mfa_expired",
    );
    const again = (
      await inject("POST", "/v1/auth/login", { email: o.email, password: PASSWORD })
    ).json() as MfaChallenge;
    expect((await inject("POST", "/v1/auth/mfa/verify", { ticket: again.ticket, code })).json().error).toBe(
      "wrong_code",
    );

    // A recovery code works once, typed any way.
    const recovery = recoveryCodes[0]!.toUpperCase().replace(/-/g, " ");
    expect((await inject("POST", "/v1/auth/mfa/verify", { ticket: again.ticket, code: recovery })).statusCode).toBe(
      200,
    );
    const third = (
      await inject("POST", "/v1/auth/login", { email: o.email, password: PASSWORD })
    ).json() as MfaChallenge;
    expect(
      (await inject("POST", "/v1/auth/mfa/verify", { ticket: third.ticket, code: recoveryCodes[0] })).json().error,
    ).toBe("wrong_code");

    // Email links ask for the second step too.
    await inject("POST", "/v1/auth/magic-link", { email: o.email });
    const mail = (ctx.services.mailer as MemoryMailer).last(o.email)!;
    const token = decodeURIComponent(/#token=([^\s"<]+)/.exec(mail.text)![1]!);
    expect((await inject("POST", "/v1/auth/magic-link/verify", { token })).json()).toMatchObject({ mfaRequired: true });

    // Switching it off needs a code.
    expect((await inject("POST", "/v1/me/two-factor/disable", { code: "999999" }, o.token)).json().error).toBe(
      "wrong_code",
    );
    expect((await inject("POST", "/v1/me/two-factor/disable", { code: recoveryCodes[1] }, o.token)).statusCode).toBe(
      204,
    );
    const plain = await inject("POST", "/v1/auth/login", { email: o.email, password: PASSWORD });
    expect(plain.json().token).toBeDefined();
  });

  it("asks for a code before adding a passkey, and gives passkey options", async () => {
    const o = await owner();
    const opts = await inject("POST", "/v1/me/passkeys/options", {}, o.token);
    expect(opts.statusCode).toBe(200);
    expect(opts.json().options).toMatchObject({
      rp: { id: "web.example" },
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });

    const setup = (await inject("POST", "/v1/me/two-factor/setup", {}, o.token)).json() as TotpSetup;
    await inject("POST", "/v1/me/two-factor/enable", { code: codeAt(setup.secret) }, o.token);
    expect((await inject("POST", "/v1/me/passkeys/options", {}, o.token)).json().error).toBe("wrong_code");
    expect(
      (await inject("POST", "/v1/me/passkeys/options", { code: codeAt(setup.secret, 1) }, o.token)).statusCode,
    ).toBe(200);

    const signIn = (await inject("POST", "/v1/auth/passkey/options", {})).json();
    expect(signIn.options).toMatchObject({ rpId: "web.example", userVerification: "required" });
    const unknown = await inject("POST", "/v1/auth/passkey/verify", {
      challengeId: signIn.challengeId,
      response: { id: "nope", rawId: "nope", type: "public-key", response: {} },
    });
    expect(unknown.json().error).toBe("passkey_unknown");
  });

  it("adds a passkey for this device after a complete sign-in without a new code, and tells the person by email (ADR 0225)", async () => {
    const o = await owner();
    // Without an authenticator app no grant is needed, and none is given.
    expect(
      (await inject("POST", "/v1/auth/login", { email: o.email, password: PASSWORD })).json().passkeyGrant,
    ).toBeUndefined();

    const setup = (await inject("POST", "/v1/me/two-factor/setup", {}, o.token)).json() as TotpSetup;
    await inject("POST", "/v1/me/two-factor/enable", { code: codeAt(setup.secret) }, o.token);
    const challenge = (
      await inject("POST", "/v1/auth/login", { email: o.email, password: PASSWORD })
    ).json() as MfaChallenge;
    const session = (
      await inject("POST", "/v1/auth/mfa/verify", { ticket: challenge.ticket, code: codeAt(setup.secret, 1) })
    ).json() as AuthResponse;
    expect(session.passkeyGrant).toEqual(expect.any(String));

    // A made-up grant, or one used by another account, is no code.
    expect(
      (await inject("POST", "/v1/me/passkeys/options", { grant: "x".repeat(32), device: true }, session.token)).json()
        .error,
    ).toBe("wrong_code");
    const other = await owner();
    expect(
      (await inject("POST", "/v1/me/passkeys/options", { grant: session.passkeyGrant }, other.token)).statusCode,
    ).toBe(200); // no app: no code asked
    const otherSetup = (await inject("POST", "/v1/me/two-factor/setup", {}, other.token)).json() as TotpSetup;
    await inject("POST", "/v1/me/two-factor/enable", { code: codeAt(otherSetup.secret) }, other.token);
    expect(
      (await inject("POST", "/v1/me/passkeys/options", { grant: session.passkeyGrant }, other.token)).json().error,
    ).toBe("wrong_code");

    // With the grant: options for a passkey on this device itself.
    const opts = await inject(
      "POST",
      "/v1/me/passkeys/options",
      { grant: session.passkeyGrant, device: true },
      session.token,
    );
    expect(opts.statusCode).toBe(200);
    const { challengeId, options } = opts.json() as {
      challengeId: string;
      options: {
        challenge: string;
        rp: { id: string };
        hints: string[];
        authenticatorSelection: Record<string, unknown>;
      };
    };
    expect(options.authenticatorSelection).toMatchObject({
      authenticatorAttachment: "platform",
      residentKey: "required",
    });
    expect(options.hints).toEqual(["client-device"]);

    const added = await inject(
      "POST",
      "/v1/me/passkeys",
      { challengeId, name: "Windows", response: newPasskeyResponse(options, "platform") },
      session.token,
    );
    expect(added.statusCode).toBe(201);
    const mail = (ctx.services.mailer as MemoryMailer).last(o.email)!;
    expect(mail.subject).toContain("passkey");
    expect(mail.text).toContain("“Windows”");
    expect(mail.text).toContain("https://web.example/account#security");

    // Without `device` the options leave the kind of authenticator open (a phone or key may hold it).
    const open = (
      await inject("POST", "/v1/me/passkeys/options", { grant: session.passkeyGrant }, session.token)
    ).json();
    expect(open.options.authenticatorSelection.authenticatorAttachment).toBeUndefined();
  });
});
