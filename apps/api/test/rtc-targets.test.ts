import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { createServer as tcpServer, type Server as TcpServer } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, MediaToken, PortalContext } from "@academy/contracts";
import { rtcOf } from "../src/realtime/rtc-targets.js";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * The console's RTC targets (ADR 0477): the environment's media server until the console has them, then only the
 * console's rows; a live session pinned to the target its first media token used, kept there while the target drains,
 * moved when it is switched off; the webhook checked with the key that signed it; the CSP listing every target in use;
 * and the probe written back.
 */
const SECRET = "test-livekit-secret-0123456789abcdef";
const SECRET_B = "second-livekit-secret-0123456789abcdef";
/** What each fake media server was asked to list. */
const listed: string[] = [];

function fake(name: string, secret: string, rooms: number): Server {
  return createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const [h, p, sig] = String(req.headers.authorization).slice("Bearer ".length).split(".");
      if (sig !== createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")) {
        res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ msg: "bad token" }));
        return;
      }
      if (req.url!.endsWith("/ListRooms")) listed.push(name);
      const body = req.url!.endsWith("/ListRooms")
        ? { rooms: Array.from({ length: rooms }, () => ({ num_participants: 2 })) }
        : {};
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    });
  });
}
const servers = { env: fake("env", SECRET, 0), b: fake("b", SECRET_B, 3), d: fake("d", SECRET_B, 1) };
let turn: TcpServer;
const port = (s: Server | TcpServer) => (s.address() as { port: number }).port;

let ctx: TestContext;
const rtc = () => rtcOf(ctx.services, ctx.config);
const ids: Record<string, string> = {};
beforeAll(async () => {
  for (const s of Object.values(servers)) await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  turn = tcpServer((socket) => socket.end());
  await new Promise<void>((r) => turn.listen(0, "127.0.0.1", r));
  ctx = await createTestApp({
    livekit: {
      url: "wss://env.example",
      apiUrl: `http://127.0.0.1:${port(servers.env)}`,
      apiKey: "APIenv",
      apiSecret: SECRET,
    },
  });
  // The console's table (its migration 0026) is a stand-in of the tests' setup (global-setup.ts), empty.
  await ctx.services.sql`delete from platform.rtc_targets`;
  await ctx.services.sql`delete from platform_settings where key = 'rtcTargets'`;
});
afterAll(async () => {
  await ctx.services.sql`delete from platform_settings where key = 'rtcTargets'`;
  await ctx.services.sql`delete from platform.rtc_targets`;
  await ctx.close();
  for (const s of Object.values(servers)) s.close();
  turn.close();
});

const call = (user: AuthResponse, url: string) => ctx.app.inject({ method: "POST", url, headers: bearer(user.token) });

async function liveSession() {
  const owner = await signup(ctx.app);
  const instructor = await addUser(ctx.app, owner, "trainer");
  const session = (
    await ctx.app.inject({
      method: "POST",
      url: "/v1/live-sessions",
      headers: bearer(instructor.token),
      payload: { title: "Seminar", scheduledStart: new Date(Date.now() + 3600_000).toISOString() },
    })
  ).json().session as { id: string };
  await call(instructor, `/v1/live-sessions/${session.id}/join`);
  await call(instructor, `/v1/live-sessions/${session.id}/start`);
  return { instructor, session };
}
const token = async (u: AuthResponse, id: string) => {
  const res = await call(u, `/v1/live-sessions/${id}/media-token`);
  return { status: res.statusCode, body: res.json() as MediaToken & { error?: string } };
};
async function target(name: string, row: Record<string, unknown>) {
  const sealed = row.secret ? ctx.services.kms.sealConsoleSecret(String(row.secret)) : null;
  const [r] = await ctx.services.sql<{ id: string }[]>`
    insert into platform.rtc_targets ${ctx.services.sql({ name, ...row, secret: sealed })} returning id`;
  ids[name] = r!.id;
}
const state = (name: string, s: string) =>
  ctx.services.sql`update platform.rtc_targets set state = ${s} where name = ${name}`;
const context = async () =>
  ((await ctx.app.inject({ method: "GET", url: "/v1/portal/context?host=localhost" })).json() as PortalContext)
    .connectUrls;

