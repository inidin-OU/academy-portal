// CI guard (ADR 0615): the API reaches PostgreSQL 18 over TLS 1.3 with the post-quantum X25519MLKEM768.
/**
 * Runs in the CI against its test database (infra/ci/test-pg.sh), which is set up as the platform's database
 * server is: TLS 1.3 only, `ssl_groups = 'X25519MLKEM768'`. It checks, over the TCP address of
 * TEST_DATABASE_URL with the CA in TEST_DATABASE_TLS_CA:
 *   1. the API's own TLS options to the database (db/tls.ts caTls) negotiate TLS 1.3 with X25519MLKEM768;
 *   2. the server refuses a client that offers only classic groups, and one that stops at TLS 1.2;
 *   3. the API's database client (createSql, sslmode=verify-full with that CA) is on TLS 1.3, at
 *      PostgreSQL 18 or later, with ssl_groups as the database server has it.
 * Exits non-zero with the reason on the first that doesn't hold.
 */
import assert from "node:assert/strict";
import { connect as netConnect } from "node:net";
import { connect as tlsConnect, type ConnectionOptions } from "node:tls";
import { createSql } from "../src/db/client.js";
import { caTls } from "../src/db/tls.js";
import { databaseTlsProblem } from "../src/db/tls-policy.js";

const HYBRID = "X25519MLKEM768";
// PostgreSQL's SSLRequest: length 8, code 1234 5679.
const SSL_REQUEST = Buffer.from([0, 0, 0, 8, 0x04, 0xd2, 0x16, 0x2f]);

/** The outcome of one TLS handshake with the server. */
interface Handshake {
  group?: string;
  protocol?: string | null;
  error?: string;
}

/** Asks for TLS as libpq does (SSLRequest, then the handshake on the same socket) and reports what was agreed. */
function handshake(host: string, port: number, options: ConnectionOptions): Promise<Handshake> {
  return new Promise((resolve) => {
    const raw = netConnect({ host, port }, () => raw.write(SSL_REQUEST));
    raw.once("error", (e) => resolve({ error: e.message }));
    raw.once("data", (answer) => {
      if (answer.toString("latin1", 0, 1) !== "S") return resolve({ error: "the server refused TLS (no S)" });
      const tls = tlsConnect({ ...options, socket: raw });
      tls.once("secureConnect", () => {
        const info = tls.getEphemeralKeyInfo() as { name?: string } | null;
        resolve({ group: info?.name, protocol: tls.getProtocol() });
        tls.destroy();
      });
      tls.once("error", (e) => {
        resolve({ error: e.message });
        raw.destroy();
      });
    });
  });
}

async function main() {
  const url = process.env.TEST_DATABASE_URL;
  const caFile = process.env.TEST_DATABASE_TLS_CA;
  assert.ok(url && caFile, "TEST_DATABASE_URL and TEST_DATABASE_TLS_CA are needed (infra/ci/test-pg.sh)");
  const { hostname: host, port } = new URL(url);
  const own = caTls(caFile, "postgres", host);
  assert.ok(own, "caTls gave no options for the CA file");

  const ours = await handshake(host, Number(port), own);
  assert.equal(ours.error, undefined, `the API's TLS options were refused: ${ours.error}`);
  assert.equal(ours.protocol, "TLSv1.3", `the API's TLS options agreed on ${ours.protocol}`);
  assert.equal(ours.group, HYBRID, `the API's TLS options agreed on ${ours.group}, not ${HYBRID}`);
  console.log(`handshake: ${ours.protocol} with ${ours.group}`);

  const classic = await handshake(host, Number(port), { ...own, ecdhCurve: "X25519:prime256v1" });
  assert.ok(classic.error, `a classic-only client got in (${classic.group}): ssl_groups isn't post-quantum only`);
  const old = await handshake(host, Number(port), { ...own, minVersion: "TLSv1.2", maxVersion: "TLSv1.2" });
  assert.ok(old.error, "a TLS 1.2 client got in: ssl_min_protocol_version isn't TLSv1.3");
  console.log("refused: a classic-only client and a TLS 1.2 client");

  const verified = `${url}${url.includes("?") ? "&" : "?"}sslmode=verify-full`;
  assert.equal(databaseTlsProblem("TEST_DATABASE_URL", verified), undefined);
  const sql = createSql(verified, { max: 1, caFile });
  try {
    const [row] = await sql<{ version: number; ssl: boolean; tls: string; groups: string }[]>`
      select current_setting('server_version_num')::int as version, s.ssl, s.version as tls,
             current_setting('ssl_groups') as groups
        from pg_stat_ssl s where s.pid = pg_backend_pid()`;
    assert.ok(row && row.version >= 180000, `the server is PostgreSQL ${row?.version}, not 18 or later`);
    assert.ok(row.ssl && row.tls === "TLSv1.3", `the API's client is on ${row.ssl ? row.tls : "no TLS"}`);
    assert.equal(row.groups, HYBRID, `the server's ssl_groups is ${row.groups}`);
    console.log(`the API's client: PostgreSQL ${row.version} over ${row.tls}, ssl_groups ${row.groups}`);
  } finally {
    await sql.end();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
