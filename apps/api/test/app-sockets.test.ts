import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { scopeOfRequest } from "../src/modules/mcp/scopes.js";
import {
  addUser,
  authHeaders,
  createTestApp,
  pairLearningApp,
  platformAccountSession,
  signup,
  type TestContext,
} from "./helpers.js";

/** The learning app on the collaboration and lab sockets and the Creative Space editor (ADR 0388). */

let ctx: TestContext;
let wsBase: string;
beforeAll(async () => {
  ctx = await createTestApp();
  const address = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  wsBase = address.replace("http", "ws");
}, 60_000);
afterAll(() => ctx.close());

/** Opens [path], sends the auth frame and waits for the socket to close or to answer. */
async function open(path: string, frame: Record<string, unknown>) {
  const ws = new WebSocket(`${wsBase}${path}`);
  ws.on("error", () => {});
  await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    ws.once("close", (code, reason) => resolve({ code, reason: reason.toString() })),
  );
  let message: Record<string, unknown> | undefined;
  ws.once("message", (raw) => {
    message = JSON.parse(raw.toString());
  });
  ws.send(JSON.stringify(frame));
  // Every case here ends with the server closing the socket; a socket still open after 5 s is a failure.
  const close = await Promise.race([closed, new Promise<undefined>((resolve) => setTimeout(resolve, 5000))]);
  ws.close();
  return { message, close };
}

describe("the learning app on the sockets", () => {
  it("opens a collaborative document with the device token and a proof of its key, never without one", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const device = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, student);
    const doc = randomUUID();
    const path = `/v1/collab/${doc}`;

    // Past the sign-in: an unknown document is the answer, not an unknown token.
    const ok = await open(path, {
      op: "auth",
      token: device.access_token,
      dpop: await device.proof("GET", path, device.access_token),
    });
    expect(ok.close?.code, JSON.stringify(ok)).toBe(4404);
    // Without the proof, with a proof for another address or of another socket: refused.
    expect((await open(path, { op: "auth", token: device.access_token })).close?.code).toBe(4401);
    expect(
      (
        await open(path, {
          op: "auth",
          token: device.access_token,
          dpop: await device.proof("GET", "/v1/realtime", device.access_token),
        })
      ).close?.code,
    ).toBe(4401);
    // A proof is used once.
    const proof = await device.proof("GET", path, device.access_token);
    expect((await open(path, { op: "auth", token: device.access_token, dpop: proof })).close?.code).toBe(4404);
    expect((await open(path, { op: "auth", token: device.access_token, dpop: proof })).close?.code).toBe(4401);
  });

  it("keeps a free learner's account token out of an organisation's documents", async () => {
    const learner = await platformAccountSession(ctx);
    const device = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, learner);
    const path = `/v1/collab/${randomUUID()}`;
    const got = await open(path, {
      op: "auth",
      token: device.access_token,
      dpop: await device.proof("GET", path, device.access_token),
    });
    expect(got.close).toEqual({ code: 4401, reason: "no organisation" });
  });

  it("lets the device token past the lab terminal's and the session shell's sign-in", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const device = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, student);
    for (const path of ["/v1/lab-terminal", "/v1/lab-session-shell"]) {
      const frame = { op: "auth", token: device.access_token, projectId: randomUUID() };
      const signedIn = await open(path, { ...frame, dpop: await device.proof("GET", path, device.access_token) });
      // The project or the lab answers now (no terminals here, an unknown project), not the sign-in.
      expect(signedIn.close?.code, `${path}: ${JSON.stringify(signedIn)}`).not.toBe(4401);
      expect((await open(path, frame)).close?.code, path).toBe(4401);
    }
  });

  it("ends the socket's sign-in with the device", async () => {
    const owner = await signup(ctx.app);
    const student = await addUser(ctx.app, owner, "student");
    const device = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, student);
    expect(
      (
        await ctx.app.inject({
          method: "DELETE",
          url: `/v1/me/devices/${device.device_id}`,
          headers: { authorization: `Bearer ${student.token}` },
        })
      ).statusCode,
    ).toBe(200);
    const path = `/v1/collab/${randomUUID()}`;
    expect(
      (
        await open(path, {
          op: "auth",
          token: device.access_token,
          dpop: await device.proof("GET", path, device.access_token),
        })
      ).close?.code,
    ).toBe(4401);
  });

  it("gives the app, and only the app, the Creative Space editor's ticket and updates", async () => {
    for (const url of [
      "/v1/creative/spaces/:id/artifacts/:a/text/session",
      "/v1/creative/spaces/:id/artifacts/:a/text/updates",
    ]) {
      expect(scopeOfRequest("POST", url, "app"), url).toBe("learn:write");
    }
    const learner = await platformAccountSession(ctx);
    const device = await pairLearningApp(ctx.app, ctx.config.cell.apiUrl, learner);
    const url = `/v1/creative/spaces/${randomUUID()}/artifacts/${randomUUID()}/text/session`;
    const res = await ctx.app.inject({
      method: "POST",
      url,
      headers: await authHeaders(device.access_token, "POST", url),
    });
    // Past the scope check: the space is unknown.
    expect(res.json().error, res.body).not.toBe("insufficient_scope");
    expect(res.statusCode).not.toBe(401);
  });
});
