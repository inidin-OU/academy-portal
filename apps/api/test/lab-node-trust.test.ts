/**
 * The rotation of the private network's certificates as a node sees it (ADR 0617, post-quantum stage 2): the lab CAs
 * it fetches with its token (read again from the file, so a rotation needs no restart), and its next dispatch
 * certificate, which the API pins at once while the one before counts for a day more. Certificates are made with
 * openssl as the lab node's agent and deploy/lab-ca.sh make them.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bearer, createTestApp, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { hashNodeToken } from "../src/labs/dispatch-ticket.js";
import { labDoorOf } from "../src/labs/joins.js";
import { nodeTls, pinnedCerts } from "../src/labs/node-tls.js";
import { setNodeStatus, type LabNodeRow } from "../src/labs/nodes.js";
import { labNodeRoutes } from "../src/modules/labs/nodes.js";

const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const dir = mkdtempSync(join(tmpdir(), "lab trust-")).replace(/\\/g, "/");
const q = (path: string) => `'${path.replace(/'/g, `'\\''`)}'`;
const lf = (pem: string) => pem.replace(/\r\n/g, "\n");
let n = 0;

/** One openssl call in bash (Git Bash would make -subj "/CN=…" a Windows path). */
function openssl(args: string): void {
  const r = spawnSync(bash, ["-c", `openssl ${args}`], {
    encoding: "utf8",
    env: { ...process.env, MSYS_NO_PATHCONV: "1" },
  });
  if (r.status !== 0) throw new Error(`openssl ${args}: ${r.stderr}`);
}

/** A self-signed certificate: a node's dispatch certificate for an IP, or (ca) a lab CA. */
function cert(subject: string, ca = false): string {
  const f = `${dir}/c-${++n}`;
  const ext = ca
    ? '-addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign"'
    : `-addext "subjectAltName=IP:${subject}" -addext "basicConstraints=critical,CA:FALSE" -addext "keyUsage=critical,digitalSignature" -addext "extendedKeyUsage=serverAuth,clientAuth"`;
  openssl(
    `req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 90 -subj "/CN=${subject}" ${ext} -keyout ${q(`${f}.key`)} -out ${q(`${f}.crt`)}`,
  );
  return lf(readFileSync(`${f}.crt`, "utf8"));
}

describe("a node's certificates as they rotate", () => {
  let ctx: TestContext;
  let app: ReturnType<typeof Fastify>;
  const caFile = `${dir}/lab-ca.crt`;
  const first = cert("Academy lab CA (test)", true);
  const joined: string[] = [];
  beforeAll(async () => {
    writeFileSync(caFile, first);
    ctx = await createTestApp({ labs: { ...loadConfig().labs, workers: 0 } }, { nodes: true });
    const door = labDoorOf({ url: "https://10.20.30.10:4443", caFile }, { error: () => undefined });
    app = Fastify();
    await app.register(labNodeRoutes, { sql: ctx.services.sql, door });
  });
  afterAll(async () => {
    for (const name of joined) await setNodeStatus(ctx.services.sql, name, "removed");
    await app.close();
    await ctx.close();
  });

  /** A node joined through the door: its name, address, token and pinned certificate. */
  async function joinedNode() {
    const name = `trust-${randomBytes(4).toString("hex")}`;
    joined.push(name);
    const ip = `10.21.${20 + Math.floor(Math.random() * 200)}.${20 + Math.floor(Math.random() * 200)}`;
    const token = `lj_${randomBytes(32).toString("base64url")}`;
    await ctx.services
      .sql`insert into lab_node_joins (name, class, token_hash, expires_at) values (${name}, 'standard', ${hashNodeToken(token)}, now() + interval '1 day')`;
    const pinned = cert(ip);
    const res = await app.inject({
      method: "POST",
      url: "/v1/lab-nodes/join",
      headers: bearer(token),
      payload: { address: ip, dispatchCert: pinned },
    });
    expect(res.statusCode, res.body).toBe(200);
    return { name, ip, token: (res.json() as { token: string }).token, pinned };
  }
  const row = async (name: string) =>
    (await ctx.services.sql<LabNodeRow[]>`select * from lab_nodes where name = ${name}`)[0]!;

  it("hands a node the lab CAs with its token only, read again once the file changed", async () => {
    const node = await joinedNode();
    expect((await app.inject({ method: "GET", url: "/v1/lab-nodes/trust" })).statusCode).toBe(401);
    let res = await app.inject({ method: "GET", url: "/v1/lab-nodes/trust", headers: bearer(node.token) });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ ca: `${first.trim()}\n` });
    // The rotation's next CA joins the file: the next call has both, without a restart.
    const next = cert("Academy lab CA (next)", true);
    writeFileSync(caFile, `${first}${next}`);
    res = await app.inject({ method: "GET", url: "/v1/lab-nodes/trust", headers: bearer(node.token) });
    expect((res.json() as { ca: string }).ca.match(/BEGIN CERTIFICATE/g)).toHaveLength(2);
    // A file that went wrong (a key in it): the CAs read before, never the key.
    writeFileSync(caFile, `${first}-----BEGIN PRIVATE KEY-----\nAA\n-----END PRIVATE KEY-----\n`);
    res = await app.inject({ method: "GET", url: "/v1/lab-nodes/trust", headers: bearer(node.token) });
    expect((res.json() as { ca: string }).ca).not.toContain("PRIVATE KEY");
    writeFileSync(caFile, first);
  });

  it("pins a node's next dispatch certificate, and trusts the one before for a day", async () => {
    const node = await joinedNode();
    const post = (body: object, token = node.token) =>
      app.inject({ method: "POST", url: "/v1/lab-nodes/dispatch-cert", headers: bearer(token), payload: body });
    const next = cert(node.ip);
    expect((await post({ cert: next }, "ln_nope")).statusCode).toBe(401);
    // For another address, or a CA: refused, the pin stays.
    expect((await post({ cert: cert("10.99.99.99") })).statusCode).toBe(400);
    expect((await post({ cert: cert("Academy lab CA (other)", true) })).statusCode).toBe(400);
    expect((await row(node.name)).dispatchCert).toBe(`${node.pinned.trim()}\n`);

    expect((await post({ cert: next })).statusCode).toBe(204);
    let r = await row(node.name);
    expect(r.dispatchCert).toBe(`${next.trim()}\n`);
    expect(r.dispatchCertPrevious).toBe(`${node.pinned.trim()}\n`);
    expect(pinnedCerts(r)).toHaveLength(2);
    expect(nodeTls(r)!.ca.match(/BEGIN CERTIFICATE/g)).toHaveLength(2);
    // After its day only the new one counts.
    expect(pinnedCerts(r, new Date(Date.now() + 25 * 3600_000))).toEqual([r.dispatchCert]);
    // The same one again changes nothing (an agent that asks again after a restart).
    expect((await post({ cert: next })).statusCode).toBe(204);
    expect((await row(node.name)).dispatchCertPrevious).toBe(`${node.pinned.trim()}\n`);

    // Removed: both go.
    await setNodeStatus(ctx.services.sql, node.name, "removed");
    r = await row(node.name);
    expect(r.dispatchCert).toBeNull();
    expect(r.dispatchCertPrevious).toBeNull();
  });
});
