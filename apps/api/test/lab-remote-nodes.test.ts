import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { LabAgent } from "./lab-node/agent.js";
import { NodeClient, type Transport } from "./lab-node/client.js";
import { hashNodeToken } from "../src/labs/dispatch-ticket.js";
import { peersConfig, tunnelPeers } from "../src/labs/joins.js";
import { NODE_PROTOCOL } from "../src/labs/node-protocol.js";
import { registerNode, setNodeStatus } from "../src/labs/nodes.js";
import type { Sandbox, SandboxResult } from "../src/labs/sandbox.js";

const tunnel = {
  endpoint: "nodes.academy.test:51820",
  hubKey: randomBytes(32).toString("base64"),
  network: "10.77.0.0/24",
  apiPort: 4080,
};
const masterKey = loadConfig().kmsMasterKey;
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0, tunnel } }, { nodes: true });
});
afterAll(() => ctx.close());

const quiet = { info: () => {}, error: () => {} };
const wgKey = () => randomBytes(32).toString("base64");
const uniqueName = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
const transport =
  (token: string): Transport =>
  async (method, path, body) => {
    const res = await ctx.app.inject({ method, url: path, headers: bearer(token), payload: body as object });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };

/** A join for a name, written the way the admin console writes it (ADR 0213): its one-time token. */
async function joinToken(name: string, tenantId: string | null = null, hours = 24): Promise<string> {
  const token = `lj_${randomBytes(32).toString("base64url")}`;
  await ctx.services.sql`
    insert into lab_node_joins (name, tenant_id, class, token_hash, expires_at)
    values (${name}, ${tenantId}, 'standard', ${hashNodeToken(token)}, now() + make_interval(hours => ${hours}))
  `;
  return token;
}

