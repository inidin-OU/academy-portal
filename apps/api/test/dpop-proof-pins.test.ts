// Pins the DPoP proof check (auth/dpop.ts verifyProof) as it is before its header and claim checks become steps of
// their own: every refusal with its message, the checks' order, a proof used once, and no memory for a refused one;
// and checkTokenBinding, the scheme a bound or unbound token must come with, before its arguments become one object.
import { createHash } from "node:crypto";
import { calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { checkTokenBinding, DpopError, verifyProof, type ProofCheck } from "../src/auth/dpop.js";

const ADDRESS = "https://api.example/v1/mcp";
const TOKEN = "access-token-of-the-device";
const ath = (t: string) => createHash("sha256").update(t, "ascii").digest("base64url");
const NOW = Date.now();
const S = Math.floor(NOW / 1000);

let device: { privateKey: CryptoKey; publicKey: CryptoKey }, other: typeof device;
let pub: JWK, otherPub: JWK, jkt: string;
beforeAll(async () => {
  device = await generateKeyPair("ES256", { extractable: true });
  other = await generateKeyPair("ES256", { extractable: true });
  pub = await exportJWK(device.publicKey);
  otherPub = await exportJWK(other.publicKey);
  jkt = await calculateJwkThumbprint(pub, "sha256");
});

/** Redis as verifyProof uses it: SET … NX answers "OK" once per key. */
function memory() {
  const keys = new Set<string>();
  const redis = {
    set: async (key: string) => {
      if (keys.has(key)) return null;
      keys.add(key);
      return "OK";
    },
  };
  return { keys, redis: redis as never };
}

let serial = 0;
/** A proof of the device's key for POST on the address, with its own jti; parts can be overridden. */
async function proof(
  o: { claims?: Record<string, unknown>; header?: Record<string, unknown>; key?: CryptoKey; alg?: string } = {},
) {
  return new SignJWT({
    htm: "POST",
    htu: ADDRESS,
    iat: S,
    jti: `jti-of-proof-${++serial}-xxxx`,
    ath: ath(TOKEN),
    ...o.claims,
  })
    .setProtectedHeader({ typ: "dpop+jwt", alg: o.alg ?? "ES256", jwk: pub, ...o.header })
    .sign(o.key ?? device.privateKey);
}

const check = (p: unknown, more: Partial<ProofCheck> = {}): ProofCheck => ({
  proof: p as ProofCheck["proof"],
  method: "post",
  url: ADDRESS,
  accessToken: TOKEN,
  jkt,
  now: NOW,
  ...more,
});

/** The proof is refused with this message, as a 401 invalid_dpop_proof, and nothing is remembered. */
async function refused(c: ProofCheck, message: string) {
  const { keys, redis } = memory();
  const err = await verifyProof(redis, c).then(
    () => null,
    (e: unknown) => e,
  );
  expect(err, message).toBeInstanceOf(DpopError);
  expect(err).toMatchObject({ statusCode: 401, code: "invalid_dpop_proof", message });
  expect(keys.size).toBe(0);
}

describe("a DPoP proof (pins)", () => {
  it("returns the key's thumbprint once, and refuses the same proof again", async () => {
    const { keys, redis } = memory();
    const c = check(await proof());
    expect(await verifyProof(redis, c)).toBe(jkt);
    expect([...keys]).toEqual([expect.stringMatching(new RegExp(`^dpop:jti:${jkt}:[A-Za-z0-9_-]{43}$`))]);
    await expect(verifyProof(redis, c)).rejects.toThrow("this DPoP proof was already used");
  });

  it("accepts the edges of the time window, a host in other case, one of several addresses, no token or key asked", async () => {
    const ok = async (c: ProofCheck) => expect(await verifyProof(memory().redis, c)).toBe(jkt);
    await ok(check(await proof({ claims: { iat: S - 300 } })));
    await ok(check(await proof({ claims: { iat: S + 60 } })));
    await ok(check(await proof({ claims: { htu: "https://API.example/v1/mcp" } })));
    await ok(check(await proof(), { url: ["https://old.example/v1/mcp", ADDRESS] }));
    await ok(check(await proof({ claims: { ath: undefined } }), { accessToken: undefined }));
    const foreign = await proof({ key: other.privateKey, header: { jwk: otherPub } });
    expect(await verifyProof(memory().redis, check(foreign, { jkt: undefined }))).toBe(
      await calculateJwkThumbprint(otherPub, "sha256"),
    );
  });

  it("refuses a missing, overlong or malformed proof and a wrong header", async () => {
    expect.hasAssertions();
    await refused(check(undefined), "a DPoP proof is required");
    await refused(check(""), "a DPoP proof is required");
    await refused(check([await proof()]), "a DPoP proof is required");
    await refused(check("a".repeat(4097)), "the DPoP proof is too long");
    await refused(check("abc.def"), "the DPoP proof is not a JWT");
    const needs = "the DPoP proof needs typ dpop+jwt, alg ES256 and the public jwk";
    await refused(check(await proof({ header: { typ: "JWT" } })), needs);
    await refused(check(await proof({ header: { jwk: undefined } })), needs);
    const rsa = await generateKeyPair("RS256", { extractable: true });
    await refused(
      check(await proof({ alg: "RS256", key: rsa.privateKey, header: { jwk: await exportJWK(rsa.publicKey) } })),
      needs,
    );
    const onlyPublic = "the DPoP key must be a public P-256 key with kty, crv, x and y only";
    await refused(check(await proof({ header: { jwk: await exportJWK(device.privateKey) } })), onlyPublic);
    await refused(check(await proof({ header: { jwk: { ...pub, kid: "k" } } })), onlyPublic);
  });

  it("refuses a bad signature before any claim", async () => {
    expect.hasAssertions();
    const bad = "the DPoP proof's signature does not verify";
    // Signed by another key than the one in the header; old and from elsewhere too: the signature decides first.
    await refused(
      check(await proof({ key: other.privateKey, claims: { iat: S - 999, htu: "https://x.example/" } })),
      bad,
    );
    await refused(check((await proof()).replace(/\.[^.]+$/, ".AAAA")), bad);
    await refused(check(await proof({ claims: { iat: String(S) } })), bad);
  });

  it("refuses the claims in order: time, method, address, jti, token, key", async () => {
    expect.hasAssertions();
    const time = "the DPoP proof is too old or from the future";
    await refused(check(await proof({ claims: { iat: S - 301, htm: "GET" } })), time);
    await refused(check(await proof({ claims: { iat: S + 61 } })), time);
    const method = "the DPoP proof is for another method";
    await refused(check(await proof({ claims: { htm: "GET", htu: "https://x.example/" } })), method);
    await refused(check(await proof({ claims: { htm: "post" } })), method);
    const address = "the DPoP proof is for another address";
    await refused(check(await proof({ claims: { htu: ADDRESS + "?a=1", jti: "short" } })), address);
    await refused(check(await proof({ claims: { htu: ADDRESS + "#x" } })), address);
    await refused(check(await proof({ claims: { htu: "http://api.example/v1/mcp" } })), address);
    await refused(check(await proof({ claims: { htu: 5 } })), address);
    await refused(check(await proof(), { url: ["https://old.example/v1/mcp"] }), address);
    const jti = "the DPoP proof needs a jti of at least 16 characters";
    await refused(check(await proof({ claims: { jti: "j".repeat(15), ath: "wrong" } })), jti);
    await refused(check(await proof({ claims: { jti: "j".repeat(129) } })), jti);
    await refused(check(await proof({ claims: { jti: 1234567890123456 } })), jti);
    const token = "the DPoP proof is for another access token";
    await refused(check(await proof({ claims: { ath: ath("another token") } }), { jkt: "not this key" }), token);
    await refused(check(await proof({ claims: { ath: undefined } })), token);
    await refused(check(await proof(), { jkt: "not this key" }), "the DPoP proof is signed by another key");
    await refused(
      check(await proof({ key: other.privateKey, header: { jwk: otherPub } })),
      "the DPoP proof is signed by another key",
    );
  });
});

describe("a token's binding (pins)", () => {
  const req = (proof?: string) => ({ method: "POST", url: "/v1/mcp?x=1", headers: { dpop: proof } });
  const bind = (
    r: ReturnType<typeof req>,
    scheme: "dpop" | "bearer",
    claims: { dpop?: string },
    redis = memory().redis,
  ) =>
    checkTokenBinding(redis, {
      req: r,
      apiUrl: ["https://old.example/", "https://api.example"],
      scheme,
      token: TOKEN,
      claims,
    });

  it("takes an unbound token as Bearer only, and a bound one as DPoP only", async () => {
    await expect(bind(req(), "bearer", {})).resolves.toBeUndefined();
    await expect(bind(req(), "dpop", {})).rejects.toMatchObject({
      statusCode: 401,
      code: "invalid_token",
      message: "this token is not bound to a key: send it as a Bearer token",
    });
    await expect(bind(req(await proof()), "bearer", { dpop: jkt })).rejects.toMatchObject({
      statusCode: 401,
      code: "invalid_token",
      message: "this token is bound to a device key: send it with the DPoP scheme and a proof",
    });
  });

  it("checks a bound token's proof on the path without query, under each API address, against its key", async () => {
    const { keys, redis } = memory();
    await expect(bind(req(await proof()), "dpop", { dpop: jkt }, redis)).resolves.toBeUndefined();
    expect(keys.size).toBe(1);
    await expect(bind(req(), "dpop", { dpop: jkt })).rejects.toThrow("a DPoP proof is required");
    await expect(bind(req(await proof()), "dpop", { dpop: "another key" })).rejects.toThrow(
      "the DPoP proof is signed by another key",
    );
  });
});
