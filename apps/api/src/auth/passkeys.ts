import { randomBytes } from "node:crypto";
import type { Redis } from "ioredis";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { PasskeyOptions } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { HttpError } from "../errors.js";

const CHALLENGE_TTL = 300;

interface PendingChallenge {
  challenge: string;
  purpose: "register" | "sign-in" | "confirm";
  userId?: string;
}

/** What is known before a passkey sign-in: the second step's account, the address typed in, the browser. */
export interface SignInHint {
  accountId?: string | null | undefined;
  email?: string | null | undefined;
  /** The browser said it supports WebAuthn related origins (getClientCapabilities). */
  related?: boolean | undefined;
}

export interface PasskeyRow {
  id: string;
  accountId: string;
  credentialId: string;
  publicKey: Buffer;
  counter: string;
  transports: string[];
  name: string;
  backedUp: boolean;
  /** The relying party it was made for; null: made before that was stored (ADR 0501). */
  rpId: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
}

const failed = () => new HttpError(400, "passkey_failed", "the passkey could not be checked; try again");

/**
 * WebAuthn passkeys (sign-in without a password). The relying party is the web app's host, so
 * passkeys work for every cell behind the same web address. Challenges live in Redis for five
 * minutes and are used once. User verification (fingerprint, face, device PIN) is required, so a
 * passkey alone is a complete, phishing-resistant sign-in.
 *
 * `rpId` and `origins` can differ from the web address (PASSKEY_RP_ID, PASSKEY_ORIGINS): when the
 * web app moves to a subdomain, the relying party stays the parent domain, so passkeys made there
 * keep working.
 *
 * After a move to another domain (ADR 0501), `legacyRpId` (PASSKEY_LEGACY_RP_ID) is the relying party
 * of the passkeys made before. They keep working from `origins` in browsers that support WebAuthn
 * related origins: the old host serves `relatedOrigins()` as /.well-known/webauthn, from this
 * configuration alone. New passkeys are made for `rpId`, and each stores the relying party it is for.
 */
export class Passkeys {
  readonly rpId: string;
  readonly origins: string[];
  readonly legacyRpId: string | null;

  constructor(
    private readonly deps: { sql: Sql; redis: Redis },
    webUrl: string,
    private readonly rpName: string,
    opts: { rpId?: string | undefined; origins?: string[] | undefined; legacyRpId?: string | undefined } = {},
  ) {
    const url = new URL(webUrl);
    this.rpId = opts.rpId ?? url.hostname;
    this.origins = opts.origins?.length ? opts.origins.map((o) => new URL(o).origin) : [url.origin];
    this.legacyRpId = opts.legacyRpId && opts.legacyRpId !== this.rpId ? opts.legacyRpId : null;
    // A browser refuses a relying party that isn't the page's host or a parent of it.
    for (const origin of this.origins) {
      const host = new URL(origin).hostname;
      if (host !== this.rpId && !host.endsWith(`.${this.rpId}`))
        throw new Error(`passkeys: ${origin} is not on ${this.rpId} (PASSKEY_RP_ID, PASSKEY_ORIGINS)`);
    }
  }

  /** The relying party a stored passkey answers for. */
  rpIdOf(row: { rpId: string | null }): string {
    return row.rpId ?? this.legacyRpId ?? this.rpId;
  }

  /**
   * What the old relying party's host serves as /.well-known/webauthn (WebAuthn related origins): the
   * web app's own origins, from the configuration only, never from a request. Null without a move.
   */
  relatedOrigins(): { origins: string[] } | null {
    return this.legacyRpId ? { origins: this.origins } : null;
  }

  /** Whether all of an account's passkeys are for the old relying party (after a move; ADR 0501). */
  async onlyLegacy(accountId: string): Promise<boolean> {
    if (!this.legacyRpId) return false;
    const own = await this.deps.sql<
      { rpId: string | null }[]
    >`select rp_id from passkeys where account_id = ${accountId}`;
    return own.length > 0 && own.every((p) => this.rpIdOf(p) === this.legacyRpId);
  }

