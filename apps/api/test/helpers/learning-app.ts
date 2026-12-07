// The learning app, paired like on a phone (ADR 0363; its only way in, ADR 0387): pairing a device for a
// session and the DPoP headers its requests carry. Its own module because only the app's tests need it.
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { AuthResponse } from "@academy/contracts";
import { bearer } from "./app.js";

const appProofs = new Map<string, (method: string, path: string, accessToken?: string) => Promise<string>>();

/**
 * Pairs a device of the learning app for [session] ("Connect a device" in the portal, the code in the
 * app, the number confirmed) and returns its DPoP-bound tokens. [scope] narrows them with a refresh
 * (RFC 6749 §6), for tests of what a narrower token may do.
 */
export async function pairLearningApp(app: FastifyInstance, apiUrl: string, session: AuthResponse, scope?: string) {
  const { exportJWK, generateKeyPair, SignJWT } = await import("jose");
  const { createHash } = await import("node:crypto");
  const { DEVICE_PAIRING_GRANT, LEARNING_APP_CLIENT_ID } = await import("@academy/contracts");
  const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
  const { kty, crv, x, y } = await exportJWK(publicKey);
  const api = apiUrl.replace(/\/+$/, "");
  const proof = (method: string, path: string, accessToken?: string) =>
    new SignJWT({
      jti: randomBytes(16).toString("base64url"),
      htm: method,
      htu: `${api}${path.split("?")[0]}`,
      ...(accessToken ? { ath: createHash("sha256").update(accessToken).digest("base64url") } : {}),
    })
      .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk: { kty, crv, x, y } })
      .setIssuedAt()
      .sign(privateKey);
  const net = `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.${(randomBytes(1)[0]! % 250) + 2}`;
  const p = (
    await app.inject({
      method: "POST",
      url: "/v1/me/devices/pairings",
      headers: bearer(session.token),
      remoteAddress: net,
    })
  ).json() as { pairingId: string; code: string };
  const claimed = await app.inject({
    method: "POST",
    url: "/v1/devices/pairings/claim",
    remoteAddress: net,
    headers: { dpop: await proof("POST", "/v1/devices/pairings/claim") },
    payload: {
      clientId: LEARNING_APP_CLIENT_ID,
      deviceName: "Pixel 9",
      platform: "android",
      appVersion: "0.1.2",
      code: p.code,
    },
  });
  const { claimId, matchNumber } = claimed.json() as { claimId: string; matchNumber: string };
  await app.inject({
    method: "POST",
    url: `/v1/me/devices/pairings/${p.pairingId}/confirm`,
    headers: bearer(session.token),
    payload: { matchNumber },
  });
  const token = async (form: Record<string, string>) => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/oauth/token",
      headers: { "content-type": "application/x-www-form-urlencoded", dpop: await proof("POST", "/v1/oauth/token") },
      payload: new URLSearchParams({ client_id: LEARNING_APP_CLIENT_ID, ...form }).toString(),
    });
    if (res.statusCode !== 200) throw new Error(`pairing failed: ${res.statusCode} ${res.body}`);
    return res.json() as { access_token: string; refresh_token: string; scope: string; device_id: string };
  };
  let tokens = await token({ grant_type: DEVICE_PAIRING_GRANT, claim_id: claimId });
  if (scope)
    tokens = {
      ...(await token({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, scope })),
      device_id: tokens.device_id,
    };
  appProofs.set(tokens.access_token, proof);
  return { ...tokens, proof };
}

/** The headers for a request with [token]: DPoP with a fresh proof for a paired app's token, Bearer otherwise. */
export async function authHeaders(token: string, method: string, url: string): Promise<Record<string, string>> {
  const proof = appProofs.get(token);
  return proof ? { authorization: `DPoP ${token}`, dpop: await proof(method, url, token) } : bearer(token);
}
