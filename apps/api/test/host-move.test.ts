import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import type { Redis } from "ioredis";
import { apiAddress, beforeMove, hostMoveOf, ownApiUrls, type HostMove } from "../src/config-host-move.js";
import { loadConfig } from "../src/config.js";
import { verifyProof } from "../src/auth/dpop.js";
import { Passkeys } from "../src/auth/passkeys.js";
import { ssoAddresses } from "../src/modules/sso/addresses.js";

/**
 * A move to new host names (ADR 0501), without a database: the settings, which addresses count as the
 * API's own, the company sign-in's old and new addresses, and passkeys' relying parties.
 */
const NEW_API = "https://api.academy.example.com";
const OLD_API = "https://api.old.example.org";
const day = 86400_000;
const move = (movedAt: Date): HostMove => {
  const ends = new Date(movedAt);
  // fixed clock: three months ahead: far from any boundary
  ends.setUTCMonth(ends.getUTCMonth() + 3);
  return { legacyApiUrl: OLD_API, movedAt, transitionEnds: ends };
};

describe("the move's settings", () => {
  it("are off without them, and need both", () => {
    expect(hostMoveOf({ PUBLIC_API_URL: NEW_API })).toBeNull();
    expect(() => hostMoveOf({ PUBLIC_API_URL: NEW_API, LEGACY_API_URL: OLD_API })).toThrow(/go together/);
    expect(() => hostMoveOf({ PUBLIC_API_URL: NEW_API, HOSTS_MOVED_AT: "2026-12-15" })).toThrow(/go together/);
    expect(() =>
      hostMoveOf({ PUBLIC_API_URL: NEW_API, LEGACY_API_URL: `${NEW_API}/`, HOSTS_MOVED_AT: "2026-12-15" }),
    ).toThrow(/must differ/);
  });

  it("end the transition three months after the day of the move", () => {
    const m = hostMoveOf({ PUBLIC_API_URL: NEW_API, LEGACY_API_URL: `${OLD_API}/`, HOSTS_MOVED_AT: "2026-12-15" })!;
    // The move is the platform's own: its day starts at midnight in the platform zone, Paris (ADR 0535, stage 1).
    expect(m).toEqual({
      legacyApiUrl: OLD_API,
      movedAt: new Date("2026-12-14T23:00:00Z"),
      transitionEnds: new Date("2027-03-14T23:00:00Z"),
    });
    const config = loadConfig({
      NODE_ENV: "test",
      PUBLIC_API_URL: NEW_API,
      LEGACY_API_URL: OLD_API,
      HOSTS_MOVED_AT: "2026-12-15",
      PASSKEY_LEGACY_RP_ID: "portal.old.example.org",
    });
    expect(config.hostMove).toEqual(m);
    expect(config.passkeys.legacyRpId).toBe("portal.old.example.org");
    expect(() => loadConfig({ NODE_ENV: "test", HOSTS_MOVED_AT: "15.12.2026", LEGACY_API_URL: OLD_API })).toThrow();
    expect(loadConfig({ NODE_ENV: "test" }).hostMove).toBeNull();
  });

  it("count the old API address as the API's own only after a move, and give an earlier registration the old one", () => {
    const before = { cell: { apiUrl: `${NEW_API}/` }, hostMove: null };
    expect(ownApiUrls(before, "/v1/oauth/token")).toEqual([`${NEW_API}/v1/oauth/token`]);
    const after = { cell: { apiUrl: NEW_API }, hostMove: move(new Date(Date.now() - day)) };
    expect(ownApiUrls(after, "/v1/oauth/token")).toEqual([`${NEW_API}/v1/oauth/token`, `${OLD_API}/v1/oauth/token`]);

    const launch = apiAddress(after, "/v1/lti/launch");
    expect(launch()).toBe(`${NEW_API}/v1/lti/launch`);
    expect(launch(new Date(Date.now() - 10 * day))).toBe(`${OLD_API}/v1/lti/launch`);
    expect(launch(new Date())).toBe(`${NEW_API}/v1/lti/launch`);
    // After the transition the new address, for everyone.
    const ended = move(new Date(Date.now() - 200 * day));
    expect(beforeMove(ended, new Date(Date.now() - 300 * day))).toBe(false);
    expect(apiAddress({ cell: { apiUrl: NEW_API }, hostMove: ended }, "/x")(new Date(0))).toBe(`${NEW_API}/x`);
  });
});

