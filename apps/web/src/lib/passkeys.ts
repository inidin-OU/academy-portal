"use client";

import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import type { AuthResponse, PasskeyInfo } from "@academy/contracts";
import { api } from "./api";
import { tokenAccount } from "./auth";

/** Whether this browser can use passkeys at all (all current browsers can; old ones and some in-app views can't). */
export const passkeysSupported = () => typeof window !== "undefined" && browserSupportsWebAuthn();

/** Whether this device can hold a passkey itself (Windows Hello, Touch ID, the phone's lock). */
export const devicePasskeysSupported = async () =>
  passkeysSupported() && (await platformAuthenticatorIsAvailable().catch(() => false));

// Which accounts have a passkey on this device, and which said "later" or "not here" to one (ADR 0225).
// Browsers don't tell a site which passkeys a device holds, so this device remembers it itself.
const HERE_KEY = "academy.passkeys.here";
const OFFER_KEY = "academy.passkeys.offer";
const LATER_DAYS = 7;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

/** Whether this device holds a passkey of the account, as far as it knows. */
export const passkeyHere = (account: string) => read<string[]>(HERE_KEY, []).includes(account);

export function rememberPasskeyHere(account: string) {
  const here = read<string[]>(HERE_KEY, []);
  if (!here.includes(account)) write(HERE_KEY, [...here, account].slice(-20));
}

/** Whether the person turned the offer down on this device: for good, or "later" a few days ago. */
export function passkeyOfferDeclined(account: string): boolean {
  const answer = read<Record<string, string>>(OFFER_KEY, {})[account];
  return answer === "never" || (!!answer && Date.parse(answer) > Date.now());
}

export function declinePasskeyOffer(account: string, how: "later" | "never") {
  const answers = read<Record<string, string>>(OFFER_KEY, {});
  write(OFFER_KEY, {
    ...answers,
    [account]: how === "never" ? "never" : new Date(Date.now() + LATER_DAYS * 86400_000).toISOString(),
  });
}

/**
 * Whether this browser supports WebAuthn related origins: after a move to another domain, the passkeys
 * made for the old one work here only then (ADR 0501).
 */
async function relatedOrigins(): Promise<boolean> {
  const pk = (
    globalThis as { PublicKeyCredential?: { getClientCapabilities?: () => Promise<Record<string, boolean>> } }
  ).PublicKeyCredential;
  return !!(await pk?.getClientCapabilities?.().catch(() => null))?.relatedOrigins;
}

/**
 * Signs in with any passkey this browser or phone has for the site. `email`: the address typed in;
 * `ticket`: the second step's, whose account's passkeys are asked for.
 */
export async function signInWithPasskey(email?: string, ticket?: string): Promise<AuthResponse> {
  const { challengeId, options } = await api.passkeySignInOptions({
    ...(email ? { email } : {}),
    ...(ticket ? { ticket } : {}),
    related: await relatedOrigins(),
  });
  const response = await startAuthentication({
    optionsJSON: options as unknown as PublicKeyCredentialRequestOptionsJSON,
  });
  const session = await api.passkeySignIn(challengeId, response);
  // A passkey of this device, not one on a phone nearby: no need to offer one here.
  const account = session.sessionAccount ?? tokenAccount(session.token);
  if (account && response.authenticatorAttachment === "platform") rememberPasskeyHere(account);
  return session;
}

/** Confirms a sensitive step (changing the email address, ADR 0304) with one of the signed-in account's own passkeys. */
export async function confirmWithPasskey(
  token: string,
  purpose: "email" | "token" | "keys" = "email",
): Promise<{ challengeId: string; response: Record<string, unknown> }> {
  const { challengeId, options } = await (purpose === "token"
    ? api.tokenPasskeyOptions(token)
    : purpose === "keys"
      ? api.keysPasskeyOptions(token)
      : api.emailChangePasskeyOptions(token));
  const response = await startAuthentication({
    optionsJSON: options as unknown as PublicKeyCredentialRequestOptionsJSON,
  });
  return { challengeId, response: response as unknown as Record<string, unknown> };
}

/**
 * Creates a passkey on this device (or a phone or security key) and adds it to the account.
 * `device`: on this device itself. `grant`: from the sign-in a moment ago, in place of a code.
 */
export async function addPasskey(
  token: string,
  code?: string,
  opts: { device?: boolean; grant?: string } = {},
): Promise<PasskeyInfo> {
  const { challengeId, options } = await api.passkeyRegistrationOptions(token, { code, ...opts });
  const response = await startRegistration({
    optionsJSON: options as unknown as PublicKeyCredentialCreationOptionsJSON,
  });
  const added = await api.addPasskey(token, challengeId, response, deviceName());
  const account = tokenAccount(token);
  if (account && response.authenticatorAttachment === "platform") rememberPasskeyHere(account);
  return added;
}

/** The person closed the browser's passkey prompt or it timed out: nothing to report. */
export const passkeyCancelled = (err: unknown) =>
  err instanceof Error && (err.name === "NotAllowedError" || err.name === "AbortError");

/** The device already holds one of the account's passkeys (the browser matched one we listed). */
export const passkeyAlreadyHere = (err: unknown) => err instanceof Error && err.name === "InvalidStateError";

/** A first name for a new passkey, from the device it was made on (people can rename it). */
function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Mac OS X/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  if (/CrOS/.test(ua)) return "Chromebook";
  if (/Linux/.test(ua)) return "Linux";
  return "Passkey";
}
