import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { DEVICE_PAIRING_GRANT, LEARNING_APP_CLIENT_ID, type AuthResponse } from "@academy/contracts";
import { socketTiming } from "../src/realtime/gateway.js";
import { scopeOfRequest } from "../src/modules/mcp/scopes.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Content with its own runtime and the live room in the learning app (ADR 0383). */

let ctx: TestContext;
let wsUrl: string;
beforeAll(async () => {
  ctx = await createTestApp();
  const address = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  wsUrl = `${address.replace("http", "ws")}/v1/realtime`;
  socketTiming.recheckMs = 300;
}, 60_000);
afterAll(() => ctx.close());

async function deviceKey() {
  const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
  const { kty, crv, x, y } = await exportJWK(publicKey);
  const jwk: JWK = { kty, crv, x, y };
  const api = ctx.config.cell.apiUrl.replace(/\/+$/, "");
  return (method: string, path: string, accessToken?: string) =>
    new SignJWT({
      jti: randomBytes(16).toString("base64url"),
      htm: method,
      htu: `${api}${path}`,
      ...(accessToken ? { ath: createHash("sha256").update(accessToken).digest("base64url") } : {}),
    })
      .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk })
      .setIssuedAt()
      .sign(privateKey);
}
type Proof = Awaited<ReturnType<typeof deviceKey>>;

async function pair(session: AuthResponse, proof: Proof) {
  const net = `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.13`;
  const p = (
    await ctx.app.inject({
      method: "POST",
      url: "/v1/me/devices/pairings",
      headers: bearer(session.token),
      remoteAddress: net,
    })
  ).json() as { pairingId: string; code: string };
  const claimed = await ctx.app.inject({
    method: "POST",
    url: "/v1/devices/pairings/claim",
    remoteAddress: net,
    headers: { dpop: await proof("POST", "/v1/devices/pairings/claim") },
    payload: {
      clientId: LEARNING_APP_CLIENT_ID,
      deviceName: "Pixel 9",
      platform: "android",
      appVersion: "0.1.1",
      code: p.code,
    },
  });
  const { claimId, matchNumber } = claimed.json() as { claimId: string; matchNumber: string };
  await ctx.app.inject({
    method: "POST",
    url: `/v1/me/devices/pairings/${p.pairingId}/confirm`,
    headers: bearer(session.token),
    payload: { matchNumber },
  });
  const tokens = await ctx.app.inject({
    method: "POST",
    url: "/v1/oauth/token",
    headers: { "content-type": "application/x-www-form-urlencoded", dpop: await proof("POST", "/v1/oauth/token") },
    payload: new URLSearchParams({
      grant_type: DEVICE_PAIRING_GRANT,
      claim_id: claimId,
      client_id: LEARNING_APP_CLIENT_ID,
    }).toString(),
  });
  return tokens.json() as { access_token: string; device_id: string };
}

/** Opens the socket and sends the auth frame; resolves with the first frame or the close code. */
async function socket(frame: Record<string, unknown>) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
  const closed = new Promise<number>((resolve) => ws.once("close", (code) => resolve(code)));
  const first = new Promise<Record<string, unknown>>((resolve) =>
    ws.once("message", (raw) => resolve(JSON.parse(raw.toString()))),
  );
  ws.send(JSON.stringify({ op: "auth", ...frame }));
  const got = await Promise.race([first.then((m) => ({ message: m })), closed.then((code) => ({ code }))]);
  return { ws, got, closed };
}

describe("content and live rooms in the app", () => {
  it("opens the launch, SCORM commits, the live room and calls to the app only", () => {
    for (const [method, url, scope] of [
      ["POST", "/v1/learning-objects/:id/scorm/launch", "learn:write"],
      ["POST", "/v1/learning-objects/:id/external/package/launch", "learn:write"],
      ["POST", "/v1/learning-objects/:id/external/lti/launch", "learn:write"],
      ["PUT", "/v1/scorm/attempts/:id", "learn:write"],
      ["POST", "/v1/live-sessions/:id/join", "voice"],
      ["POST", "/v1/live-sessions/:id/media-token", "voice"],
      ["POST", "/v1/live-sessions/:id/attendance/heartbeat", "voice"],
      ["POST", "/v1/live-sessions/:id/board", "learn:write"],
      ["PUT", "/v1/live-sessions/:id/recording-consent", "voice"],
      ["POST", "/v1/mentoring/workspaces/:id/call", "voice"],
      ["POST", "/v1/mentoring/workspaces/:id/call/decline", "voice"],
    ] as const) {
      expect(scopeOfRequest(method, url, "app"), `${method} ${url}`).toBe(scope);
      expect(scopeOfRequest(method, url, "agent"), `${method} ${url} for agents`).toBe("mcp");
    }
  });

  it("lets the app's device token on the realtime socket with a proof of its key, and closes it when the device is disconnected", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const proof = await deviceKey();
    const device = await pair(student, proof);

    const bare = await socket({ token: device.access_token });
    expect(bare.got).toEqual({ code: 4401 });
    const other = await deviceKey();
    const wrong = await socket({
      token: device.access_token,
      dpop: await other("GET", "/v1/realtime", device.access_token),
    });
    expect(wrong.got).toEqual({ code: 4401 });

    const ok = await socket({
      token: device.access_token,
      dpop: await proof("GET", "/v1/realtime", device.access_token),
    });
    expect(ok.got).toMatchObject({ message: { op: "ready", userId: student.user.id } });

    const gone = await ctx.app.inject({
      method: "DELETE",
      url: `/v1/me/devices/${device.device_id}`,
      headers: bearer(student.token),
    });
    expect(gone.statusCode).toBe(200);
    expect(await ok.closed).toBe(4401);
  });

  it("refuses an agent's token on the socket", async () => {
    const owner = await signup(ctx.app);
    const personal = await ctx.app.inject({
      method: "POST",
      url: "/v1/me/tokens",
      headers: bearer(owner.token),
      payload: { name: "Script" },
    });
    const res = await socket({ token: personal.json().secret });
    expect(res.got).toEqual({ code: 4401 });
  });
});
