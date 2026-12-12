import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bearer, createTestApp, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { NodeClient, type Transport } from "./lab-node/client.js";
import { hashNodeToken } from "../src/labs/dispatch-ticket.js";
import { checkDispatchCert, isPrivateIpv4, JoinError, labDoorOf } from "../src/labs/joins.js";
import { nodeFetch, nodeTls } from "../src/labs/node-tls.js";
import { setNodeStatus, type LabNodeRow } from "../src/labs/nodes.js";
import { labNodeRoutes } from "../src/modules/labs/nodes.js";

/**
 * Lab nodes in the private network (ADR 0213, addendum: TLS as for the database and Redis, no
 * tunnel). A node joins through the portal's door with
 * its address and the certificate of its dispatch server; the API pins it and connects only with
 * exactly that certificate. The agent trusts only the lab CA for the door. Certificates are made
 * with openssl, as the lab node's deploy/node.sh and deploy/update.sh make them. The agent's side of
 * the door (it trusts only the lab CA) is tested in the lab node's repository (ADR 0497).
 */

const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
// A space in the folder's name on purpose: the paths go through bash, so they are quoted (q).
const dir = mkdtempSync(join(tmpdir(), "lab door-")).replace(/\\/g, "/");
/** A path for bash, in single quotes. */
const q = (path: string) => `'${path.replace(/'/g, `'\\''`)}'`;
/** A PEM with LF line ends: OpenSSL on Windows writes CRLF, the API stores LF. */
const lf = (pem: string) => pem.replace(/\r\n/g, "\n");
let n = 0;
// Git Bash would make -subj "/CN=…" a Windows path; drive-letter paths need no conversion.
function openssl(args: string): void {
  const r = spawnSync(bash, ["-c", `openssl ${args}`], {
    encoding: "utf8",
    env: { ...process.env, MSYS_NO_PATHCONV: "1" },
  });
  if (r.status !== 0) throw new Error(`openssl ${args}: ${r.stderr}`);
}
/** A node's dispatch certificate as the lab node's deploy/node.sh makes it: self-signed, EC P-256, an IP SAN, not a CA. */
function nodeCert(ip: string, extra = "", eku = "serverAuth,clientAuth"): { cert: string; key: string } {
  const f = `${dir}/node-${++n}`;
  openssl(
    `req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 30 -subj "/CN=${ip}" -addext "subjectAltName=IP:${ip}" ` +
      `${extra || '-addext "basicConstraints=critical,CA:FALSE" -addext "keyUsage=critical,digitalSignature"'} -addext "extendedKeyUsage=${eku}" -keyout ${q(`${f}.key`)} -out ${q(`${f}.crt`)}`,
  );
  return { cert: readFileSync(`${f}.crt`, "utf8"), key: readFileSync(`${f}.key`, "utf8") };
}
/** The lab CA and a door certificate it signed for an IP, as deploy/update.sh lab_ca makes them. */
function labCa(ip: string): { ca: string; cert: string; key: string } {
  const f = `${dir}/ca-${++n}`;
  openssl(
    `req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 30 -subj "/CN=Academy lab CA (test)" -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign" -keyout ${q(`${f}-ca.key`)} -out ${q(`${f}-ca.crt`)}`,
  );
  openssl(
    `req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj "/CN=${ip}" -keyout ${q(`${f}-door.key`)} -out ${q(`${f}-door.csr`)}`,
  );
  writeFileSync(
    `${f}-door.ext`,
    `subjectAltName=IP:${ip}\nextendedKeyUsage=serverAuth\nkeyUsage=critical,digitalSignature\nbasicConstraints=critical,CA:FALSE\n`,
  );
  openssl(
    `x509 -req -in ${q(`${f}-door.csr`)} -CA ${q(`${f}-ca.crt`)} -CAkey ${q(`${f}-ca.key`)} -set_serial 0x${randomBytes(8).toString("hex")} -days 30 -extfile ${q(`${f}-door.ext`)} -out ${q(`${f}-door.crt`)}`,
  );
  return {
    ca: readFileSync(`${f}-ca.crt`, "utf8"),
    cert: readFileSync(`${f}-door.crt`, "utf8"),
    key: readFileSync(`${f}-door.key`, "utf8"),
  };
}
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return err instanceof JoinError ? err.code : String(err);
  }
  return "ok";
};

