import { randomBytes } from "node:crypto";
import { createServer, request, type IncomingHttpHeaders, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket, { WebSocketServer } from "ws";
import { CreateEnvironmentRequest, type EnvironmentView, type LabProject } from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { LabAgent } from "./lab-node/agent.js";
import { NodeClient, type Transport } from "./lab-node/client.js";
import { dispatchServer } from "./lab-node/dispatch.js";
import { createEnvironment, environmentView } from "../src/labs/environments/store.js";
import { registerNode } from "../src/labs/nodes.js";
import { checkSigned, previewConfigOf, previewServer, previewUrl } from "../src/labs/preview.js";
import type { Sandbox, TerminalSession } from "../src/labs/sandbox.js";
import type { ExecResult, SessionHost, SessionSpec } from "../src/labs/session-host.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { fixedPurposeKey } from "../src/crypto/purpose-keys.js";

let ctx: TestContext;
beforeAll(async () => {
  const config = loadConfig();
  ctx = await createTestApp(
    {
      labs: {
        ...config.labs,
        workers: 0,
        preview: { domain: "preview.localhost", port: 0 },
      },
    },
    { nodes: true },
  );
}, 60_000);
afterAll(() => ctx.close());

const listen = (server: Server) =>
  new Promise<number>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)),
  );

/** A session's own server, as PHP's would be: it answers, sets a cookie, and echoes WebSockets. */
async function sessionServer(): Promise<{ port: number; seen: IncomingHttpHeaders[] }> {
  const seen: IncomingHttpHeaders[] = [];
  const server = createServer((req, res) => {
    seen.push(req.headers);
    res.writeHead(200, {
      "content-type": "text/html",
      "set-cookie": "PHPSESSID=abc; Domain=example.org; Path=/",
      "x-frame-options": "DENY",
      "content-security-policy": "default-src 'self'; frame-ancestors *",
    });
    res.end(`hello from ${req.url}`);
  });
  const wss = new WebSocketServer({ server });
  wss.on("connection", (ws) => ws.on("message", (m) => ws.send(`echo ${m.toString()}`)));
  return { port: await listen(server), seen };
}

/** Stands in for docker on the node: sessions in memory, tunnels to the session server above. */
function host(target: number): SessionHost {
  const files = new Map<string, Record<string, string>>();
  return {
    start: async (spec: SessionSpec) => void files.set(spec.id, spec.files),
    stop: async (id) => void files.delete(id),
    exec: async (): Promise<ExecResult> => ({ exitCode: 0, stdout: "", stderr: "", durationMs: 1, timedOut: false }),
    shell: async (): Promise<TerminalSession> => {
      throw new Error("not used");
    },
    readFiles: async (id) => ({ ...files.get(id) }),
    writeFiles: async () => {},
    list: async () => [...files.keys()],
    saveState: async () => Buffer.alloc(0),
    // The session's port is 8080; here it is wherever the stand-in server listens.
    tunnel: async (_id, port): Promise<Duplex> => {
      expect(port).toBe(8080);
      return connect(target, "127.0.0.1");
    },
  };
}