describe("the console's RTC targets (ADR 0477)", () => {
  it("leave the environment's media server in use until the console has them", async () => {
    await rtc().refresh();
    expect(rtc().managed).toBe(false);
    const { instructor, session } = await liveSession();
    expect((await token(instructor, session.id)).body.url).toBe("wss://env.example");
    expect(await context()).toContain("wss://env.example");
  });

  it("are the only ones once the console has them: none of a kind means none", async () => {
    await ctx.services.sql`insert into platform_settings (key, value) values ('rtcTargets', '{"by": "test"}')`;
    await rtc().refresh();
    expect(rtc().managed).toBe(true);
    expect(ctx.config.livekit).toBeUndefined();
    expect(ctx.config.turn).toBeNull();
    const { instructor, session } = await liveSession();
    expect((await token(instructor, session.id)).body.error).toBe("no_media_server");
    expect(await context()).not.toContain("wss://env.example");
  });

  it("pin a session to its target, keep it there while it drains, and move it once it is off", async () => {
    const lk = (s: Server) => ({
      kind: "livekit",
      urls: [`wss://${s === servers.b ? "b" : "d"}.example`],
      api_url: `http://127.0.0.1:${port(s)}`,
      api_key: "APIsecond",
      secret: SECRET_B,
    });
    await target("b", { ...lk(servers.b), probe_rooms: 0 });
    await target("d", { ...lk(servers.d), probe_rooms: 5 });
    await rtc().refresh();
    const first = await liveSession();
    // The fewest rooms at the last probe: b.
    expect((await token(first.instructor, first.session.id)).body.url).toBe("wss://b.example");
    const [pin] = await ctx.services.sql<
      { mediaTarget: string }[]
    >`select media_target from live_sessions where id = ${first.session.id}`;
    expect(pin!.mediaTarget).toBe(ids.b);

    await state("b", "draining");
    await rtc().refresh();
    expect((await token(first.instructor, first.session.id)).body.url).toBe("wss://b.example");
    const second = await liveSession();
    expect((await token(second.instructor, second.session.id)).body.url).toBe("wss://d.example");
    expect(await context()).toEqual(expect.arrayContaining(["wss://b.example", "wss://d.example"]));

    await state("b", "off");
    await rtc().refresh();
    expect((await token(first.instructor, first.session.id)).body.url).toBe("wss://d.example");
    expect(await context()).not.toContain("wss://b.example");
    // The webhook's key: a target in use, by its issuer.
    expect(rtc().byApiKey("APIsecond")?.url).toBe("wss://d.example");
    expect(rtc().byApiKey("APIenv")).toBeNull();
  });

  it("hand out our TURN server's credentials and the fixed entries, the secrets opened", async () => {
    await target("turn-1", {
      kind: "turn",
      urls: [`turn:127.0.0.1:${port(turn)}?transport=tcp`],
      secret: "t".repeat(32),
    });
    await target("ice-1", { kind: "ice", urls: ["turns:127.0.0.1:1"], username: "u", secret: "credential" });
    await target("ice-off", { kind: "ice", urls: ["turns:off.example:5349"], state: "off" });
    await rtc().refresh();
    expect(ctx.config.turn).toEqual({ urls: [`turn:127.0.0.1:${port(turn)}?transport=tcp`], secret: "t".repeat(32) });
    expect(ctx.config.iceServers).toEqual([{ urls: ["turns:127.0.0.1:1"], username: "u", credential: "credential" }]);
  });

  it("are probed and what the probe saw is written back for the console", async () => {
    listed.length = 0;
    await rtc().probe();
    const rows = await ctx.services.sql<
      { name: string; probeOk: boolean | null; probeRooms: number | null; probeParticipants: number | null }[]
    >`
      select name, probe_ok, probe_rooms, probe_participants from platform.rtc_targets order by name`;
    expect(rows).toEqual([
      { name: "b", probeOk: null, probeRooms: 0, probeParticipants: null },
      { name: "d", probeOk: true, probeRooms: 1, probeParticipants: 2 },
      { name: "ice-1", probeOk: false, probeRooms: null, probeParticipants: null },
      { name: "ice-off", probeOk: null, probeRooms: null, probeParticipants: null },
      { name: "turn-1", probeOk: true, probeRooms: null, probeParticipants: null },
    ]);
    expect(listed).toEqual(["d"]);
  });
});