describe("a lab node's dispatch certificate, before it is pinned", () => {
  it("takes one certificate for exactly the node's private address, and nothing else", () => {
    const good = nodeCert("10.20.30.30");
    expect(checkDispatchCert(good.cert, "10.20.30.30")).toBe(`${lf(good.cert).trim()}\n`);
    // Stored with LF whatever the node sent: OpenSSL on Windows writes CRLF, so both are checked everywhere.
    const crlf = lf(good.cert).replace(/\n/g, "\r\n");
    expect(checkDispatchCert(crlf, "10.20.30.30")).toBe(`${lf(good.cert).trim()}\n`);
    expect(code(() => checkDispatchCert(good.cert, "10.20.30.31"))).toBe("join_bad_request");
    expect(code(() => checkDispatchCert(`${good.cert}${good.key}`, "10.20.30.30"))).toBe("join_bad_request");
    expect(code(() => checkDispatchCert(`${good.cert}${nodeCert("10.20.30.30").cert}`, "10.20.30.30"))).toBe(
      "join_bad_request",
    );
    expect(
      code(() => checkDispatchCert("-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n", "10.20.30.30")),
    ).toBe("join_bad_request");
    // A CA as OpenSSL counts one (CA:TRUE and keyCertSign): never pinned as a node's certificate.
    const ca = nodeCert(
      "10.20.30.30",
      '-addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,digitalSignature"',
    );
    expect(code(() => checkDispatchCert(ca.cert, "10.20.30.30"))).toBe("join_bad_request");
  });

  it("knows a private IPv4 address", () => {
    for (const a of ["10.20.30.30", "172.16.0.5", "172.31.255.1", "192.168.1.20"])
      expect(isPrivateIpv4(a), a).toBe(true);
    for (const a of ["8.8.8.8", "172.32.0.1", "10.0.0.0", "10.0.0.255", "10.0.0.256", "localhost", "10.0.0.1;rm"])
      expect(isPrivateIpv4(a), a).toBe(false);
  });

  it("reads the door's CA once, and opens no door with a file that isn't a CA alone", () => {
    const { ca, cert, key } = labCa("10.20.30.10");
    const write = (name: string, text: string) => (writeFileSync(`${dir}/${name}`, text), `${dir}/${name}`);
    const errors: unknown[] = [];
    const log = { error: (obj: unknown) => errors.push(obj) };
    expect(labDoorOf({ url: "https://10.20.30.10:4443", caFile: write("ca.crt", ca) }, log)).toEqual({
      url: "https://10.20.30.10:4443",
      ca: `${lf(ca).trim()}\n`,
      caFile: `${dir}/ca.crt`,
    });
    expect(labDoorOf({ url: "https://10.20.30.10:4443", caFile: write("door.crt", cert) }, log)).toBeNull();
    expect(
      labDoorOf({ url: "https://10.20.30.10:4443", caFile: write("with-key.crt", `${ca}${key}`) }, log),
    ).toBeNull();
    expect(labDoorOf({ url: "https://10.20.30.10:4443", caFile: `${dir}/none.crt` }, log)).toBeNull();
    expect(errors).toHaveLength(3);
  });
});