  /**
   * The relying party a ceremony asks for: the new one, unless the move left the person's passkeys on
   * the old one and they have no new one yet. `unknown`: the one to ask for when the person isn't known.
   */
  private async rpIdFor(accountId: string | null | undefined, unknown: "new" | "legacy"): Promise<string> {
    if (!this.legacyRpId) return this.rpId;
    if (!accountId) return unknown === "legacy" ? this.legacyRpId : this.rpId;
    return (await this.onlyLegacy(accountId)) ? this.legacyRpId : this.rpId;
  }

  private async remember(pending: PendingChallenge): Promise<string> {
    const id = randomBytes(24).toString("base64url");
    await this.deps.redis.set(`webauthn:${id}`, JSON.stringify(pending), "EX", CHALLENGE_TTL);
    return id;
  }

  private async take(id: string, purpose: PendingChallenge["purpose"]): Promise<PendingChallenge> {
    const raw = await this.deps.redis.getdel(`webauthn:${id}`);
    const pending = raw ? (JSON.parse(raw) as PendingChallenge) : null;
    if (!pending || pending.purpose !== purpose)
      throw new HttpError(400, "passkey_expired", "the passkey prompt took too long; try again");
    return pending;
  }

  /**
   * Options for adding a passkey to an account (the person, in every organisation). `device`: on
   * this device itself (Windows Hello, Touch ID, the phone's own lock), not on a phone or key
   * nearby (ADR 0225). Always for the current relying party.
   */
  async registrationOptions(
    user: { id: string; email: string; name: string },
    opts: { device?: boolean } = {},
  ): Promise<PasskeyOptions> {
    const existing = await this.deps.sql<{ credentialId: string; transports: string[]; rpId: string | null }[]>`
      select credential_id, transports, rp_id from passkeys where account_id = ${user.id}
    `;
    const options = await generateRegistrationOptions({
      rpName: this.rpName,
      rpID: this.rpId,
      userName: user.email,
      userDisplayName: user.name,
      userID: new TextEncoder().encode(user.id),
      attestationType: "none",
      // The same authenticator can't be added twice (for this relying party; one of the old may be renewed).
      excludeCredentials: existing
        .filter((c) => this.rpIdOf(c) === this.rpId)
        .map((c) => ({ id: c.credentialId, transports: c.transports })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      ...(opts.device ? { preferredAuthenticatorType: "localDevice" as const } : {}),
    });
    const challengeId = await this.remember({ challenge: options.challenge, purpose: "register", userId: user.id });
    return { challengeId, options: options as unknown as Record<string, unknown> };
  }

  /** Checks a new passkey; returns what to store. */
  async verifyRegistration(accountId: string, challengeId: string, response: Record<string, unknown>) {
    const pending = await this.take(challengeId, "register");
    if (pending.userId !== accountId) throw failed();
    try {
      const result = await verifyRegistrationResponse({
        response: response as unknown as RegistrationResponseJSON,
        expectedChallenge: pending.challenge,
        expectedOrigin: this.origins,
        expectedRPID: this.rpId,
        requireUserVerification: true,
      });
      if (!result.verified) throw failed();
      const { credential, credentialBackedUp } = result.registrationInfo;
      return {
        credentialId: credential.id,
        publicKey: Buffer.from(credential.publicKey),
        counter: credential.counter,
        transports: credential.transports ?? [],
        backedUp: credentialBackedUp,
        rpId: this.rpId,
      };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw failed();
    }
  }

  /**
   * Options for signing in: any passkey of this site (the browser offers the ones it has). After a move,
   * for the old relying party where the person's passkeys are still there, and only in a browser that
   * supports related origins (elsewhere the old one can't work from the new address). Nothing about the
   * person is known: the old one, where nearly everyone's passkeys are at first; an address typed in
   * counts only when it has a new passkey (the answer tells nothing more).
   */
  async signInOptions(hint: SignInHint = {}): Promise<PasskeyOptions> {
    let rpID = this.rpId;
    if (this.legacyRpId && hint.related) {
      let accountId = hint.accountId;
      if (!accountId && hint.email) {
        const [a] = await this.deps.sql<{ id: string }[]>`
          select p.account_id as id from passkeys p join accounts a on a.id = p.account_id
          where lower(a.email) = lower(${hint.email}) and p.rp_id = ${this.rpId} limit 1`;
        accountId = a?.id;
      }
      rpID = await this.rpIdFor(accountId, "legacy");
    }
    const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
    const challengeId = await this.remember({ challenge: options.challenge, purpose: "sign-in" });
    return { challengeId, options: options as unknown as Record<string, unknown> };
  }

  /**
   * Options for confirming a sensitive step of a signed-in person with one of their own passkeys
   * (ADR 0304: changing the email address). The challenge is bound to the account and offers only its
   * passkeys (of one relying party: the new one where they have one); a sign-in challenge doesn't count
   * here, nor this one for signing in.
   */
  async confirmOptions(accountId: string): Promise<PasskeyOptions> {
    const all = await this.deps.sql<
      { credentialId: string; transports: string[]; rpId: string | null }[]
    >`select credential_id, transports, rp_id from passkeys where account_id = ${accountId}`;
    if (!all.length) throw new HttpError(409, "no_passkey", "this account has no passkey");
    const rpID = await this.rpIdFor(accountId, "new");
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: "required",
      allowCredentials: all
        .filter((c) => this.rpIdOf(c) === rpID)
        .map((c) => ({ id: c.credentialId, transports: c.transports })),
    });
    const challengeId = await this.remember({ challenge: options.challenge, purpose: "confirm", userId: accountId });
    return { challengeId, options: options as unknown as Record<string, unknown> };
  }

  /** Checks such a confirmation: the passkey must be the account's own, with user verification. */
  async verifyConfirm(accountId: string, challengeId: string, response: Record<string, unknown>): Promise<void> {
    const pending = await this.take(challengeId, "confirm");
    if (pending.userId !== accountId) throw failed();
    const answer = response as unknown as AuthenticationResponseJSON;
    if (typeof answer.id !== "string") throw failed();
    const [row] = await this.deps.sql<
      PasskeyRow[]
    >`select * from passkeys where credential_id = ${answer.id} and account_id = ${accountId}`;
    if (!row) throw failed();
    await this.check(row, answer, pending.challenge);
  }

  /** Checks a sign-in with a passkey; returns the passkey (and so its account) or throws. */
  async verifySignIn(challengeId: string, response: Record<string, unknown>): Promise<PasskeyRow> {
    const pending = await this.take(challengeId, "sign-in");
    const answer = response as unknown as AuthenticationResponseJSON;
    if (typeof answer.id !== "string") throw failed();
    // Owner connection: no organisation is known until the passkey names its person.
    const [row] = await this.deps.sql<
      PasskeyRow[]
    >`select * from passkeys where credential_id = ${answer.id} and account_id is not null`;
    if (!row)
      throw new HttpError(
        400,
        "passkey_unknown",
        "this passkey isn't registered here; sign in another way and add it under My account",
      );
    await this.check(row, answer, pending.challenge);
    return row;
  }

  /** The signature, for the relying party the passkey was made for, from one of the web app's origins. */
  private async check(row: PasskeyRow, answer: AuthenticationResponseJSON, challenge: string): Promise<void> {
    let verified;
    try {
      verified = await verifyAuthenticationResponse({
        response: answer,
        expectedChallenge: challenge,
        expectedOrigin: this.origins,
        expectedRPID: this.rpIdOf(row),
        credential: {
          id: row.credentialId,
          publicKey: new Uint8Array(row.publicKey),
          counter: Number(row.counter),
          transports: row.transports,
        },
        requireUserVerification: true,
      });
    } catch {
      throw failed();
    }
    if (!verified.verified) throw failed();
    await this.deps.sql`
      update passkeys set counter = ${verified.authenticationInfo.newCounter}, backed_up = ${verified.authenticationInfo.credentialBackedUp}, last_used_at = now()
      where id = ${row.id}
    `;
  }
}
