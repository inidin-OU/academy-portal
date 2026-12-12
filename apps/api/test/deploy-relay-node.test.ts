import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { shellText, uiSource } from "./shell-text.js";

/**
 * The live relay node with the database on a machine of its own (deploy/update.sh relay_node, ADR 0334,
 * 0428): its role comes from deploy/db/setup.sh, its rights from deploy/db/grants.sql, install.sh writes
 * /etc/academy/relay.env from db's client.env, and the deploy only sets up the unit, the site and the
 * check, never asking for a superuser. Run in bash with stand-ins for systemctl, nginx and psql.
 */

const update = shellText(new URL("../../../", import.meta.url), "deploy/update.sh");
const fn = (name: string) => {
  const m = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, "m").exec(update);
  if (!m) throw new Error(`${name} not in update.sh`);
  return m[0];
};
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const posix = (p: string) => p.replace(/\\/g, "/");
const unix = (p: string) => posix(p).replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);

function setUp(databaseUrl: string, relayEnv?: string, keygen = "k") {
  const dir = posix(mkdtempSync(join(tmpdir(), "relay-node-")));
  mkdirSync(`${dir}/release/apps/relay/dist`, { recursive: true });
  mkdirSync(`${dir}/release/deploy`, { recursive: true });
  writeFileSync(`${dir}/release/apps/relay/dist/main.js`, "// the relay\n");
  writeFileSync(
    `${dir}/release/deploy/academy-relay.service`,
    "[Service]\nExecStart=/usr/bin/node /opt/academy/apps/relay/dist/main.js\n",
  );
  writeFileSync(`${dir}/api.env`, `DATABASE_URL=${databaseUrl}\nREGION=EU_CENTRAL\n`);
  if (relayEnv !== undefined) writeFileSync(`${dir}/relay.env`, relayEnv);
  const d = unix(dir);
  const script = [
    uiSource(new URL("../../../", import.meta.url)),
    fn("relay_node"),
    /^setting\(\) \{.*\}$/m.exec(update)![0],
    `log() { echo "== $*"; }`,
    `base_host() { echo academy.example.test; }`,
    `postgres_container() { echo ""; }`,
    `id() { return 0; }`,
    `psql() { :; }`,
    // relay_node sends its output to /dev/null: the call is told on stderr.
    `superuser_psql() { cat >/dev/null; echo "superuser_psql $*" >&2; }`,
    `node() { echo "RELAY_NODE_KEY=${keygen}"; }`,
    `systemctl() { echo "systemctl $*"; }`,
    `nginx() { :; }`,
    `nginx_site() { echo "nginx_site $2"; }`,
    `relay_site_port() { :; }`,
    `relay_port() { echo 4180; }`,
    `relay_status() { echo "relay_status $*"; }`,
    `env_file=${d}/api.env ACADEMY_RELAY_CONF=${d}/relay.env ACADEMY_RELAY_UNIT=${d}/academy-relay.service`,
    `relay_node ${d}/release`,
    `echo "rc=$?"`,
  ].join("\n");
  const r = spawnSync(bash, ["-c", script], { encoding: "utf8" });
  return {
    relayEnv: existsSync(`${dir}/relay.env`) ? readFileSync(`${dir}/relay.env`, "utf8") : "",
    out: `${r.stdout}${r.stderr}`,
    unit: existsSync(`${dir}/academy-relay.service`) ? readFileSync(`${dir}/academy-relay.service`, "utf8") : "",
  };
}

const remoteDb = "postgres://academy_portal:pw@10.20.30.20:5432/academy?sslmode=verify-full";
const relayEnv = [
  "RELAY_NODE_NAME=main",
  "RELAY_REGION=eu-central",
  "RELAY_PUBLIC_URL=wss://relay.academy.example.test",
  "RELAY_NODE_KEY=k",
  "RELAY_DATABASE_URL=postgres://academy_relay:pw@10.20.30.20:5432/academy",
  "RELAY_DATABASE_SSL_CA_FILE=/etc/academy/db-ca.crt",
  "RELAY_HOST=127.0.0.1",
  "RELAY_PORT=4180",
  "",
].join("\n");

describe("the relay node with the database elsewhere (relay_node)", { timeout: 60_000 }, () => {
  it("sets up the unit, the site and the check from relay.env, and never asks for a superuser", () => {
    const r = setUp(remoteDb, relayEnv);
    expect(r.out).toContain("rc=0");
    expect(r.out).toContain("its role comes from deploy/db/setup.sh, its rights from deploy/db/grants.sql");
    expect(r.out).not.toContain("superuser_psql");
    expect(r.out).toContain("systemctl enable --quiet academy-relay");
    expect(r.out).toContain("systemctl restart academy-relay");
    expect(r.out).toContain("nginx_site relay.academy.example.test");
    expect(r.out).toContain("relay_status 4180 relay.academy.example.test");
    expect(r.unit).toMatch(/ExecStart=\S*node \S*\/release\/apps\/relay\/dist\/main\.js/);
  });

  it("replaces a node key from before the post-quantum keys once, and keeps a hybrid one (ADR 0610)", () => {
    const r = setUp(remoteDb, relayEnv, "v2.newx.newk");
    expect(r.out).toContain("its key is now the post-quantum hybrid");
    expect(r.relayEnv).toContain("RELAY_NODE_KEY=v2.newx.newk\n");
    expect(r.relayEnv).not.toContain("RELAY_NODE_KEY=k\n");
    expect(r.relayEnv.replace("RELAY_NODE_KEY=v2.newx.newk", "RELAY_NODE_KEY=k")).toBe(relayEnv);
    const kept = setUp(remoteDb, relayEnv.replace("RELAY_NODE_KEY=k", "RELAY_NODE_KEY=v2.own.key"), "v2.newx.newk");
    expect(kept.out).not.toContain("post-quantum");
    expect(kept.relayEnv).toContain("RELAY_NODE_KEY=v2.own.key\n");
    // keygen without a hybrid key: the old line stays and the deploy says why the node gets no sessions.
    const failed = setUp(remoteDb, relayEnv, "k2");
    expect(failed.out).toContain("!! relay node: no post-quantum key could be made");
    expect(failed.relayEnv).toBe(relayEnv);
  });

  it("waits for relay.env, and takes none whose database is on this machine", () => {
    for (const env of [undefined, relayEnv.replace("10.20.30.20:5432", "127.0.0.1:5432")]) {
      const r = setUp(remoteDb, env);
      expect(r.out).toContain("the database isn't on this server; its role comes from deploy/db/setup.sh (install.sh)");
      expect(r.out).not.toContain("superuser_psql");
      expect(r.out).not.toContain("systemctl");
      expect(r.unit).toBe("");
    }
  });

  it("with the database on this machine still makes the role and sets its rights as before", () => {
    const r = setUp("postgres://academy_portal:pw@127.0.0.1:5432/academy");
    expect(r.out).toContain("rc=0");
    expect(r.out.match(/superuser_psql/g)?.length).toBe(2);
    expect(r.out).toContain("systemctl restart academy-relay");
  });
});