describe("the API's connection to a node: the pinned certificate only", () => {
  const serve = (cert: { cert: string; key: string }) =>
    new Promise<{ port: number; close: () => void }>((resolve) => {
      const server = createServer({ cert: cert.cert, key: cert.key, minVersion: "TLSv1.3" }, (req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ path: req.url, ticket: req.headers["x-lab-ticket"] ?? null }));
      });
      server.listen(0, "127.0.0.1", () =>
        resolve({ port: (server.address() as AddressInfo).port, close: () => server.close() }),
      );
    });

  it("talks to the node that shows exactly its pinned certificate, and to no other", async () => {
    const mine = nodeCert("127.0.0.1");
    const other = nodeCert("127.0.0.1");
    const server = await serve(mine);
    try {
      const node = { name: "lab-1", address: `https://127.0.0.1:${server.port}`, dispatchCert: mine.cert };
      const res = await nodeFetch(node, "/v1/sessions", { method: "GET", headers: {} });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ path: "/v1/sessions" });
      // Another certificate for the same address: refused, before anything is sent.
      await expect(
        nodeFetch({ ...node, dispatchCert: other.cert }, "/v1/sessions", { method: "GET", headers: {} }),
      ).rejects.toThrow();
      // An https node without a pinned certificate is never connected to.
      expect(() => nodeTls({ ...node, dispatchCert: null })).toThrow(/no pinned certificate/);
      // Over plain HTTP (the loopback, the tunnel) nothing is pinned.
      expect(nodeTls({ name: "local", address: "http://127.0.0.1:7071", dispatchCert: null })).toBeNull();
    } finally {
      server.close();
    }
  });
});