function get(
  port: number,
  hostName: string,
  path: string,
  cookie?: string,
): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: "127.0.0.1", port, path, headers: { host: `${hostName}:${port}`, ...(cookie ? { cookie } : {}) } },
      (res) => {
        let body = "";
        res.on("data", (c: Buffer) => (body += c.toString()));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

/** A platform lab environment, written the way the admin console writes it (ADR 0183). */
async function platformEnvironment(input: object): Promise<EnvironmentView> {
  const id = await createEnvironment(
    ctx.services.sql,
    { tenantId: null, ...CreateEnvironmentRequest.parse(input) },
    null,
  );
  return environmentView(ctx.services.sql, id);
}

describe("the preview of a lab session", () => {
  it("opens with a ticket, keeps to its own host, and passes pages and WebSockets through", async () => {
    // An environment with a preview, a node that has its image, and a session.
    const env = await platformEnvironment({
      key: `php-prev-${randomBytes(3).toString("hex")}`,
      title: "PHP",
      spec: { base: "php-8.4", preview: { kind: "web-http" } },
    });
    await ctx.services
      .sql`update lab_environment_images set status = 'ready' where hash = ${env.latest.resolution.hash}`;
    expect(env.latest.resolution.dockerfile).toContain(
      "COPY --from=academy-lab/relay:latest /relay /usr/local/bin/academy-relay",
    );

    const php = await sessionServer();
    const probe = createServer();
    const nodePort = await listen(probe);
    await new Promise((resolve) => probe.close(resolve));
    const { token } = await registerNode(ctx.services.sql, {
      name: `prev-${randomBytes(3).toString("hex")}`,
      address: `http://127.0.0.1:${nodePort}`,
    });
    const transport: Transport = async (method, path, body) => {
      const res = await ctx.app.inject({ method, url: path, headers: bearer(token), payload: body as object });
      return { status: res.statusCode, body: res.body ? res.json() : null };
    };
    const client = new NodeClient(transport);
    const sandbox: Sandbox = {
      languages: async () => ["php"],
      execute: async () => {
        throw new Error("not used");
      },
    };
    const agent = new LabAgent({
      client,
      sandbox,
      slots: 1,
      version: "test",
      log: { info: () => {}, error: () => {} },
      claimWaitMs: 0,
    });
    await agent.heartbeat();
    await client.heartbeat({
      version: "test",
      languages: ["php"],
      images: [env.latest.resolution.image],
      capacity: {
        cpus: 4,
        memTotalMb: 16_000,
        memFreeMb: 16_000,
        load1: 0,
        running: 0,
        slots: 4,
        hosts: true,
        sessions: 0,
      },
    });
    const dispatch = dispatchServer({
      sandbox,
      sessions: host(php.port),
      token,
      node: () => agent.nodeName,
      log: { error: () => {} },
    });
    await new Promise<void>((resolve) => dispatch.listen(nodePort, "127.0.0.1", resolve));

    // The same settings as the test app: the same secret, the same domain.
    const config = previewConfigOf({
      ...loadConfig(),
      labs: { ...loadConfig().labs, preview: { domain: "preview.localhost", port: 0 } },
    })!;
    const preview = previewServer({
      sql: ctx.services.sql,
      sessions: ctx.services.labSessions,
      config,
      log: { error: () => {} },
    });
    const port = await listen(preview);
    try {
      const learner = await signup(ctx.app);
      const call = (method: "GET" | "POST", url: string) =>
        ctx.app.inject({ method, url, headers: bearer(learner.token) });
      const project: LabProject = (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/lab-projects",
          headers: bearer(learner.token),
          payload: { title: "Site", language: "php", environmentId: env.id },
        })
      ).json().project;
      expect((await call("POST", `/v1/lab-projects/${project.id}/session/preview`)).json().error).toBe(
        "lab_session_not_running",
      );
      expect((await call("POST", `/v1/lab-projects/${project.id}/session`)).statusCode).toBe(200);

      const link = new URL((await call("POST", `/v1/lab-projects/${project.id}/session/preview`)).json().url);
      expect(link.hostname).toMatch(/^s-[0-9a-f]{16}\.preview\.localhost$/);
      const hostName = link.hostname;

      // Without the ticket's cookie, nothing; a forged ticket neither.
      expect((await get(port, hostName, "/")).status).toBe(401);
      expect((await get(port, hostName, "/?academy-ticket=1.abc")).status).toBe(401);
      // Another session's host name is not this one.
      expect((await get(port, "s-0000000000000000.preview.localhost", "/")).status).toBe(404);

      // The ticket becomes a cookie for this host alone.
      const opened = await get(port, hostName, `/recipes${link.search}`);
      expect(opened.status).toBe(302);
      expect(opened.headers.location).toBe("/recipes");
      const cookie = opened.headers["set-cookie"]![0]!.split(";")[0]!;
      expect(cookie).toMatch(/^academy_preview=/);
      expect(opened.headers["set-cookie"]![0]).toContain("HttpOnly");
      expect(opened.headers["set-cookie"]![0]).not.toMatch(/domain=/i);

      const page = await get(port, hostName, "/recipes?q=soup", `${cookie}; theirs=1`);
      expect(page.status).toBe(200);
      expect(page.body).toBe("hello from /recipes?q=soup");
      // The session's cookie stays on its host, the platform's frame rule applies, and its own frame ban goes.
      expect(page.headers["set-cookie"]).toEqual(["PHPSESSID=abc; Path=/"]);
      // Only the platform's frame rule stays: a second one would be ignored, and the session's `*` would win.
      const csp = String(page.headers["content-security-policy"]);
      expect(csp).toMatch(/^default-src 'self'; frame-ancestors (?!\*)/);
      expect(csp.match(/frame-ancestors/g)).toHaveLength(1);
      expect(page.headers["x-frame-options"]).toBeUndefined();
      // The session's server sees its own cookies, not the preview's.
      expect(php.seen.at(-1)!.cookie).toBe("theirs=1");
      expect(php.seen.at(-1)!.host).toBe("127.0.0.1:8080");

      // A development server's WebSocket goes through too.
      const ws = new WebSocket(`ws://127.0.0.1:${port}/hmr`, { headers: { host: `${hostName}:${port}`, cookie } });
      await new Promise((resolve, reject) => (ws.once("open", resolve), ws.once("error", reject)));
      const echoed = new Promise<string>((resolve) => ws.once("message", (m) => resolve(m.toString())));
      ws.send("reload");
      expect(await echoed).toBe("echo reload");
      ws.close();

      // Once the session stops, its host answers no more.
      await ctx.app.inject({
        method: "DELETE",
        url: `/v1/lab-projects/${project.id}/session`,
        headers: bearer(learner.token),
      });
      expect((await get(port, hostName, "/", cookie)).status).toBe(404);
    } finally {
      preview.close();
      dispatch.close();
    }
  });

  it("signs tickets for one session and a time", () => {
    const config = {
      domain: "preview.localhost",
      port: 1,
      secure: false,
      secret: fixedPurposeKey("labPreview", "s".repeat(40)),
      hostSecret: "h".repeat(40),
      frameAncestors: [],
      certificates: "wildcard-manual" as const,
      certSocket: "",
    };
    const ticket = new URL(previewUrl(config, "s-0123456789abcdef", "session-a")).searchParams.get("academy-ticket")!;
    expect(checkSigned("ticket", config.secret, ticket, "session-a")).toBe(true);
    expect(checkSigned("ticket", config.secret, ticket, "session-b")).toBe(false);
    expect(checkSigned("cookie", config.secret, ticket, "session-a")).toBe(false);
    expect(checkSigned("ticket", config.secret, ticket, "session-a", Date.now() + 61_000)).toBe(false);
  });
});