describe("remote lab nodes", () => {
  it("join once with their token and get a node token and their own address in the tunnel", async () => {
    const name = uniqueName("vps");
    const token = await joinToken(name);

    const key = wgKey();
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/lab-nodes/join",
          headers: bearer(token),
          payload: { wgPublicKey: "not a key" },
        })
      ).statusCode,
    ).toBe(401);
    const joined = await ctx.app.inject({
      method: "POST",
      url: "/v1/lab-nodes/join",
      headers: bearer(token),
      payload: { wgPublicKey: key },
    });
    expect(joined.statusCode, joined.body).toBe(200);
    const answer = joined.json() as { node: string; token: string; tunnel: Record<string, string> };
    // The tunnel's preshared key (ADR 0609): 32 random bytes, handed over in this answer only.
    const psk = answer.tunnel.presharedKey!;
    expect(Buffer.from(psk, "base64")).toHaveLength(32);
    expect(answer.node).toBe(name);
    expect(answer.token).toMatch(/^ln_/);
    expect(answer.tunnel).toMatchObject({
      hubKey: tunnel.hubKey,
      endpoint: tunnel.endpoint,
      hubAddress: "10.77.0.1",
      apiUrl: "http://10.77.0.1:4080",
    });
    const ip = answer.tunnel.address!.replace(/\/32$/, "");
    expect(ip).toMatch(/^10\.77\.0\.(\d+)$/);
    expect(ip).not.toBe("10.77.0.1");
    expect(answer.tunnel.listen).toBe(`${ip}:7071`);

    // The token is used up; the node's own token works; the hub has it as a peer.
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/lab-nodes/join",
          headers: bearer(token),
          payload: { wgPublicKey: wgKey() },
        })
      ).statusCode,
    ).toBe(401);
    const client = new NodeClient(transport(answer.token));
    expect(
      (
        await client.heartbeat({
          version: "test",
          languages: [],
          capacity: { cpus: 2, memTotalMb: 4000, memFreeMb: 3000, load1: 0, running: 0, slots: 2 },
        })
      ).node,
    ).toBe(name);
    const peers = await tunnelPeers(ctx.services.sql, masterKey);
    expect(peers).toContainEqual({ name, publicKey: key, ip, presharedKey: psk });
    expect(peersConfig(peers)).toContain(`[Peer]\nPublicKey = ${key}\nPresharedKey = ${psk}\nAllowedIPs = ${ip}/32\n`);
    const [row] = await ctx.services.sql<
      { ip: string; sealed: Buffer }[]
    >`select host(tunnel_ip) as ip, wg_psk_sealed as sealed from lab_nodes where name = ${name}`;
    expect(row!.ip).toBe(ip);
    // Stored sealed only: the key itself is not in the row.
    expect(row!.sealed.toString("base64")).not.toContain(psk);
    // With another master key the hub leaves the peer out rather than writing a wrong key.
    expect((await tunnelPeers(ctx.services.sql, randomBytes(32))).map((p) => p.name)).not.toContain(name);
    // Without a preshared key (joined before ADR 0609) a node is no peer any more (ADR 0617), and it is named.
    await ctx.services.sql`update lab_nodes set wg_psk_sealed = null where name = ${name}`;
    const without = await tunnelPeers(ctx.services.sql, masterKey);
    expect(without.map((p) => p.name)).not.toContain(name);
    expect(without.left).toContain(name);
    await ctx.services.sql`update lab_nodes set wg_psk_sealed = ${row!.sealed} where name = ${name}`;

    // A second server gets another address; a name in use can't join again.
    const other = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/lab-nodes/join",
        headers: bearer(await joinToken(uniqueName("vps"))),
        payload: { wgPublicKey: wgKey() },
      })
    ).json();
    expect(other.tunnel.address).not.toBe(answer.tunnel.address);
    const twice = await ctx.app.inject({
      method: "POST",
      url: "/v1/lab-nodes/join",
      headers: bearer(await joinToken(name)),
      payload: { wgPublicKey: wgKey() },
    });
    expect(twice.statusCode).toBe(409);
    expect(twice.json().error).toBe("join_name_taken");

    // Removed, it leaves the tunnel and its token stops.
    await setNodeStatus(ctx.services.sql, name, "removed");
    expect((await tunnelPeers(ctx.services.sql, masterKey)).map((p) => p.name)).not.toContain(name);
    await expect(
      client.heartbeat({
        version: "test",
        languages: [],
        capacity: { cpus: 2, memTotalMb: 4000, memFreeMb: 3000, load1: 0, running: 0, slots: 2 },
      }),
    ).rejects.toThrow(/401/);
  });

  it("go to an organisation's own pool, and can't join once their token expired", async () => {
    const owner = await signup(ctx.app);
    const expired = await joinToken(uniqueName("org"), owner.user.tenantId, -1);
    expect(
      (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/lab-nodes/join",
          headers: bearer(expired),
          payload: { wgPublicKey: wgKey() },
        })
      ).statusCode,
    ).toBe(401);

    const joined = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/lab-nodes/join",
        headers: bearer(await joinToken(uniqueName("org"), owner.user.tenantId)),
        payload: { wgPublicKey: wgKey() },
      })
    ).json();
    const [node] = await ctx.services.sql<
      { tenantId: string | null }[]
    >`select tenant_id from lab_nodes where name = ${joined.node}`;
    expect(node!.tenantId).toBe(owner.user.tenantId);
  });

  it("hand out no installer and no agent's file: nodes install from their own repository (ADR 0497)", async () => {
    const { token, node } = await registerNode(ctx.services.sql, { name: uniqueName("own") });
    for (const url of ["/v1/lab-nodes/install.sh", "/v1/lab-nodes/install-sandbox.sh", "/v1/lab-nodes/agent"])
      expect((await ctx.app.inject({ method: "GET", url, headers: bearer(token) })).statusCode, url).toBe(404);
    // The heartbeat's answer names no agent's file any more, also to an agent of before that asks.
    const beat = await new NodeClient(transport(token)).heartbeat({
      version: "test",
      languages: [],
      capacity: { cpus: 2, memTotalMb: 4000, memFreeMb: 3000, load1: 0, running: 0, slots: 2 },
    });
    expect(beat).not.toHaveProperty("agent");
    await setNodeStatus(ctx.services.sql, node.name, "removed");
  });

  it("give a node of another protocol no work, tell it to drain and say why with its version", async () => {
    const sql = ctx.services.sql;
    const { token, node } = await registerNode(sql, { name: uniqueName("old") });
    const capacity = { cpus: 2, memTotalMb: 4000, memFreeMb: 3000, load1: 0, running: 0, slots: 2, hosts: true };
    const send = (protocol: number) =>
      ctx.app.inject({
        method: "POST",
        url: "/v1/lab-nodes/heartbeat",
        headers: bearer(token),
        payload: { version: "abc1234", protocol, languages: ["python"], capacity },
      });
    const other = await send(NODE_PROTOCOL + 1);
    expect(other.json()).toMatchObject({ status: "draining" });
    const [row] = await sql<
      { version: string; languages: string[] }[]
    >`select version, languages from lab_nodes where id = ${node.id}`;
    expect(row).toMatchObject({ languages: [] });
    expect(row!.version).toContain(`protocol ${NODE_PROTOCOL + 1}, the portal speaks 1 to ${NODE_PROTOCOL}`);
    // Its own protocol (and an agent of before that sends none: version 1) runs again.
    expect((await send(NODE_PROTOCOL)).json()).toMatchObject({ status: "active" });
    const [again] = await sql<
      { version: string; languages: string[] }[]
    >`select version, languages from lab_nodes where id = ${node.id}`;
    expect(again).toEqual({ version: "abc1234", languages: ["python"] });
    await setNodeStatus(sql, node.name, "removed");
  });
});