describe("joining through the door", () => {
  let ctx: TestContext;
  const lab = labCa("10.20.30.10");
  const door = { url: "https://10.20.30.10:4443", ca: lab.ca };
  let app: ReturnType<typeof Fastify>;
  beforeAll(async () => {
    ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0 } }, { nodes: true });
    // What the admin console makes for the sandbox report (ADR 0451; its migration 0012 and db.ts
    // platformColumns): the portal never makes it. Here, without the console, as it would.
    await ctx.services.sql.unsafe(`alter table lab_nodes add column if not exists sandbox jsonb;`);
    app = Fastify();
    await app.register(labNodeRoutes, { sql: ctx.services.sql, door });
  });
  // Every node joined here, removed at the end: a joined node of the shared pool with a private
  // address counts as a remote node for 30 s after its heartbeat, and the next file in this worker
  // (lab-time.test.ts) would find one up that runs none of its images.
  const joined: string[] = [];
  afterAll(async () => {
    for (const name of joined) await setNodeStatus(ctx.services.sql, name, "removed");
    await app.close();
    await ctx.close();
  });
  const unique = (p: string) => {
    const name = `${p}-${Math.random().toString(36).slice(2, 8)}`;
    joined.push(name);
    return name;
  };
  async function joinToken(name: string): Promise<string> {
    const token = `lj_${randomBytes(32).toString("base64url")}`;
    await ctx.services
      .sql`insert into lab_node_joins (name, class, token_hash, expires_at) values (${name}, 'standard', ${hashNodeToken(token)}, now() + interval '1 day')`;
    return token;
  }
  const octet = () => 20 + Math.floor(Math.random() * 200);

  it("pins the node's certificate, hands it the door and the lab CA, and keeps the tunnel shut", async () => {
    const name = unique("lab");
    const ip = `10.10.${octet()}.${octet()}`;
    const { cert } = nodeCert(ip);
    const token = await joinToken(name);
    const join = (payload: object, t = token) =>
      app.inject({ method: "POST", url: "/v1/lab-nodes/join", headers: bearer(t), payload });

    // Wrong address for its certificate, a public address: 400; the token stays good.
    // Another address than the certificate's, never the same by chance (ADR 0518).
    const wrong = ip === "10.10.0.1" ? "10.10.0.2" : "10.10.0.1";
    expect((await join({ address: wrong, dispatchCert: cert })).statusCode).toBe(400);
    expect((await join({ address: "8.8.8.8", dispatchCert: cert })).statusCode).toBe(400);
    // No tunnel here: a WireGuard join is refused.
    expect((await join({ wgPublicKey: randomBytes(32).toString("base64") })).statusCode).toBe(503);

    const res = await join({ address: ip, dispatchCert: cert });
    expect(res.statusCode, res.body).toBe(200);
    const answer = res.json() as { node: string; token: string; door: Record<string, string>; tunnel?: unknown };
    expect(answer.node).toBe(name);
    expect(answer.token).toMatch(/^ln_/);
    expect(answer.tunnel).toBeUndefined();
    expect(answer.door).toEqual({ apiUrl: door.url, ca: lab.ca, listen: `${ip}:7071` });
    const [row] = await ctx.services.sql<LabNodeRow[]>`select * from lab_nodes where name = ${name}`;
    expect(row!.address).toBe(`https://${ip}:7071`);
    expect(row!.dispatchCert).toBe(`${lf(cert).trim()}\n`);
    expect(row!.wgPublicKey).toBeNull();
    expect(row!.tunnelIp).toBe(ip);

    // The token is used up; another node can't take the address; the name can't join twice.
    expect((await join({ address: ip, dispatchCert: cert })).statusCode).toBe(401);
    const other = await join({ address: ip, dispatchCert: nodeCert(ip).cert }, await joinToken(unique("lab")));
    expect(other.statusCode).toBe(409);
    // Another address than ip, never the same by chance (ADR 0518).
    const elsewhere = "10.10.0.3";
    expect(
      (await join({ address: elsewhere, dispatchCert: nodeCert(elsewhere).cert }, await joinToken(name))).statusCode,
    ).toBe(409);
  });

  it("drops a removed node's certificate (revoking), and a new join pins a new one (renewing)", async () => {
    const name = unique("lab");
    const ip = `10.11.${octet()}.${octet()}`;
    const first = nodeCert(ip);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/lab-nodes/join",
          headers: bearer(await joinToken(name)),
          payload: { address: ip, dispatchCert: first.cert },
        })
      ).statusCode,
    ).toBe(200);
    // Removed by the API's command line, or by the admin console's own SQL: the trigger drops the certificate either way.
    await setNodeStatus(ctx.services.sql, name, "removed");
    let [row] = await ctx.services.sql<LabNodeRow[]>`select * from lab_nodes where name = ${name}`;
    expect(row!.dispatchCert).toBeNull();
    await ctx.services.sql`update lab_nodes set status = 'active', dispatch_cert = ${first.cert} where name = ${name}`;
    await ctx.services.sql`update lab_nodes set status = 'removed' where name = ${name}`;
    [row] = await ctx.services.sql<LabNodeRow[]>`select * from lab_nodes where name = ${name}`;
    expect(row!.dispatchCert).toBeNull();
    const second = nodeCert(ip);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/lab-nodes/join",
          headers: bearer(await joinToken(name)),
          payload: { address: ip, dispatchCert: second.cert },
        })
      ).statusCode,
    ).toBe(200);
    [row] = await ctx.services.sql<LabNodeRow[]>`select * from lab_nodes where name = ${name}`;
    expect(row!.dispatchCert).toBe(`${lf(second.cert).trim()}\n`);
    expect(row!.status).toBe("active");
  });

  it("takes a joined node's heartbeat with its node token", async () => {
    const name = unique("lab");
    const ip = `10.12.${octet()}.${octet()}`;
    const joined = (
      await app.inject({
        method: "POST",
        url: "/v1/lab-nodes/join",
        headers: bearer(await joinToken(name)),
        payload: { address: ip, dispatchCert: nodeCert(ip).cert },
      })
    ).json() as { token: string };
    const via: Transport = async (method, path, body) => {
      const res = await app.inject({ method, url: path, headers: bearer(joined.token), payload: body as object });
      return { status: res.statusCode, body: res.body ? res.json() : null };
    };
    const beat = await new NodeClient(via).heartbeat({
      version: "test",
      languages: ["python"],
      capacity: { cpus: 2, memTotalMb: 4000, memFreeMb: 3000, load1: 0, running: 0, slots: 2 },
    });
    expect(beat.node).toBe(name);
  });

  it("keeps the sandbox a node reports, without what an older agent sends more (ADR 0451)", async () => {
    const name = unique("lab");
    const ip = `10.13.${octet()}.${octet()}`;
    const joined = (
      await app.inject({
        method: "POST",
        url: "/v1/lab-nodes/join",
        headers: bearer(await joinToken(name)),
        payload: { address: ip, dispatchCert: nodeCert(ip).cert },
      })
    ).json() as { token: string };
    const via: Transport = async (method, path, body) => {
      const res = await app.inject({ method, url: path, headers: bearer(joined.token), payload: body as object });
      return { status: res.statusCode, body: res.body ? res.json() : null };
    };
    const client = new NodeClient(via);
    const capacity = { cpus: 2, memTotalMb: 4000, memFreeMb: 3000, load1: 0, running: 0, slots: 2 };
    const sandbox = {
      runtime: "container" as const,
      gvisor: "20261109.0",
      storage: { dir: "/data/var/lib/docker", totalMb: 1000, freeMb: 600, usedMb: 300 },
    };
    // A heartbeat without its sandbox writes none.
    await client.heartbeat({ version: "t", languages: [], capacity });
    let [row] = await ctx.services.sql<LabNodeRow[]>`select * from lab_nodes where name = ${name}`;
    expect(row!.sandbox).toBeNull();
    await client.heartbeat({ version: "t", languages: [], capacity, sandbox });
    [row] = await ctx.services.sql<LabNodeRow[]>`select * from lab_nodes where name = ${name}`;
    expect(row!.sandbox).toEqual(sandbox);
    // An older agent still sends its images by digest: not kept.
    const old = await app.inject({
      method: "POST",
      url: "/v1/lab-nodes/heartbeat",
      headers: bearer(joined.token),
      payload: {
        version: "t",
        languages: [],
        capacity,
        sandbox: {
          runtime: "process",
          gvisor: null,
          images: [{ language: "python", digest: `sha256:${"a".repeat(64)}` }],
        },
      },
    });
    expect(old.statusCode, old.body).toBe(200);
    [row] = await ctx.services.sql<LabNodeRow[]>`select * from lab_nodes where name = ${name}`;
    expect(row!.sandbox).toEqual({ runtime: "process", gvisor: null });
  });

  it("keeps nodes running before the console made the sandbox column (ADR 0451)", async () => {
    const bare = Fastify();
    await bare.register(labNodeRoutes, {
      sql: ctx.services.sql,
      door,
      schemaOf: async () => ({ columns: false }),
    });
    try {
      const name = unique("lab");
      const ip = `10.14.${octet()}.${octet()}`;
      const joined = (
        await bare.inject({
          method: "POST",
          url: "/v1/lab-nodes/join",
          headers: bearer(await joinToken(name)),
          payload: { address: ip, dispatchCert: nodeCert(ip).cert },
        })
      ).json() as { token: string };
      const via: Transport = async (method, path, body) => {
        const res = await bare.inject({ method, url: path, headers: bearer(joined.token), payload: body as object });
        return { status: res.statusCode, body: res.body ? res.json() : null };
      };
      const client = new NodeClient(via);
      const beat = await client.heartbeat({
        version: "t",
        languages: [],
        capacity: { cpus: 2, memTotalMb: 4000, memFreeMb: 3000, load1: 0, running: 0, slots: 2 },
        sandbox: { runtime: "process", gvisor: null },
      });
      expect(beat.node).toBe(name);
      const [row] = await ctx.services.sql<LabNodeRow[]>`select * from lab_nodes where name = ${name}`;
      expect(row!.sandbox).toBeNull();
      expect(row!.lastSeenAt).not.toBeNull();
    } finally {
      await bare.close();
    }
  });
});