describe("a company sign-in's addresses across a move", () => {
  const config = { cell: { apiUrl: NEW_API }, hostMove: move(new Date(Date.now() - day)) };
  const addresses = ssoAddresses(config);
  const id = randomUUID();
  const made = new Date(Date.now() - 30 * day);
  const oidc = { id, provider: "microsoft" as const, clientId: "app", createdAt: made, addressConfirmedAt: null };
  const saml = {
    ...oidc,
    provider: "saml" as const,
    clientId: `${OLD_API}/v1/auth/saml/${id}/metadata`,
  };

  it("keeps the old redirect URI for a connection made before, until it is confirmed", () => {
    expect(addresses.redirectUri).toBe(`${NEW_API}/v1/auth/sso/callback`);
    expect(addresses.oidc(oidc)).toBe(`${OLD_API}/v1/auth/sso/callback`);
    expect(addresses.oidc(oidc, true)).toBe(`${NEW_API}/v1/auth/sso/callback`);
    expect(addresses.moving(oidc)).toEqual({
      until: config.hostMove.transitionEnds.toISOString(),
      redirectUri: { current: `${OLD_API}/v1/auth/sso/callback`, next: `${NEW_API}/v1/auth/sso/callback` },
    });
    const confirmed = { ...oidc, addressConfirmedAt: new Date() };
    expect(addresses.oidc(confirmed)).toBe(`${NEW_API}/v1/auth/sso/callback`);
    expect(addresses.moving(confirmed)).toBeNull();
    // Made after the move: the new address from the start.
    expect(addresses.oidc({ ...oidc, createdAt: new Date() })).toBe(`${NEW_API}/v1/auth/sso/callback`);
  });

  it("keeps a SAML connection's stored entity ID and reply URL, and starts it on the old host", () => {
    expect(addresses.saml(saml)).toEqual({
      entityId: `${OLD_API}/v1/auth/saml/${id}/metadata`,
      acsUrl: `${OLD_API}/v1/auth/saml/${id}/acs`,
    });
    expect(addresses.base(saml)).toBe(OLD_API);
    expect(addresses.base(saml, true)).toBe(NEW_API);
    expect(addresses.moving(saml)).toEqual({
      until: config.hostMove.transitionEnds.toISOString(),
      entityId: { current: `${OLD_API}/v1/auth/saml/${id}/metadata`, next: `${NEW_API}/v1/auth/saml/${id}/metadata` },
      acsUrl: { current: `${OLD_API}/v1/auth/saml/${id}/acs`, next: `${NEW_API}/v1/auth/saml/${id}/acs` },
    });
  });

  it("uses the new addresses for everyone after the transition, and changes nothing without a move", () => {
    const ended = ssoAddresses({ cell: { apiUrl: NEW_API }, hostMove: move(new Date(Date.now() - 100 * day)) });
    expect(ended.oidc({ ...oidc, createdAt: new Date(Date.now() - 200 * day) })).toBe(
      `${NEW_API}/v1/auth/sso/callback`,
    );
    const none = ssoAddresses({ cell: { apiUrl: NEW_API }, hostMove: null });
    expect(none.oidc(oidc)).toBe(`${NEW_API}/v1/auth/sso/callback`);
    expect(none.moving(saml)).toBeNull();
    expect(none.saml(saml)).toEqual({
      entityId: `${NEW_API}/v1/auth/saml/${id}/metadata`,
      acsUrl: `${NEW_API}/v1/auth/saml/${id}/acs`,
    });
  });
});

describe("the learning app's proofs across a move", () => {
  // A stand-in for Redis' SET NX: each jti once.
  const seen = new Set<string>();
  const set = async (key: string) => {
    if (seen.has(key)) return null;
    seen.add(key);
    return "OK";
  };
  const redis = { set } as unknown as Redis;
  async function proof(htu: string) {
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const { kty, crv, x, y } = await exportJWK(publicKey);
    return new SignJWT({ htm: "POST", htu, jti: randomUUID(), iat: Math.floor(Date.now() / 1000) })
      .setProtectedHeader({ typ: "dpop+jwt", alg: "ES256", jwk: { kty, crv, x, y } })
      .sign(privateKey);
  }

  it("takes a proof for the old address only where the old address counts", async () => {
    const after = { cell: { apiUrl: NEW_API }, hostMove: move(new Date()) };
    const url = ownApiUrls(after, "/v1/oauth/token");
    // The app after following a redirect, or after taking the new address over: the new one.
    await expect(
      verifyProof(redis, { proof: await proof(`${NEW_API}/v1/oauth/token`), method: "POST", url }),
    ).resolves.toBeTruthy();
    // The app still on the old address, which serves the API.
    await expect(
      verifyProof(redis, { proof: await proof(`${OLD_API}/v1/oauth/token`), method: "POST", url }),
    ).resolves.toBeTruthy();
    await expect(
      verifyProof(redis, {
        proof: await proof(`${OLD_API}/v1/oauth/token`),
        method: "POST",
        url: `${NEW_API}/v1/oauth/token`,
      }),
    ).rejects.toThrow(/another address/);
    await expect(
      verifyProof(redis, { proof: await proof("https://evil.example/v1/oauth/token"), method: "POST", url }),
    ).rejects.toThrow(/another address/);
  });
});

describe("passkeys across a move", () => {
  const deps = {} as ConstructorParameters<typeof Passkeys>[0];

  it("let the old relying party sit on another domain, and name the web app's origins for it", () => {
    const p = new Passkeys(deps, "https://portal.academy.example.com", "Academy", {
      legacyRpId: "portal.old.example.org",
    });
    expect(p.rpId).toBe("portal.academy.example.com");
    expect(p.legacyRpId).toBe("portal.old.example.org");
    expect(p.relatedOrigins()).toEqual({ origins: ["https://portal.academy.example.com"] });
    expect(p.rpIdOf({ rpId: null })).toBe("portal.old.example.org");
    expect(p.rpIdOf({ rpId: "portal.academy.example.com" })).toBe("portal.academy.example.com");
  });

  it("have no related origins without a move, and the same relying party counts as none", () => {
    const p = new Passkeys(deps, "https://portal.academy.example.com", "Academy");
    expect(p.relatedOrigins()).toBeNull();
    expect(p.rpIdOf({ rpId: null })).toBe("portal.academy.example.com");
    const same = new Passkeys(deps, "https://portal.academy.example.com", "Academy", {
      legacyRpId: "portal.academy.example.com",
    });
    expect(same.legacyRpId).toBeNull();
  });
});