describe("two nodes of a pool", () => {
  it("share its work, and the other takes all of it while one drains", async () => {
    const owner = await signup(ctx.app);
    const pool = owner.user.tenantId;
    const ranOn: string[] = [];
    // A run holds its slot until this many runs have started: with two slots a node, four at once
    // need both nodes, whichever asks first.
    let together = 4;
    const sandboxOf = (name: string): Sandbox => ({
      languages: async () => ["python"],
      execute: async (req): Promise<SandboxResult> => {
        ranOn.push(name);
        for (let waited = 0; ranOn.length < together && waited < 10_000; waited += 20)
          await new Promise((resolve) => setTimeout(resolve, 20));
        return { stdout: `${req.code}\n`, stderr: "", exitCode: 0, timedOut: false, durationMs: 60, tests: [] };
      },
    });
    const names = [uniqueName("a"), uniqueName("b")] as const;
    const agents = await Promise.all(
      names.map(async (name) => {
        const { token } = await registerNode(ctx.services.sql, { name, tenantId: pool });
        const agent = new LabAgent({
          client: new NodeClient(transport(token)),
          sandbox: sandboxOf(name),
          slots: 2,
          version: "test",
          log: quiet,
          claimWaitMs: 200,
        });
        await agent.start();
        return agent;
      }),
    );
    try {
      const run = (i: number) =>
        ctx.services.sandbox.execute({ language: "python", code: `print(${i})`, timeoutMs: 10_000, owner: pool });
      const first = await Promise.all(Array.from({ length: 4 }, (_, i) => run(i)));
      expect(first.map((r) => r.stdout)).toEqual(Array.from({ length: 4 }, (_, i) => `print(${i})\n`));
      expect(ranOn.filter((n) => n === names[0])).toHaveLength(2);
      expect(ranOn.filter((n) => n === names[1])).toHaveLength(2);

      ranOn.length = 0;
      together = 0;
      await setNodeStatus(ctx.services.sql, names[0], "draining");
      // A claim that is waiting reads the status again within a poll.
      await new Promise((resolve) => setTimeout(resolve, 500));
      const second = await Promise.all(Array.from({ length: 6 }, (_, i) => run(10 + i)));
      expect(second).toHaveLength(6);
      expect(new Set(ranOn)).toEqual(new Set([names[1]]));
    } finally {
      await Promise.all(agents.map((a) => a.stop()));
      for (const name of names) await setNodeStatus(ctx.services.sql, name, "removed");
    }
  });
});
