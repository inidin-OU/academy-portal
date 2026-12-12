import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { shellText } from "./shell-text.js";

/**
 * deploy/db/setup.sh (ADR 0444: the database server is a provision): the
 * portal sets up its own database part over the network with the admin access, which is kept nowhere.
 * Run in bash with a stand-in for psql that records its arguments, its environment and the SQL.
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const posix = (p: string) => p.replace(/\\/g, "/");
const sh = (p: string) => posix(p).replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
const ADMIN = "AdminSecret123456789";

function setUp() {
  const dir = mkdtempSync(join(tmpdir(), "db-setup-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  // psql: each call appends its arguments, PGPASSWORD and its SQL to a log; answers what setup.sh asks.
  writeFileSync(
    join(bin, "psql"),
    [
      "#!/usr/bin/env bash",
      `log=${sh(join(dir, "psql.log"))}`,
      "sql=$(cat)",
      'printf "ARGS %s\\nPW %s\\nUSER %s\\nHOST %s\\nSQL %s\\n--\\n" "$*" "$PGPASSWORD" "$PGUSER" "$PGHOST" "$sql" >> "$log"',
      'case $sql in *"from pg_database"*) [ -f "' + sh(join(dir, "db-exists")) + '" ] && echo 1 || echo 0 ;; esac',
      // The admin console's schema platform and its two roles (it is installed first, ADR 0449).
      'case $sql in *"nspname = \'platform\'"*) [ -f "' +
        sh(join(dir, "console")) +
        '" ] && echo 1:2 || echo 0:0 ;; esac',
      "exit 0",
    ].join("\n"),
    { mode: 0o755 },
  );
  const config = join(dir, "etc");
  // The console installed before: the database, its schema and roles are there.
  writeFileSync(join(dir, "db-exists"), "");
  writeFileSync(join(dir, "console"), "");
  const run = (env: Record<string, string> = {}) => {
    writeFileSync(join(dir, "admin-password"), `${ADMIN}\n`);
    return spawnSync(bash, [`${root}deploy/db/setup.sh`], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${sh(bin)}:${process.env.PATH}`,
        ACADEMY_DB_SETUP_NOT_ROOT: "test",
        DB_HOST: "10.20.30.20",
        DB_ADMIN_PASSWORD_FILE: sh(join(dir, "admin-password")),
        CONFIG_DIR: sh(config),
        API_ENV_FILE: sh(join(dir, "api.env")),
        RELAY_ENV_FILE: sh(join(dir, "relay.env")),
        ...env,
      },
      input: "",
    });
  };
  const files = () => readdirSync(config).map((f) => [f, readFileSync(join(config, f), "utf8")] as const);
  return { dir, config, run, files, log: () => readFileSync(join(dir, "psql.log"), "utf8") };
}

// Each test starts bash with stand-ins: on Windows under a whole run more than the local 15 s.
describe("deploy/db/setup.sh", { timeout: 60_000 }, () => {
  it("sets up the roles over the network with the admin access, which stays out of every argument and file", () => {
    const t = setUp();
    const r = t.run();
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    const log = t.log();
    // The admin's password only in psql's environment, never among its arguments, never in a file here.
    for (const line of log.split("\n").filter((l) => l.startsWith("ARGS "))) expect(line).not.toContain(ADMIN);
    expect(log).toContain(`PW ${ADMIN}`);
    expect(log).toContain("USER postgres");
    expect(log).toContain("HOST 10.20.30.20");
    for (const [name, text] of t.files()) expect(text, name).not.toContain(ADMIN);
    expect(r.stdout).not.toContain(ADMIN);
    // The database is the console's (ADR 0449): none made here; the three role files applied with
    // their placeholders filled, the console's reader and writer roles granted to the portal's.
    expect(log).not.toContain("create database");
    expect(log).toContain('grant academy_platform_reader, academy_platform_writer to "academy_portal", academy_app');
    expect(log).toMatch(/create role "academy_portal" login nosuperuser/);
    expect(log).toMatch(/create role "academy_relay" login/);
    expect(log).not.toMatch(/academy_monitor/);
    expect(log).not.toMatch(/\{\{[a-z_]+\}\}/);
    // The addresses for the settings, root only.
    const env = readFileSync(join(t.config, "database.env"), "utf8");
    expect(env).toMatch(
      /^DATABASE_URL=postgres:\/\/academy_portal:[A-Za-z0-9]{32}@10\.20\.30\.20:5432\/academy\?sslmode=verify-full$/m,
    );
    expect(env).toMatch(/^RELAY_DATABASE_URL=postgres:\/\/academy_relay:[A-Za-z0-9]{32}@/m);
    // No monitor role any more: the console reads the ops_* views with its core role (its ADR 0001).
    expect(env).not.toContain("MONITOR_DATABASE_URL");
    if (process.platform !== "win32") expect(statSync(join(t.config, "database.env")).mode & 0o777).toBe(0o600);
    expect(r.stdout).toContain("delete");
  });

  it("keeps the roles' passwords on a second run", () => {
    const t = setUp();
    t.run();
    const first = readFileSync(join(t.config, "database.env"), "utf8")
      .split("\n")
      .filter((l) => l.includes("URL="));
    const r = t.run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("database academy: there, with the admin console's schema platform");
    expect(
      readFileSync(join(t.config, "database.env"), "utf8")
        .split("\n")
        .filter((l) => l.includes("URL=")),
    ).toEqual(first);
  }, 60_000);

  it("keeps the password a running portal's settings have, when db-roles.env doesn't name it", () => {
    const t = setUp();
    const api = "OldPortalPassword1234567890abcd";
    writeFileSync(
      join(t.dir, "api.env"),
      `JWT_SECRET=x\nDATABASE_URL=postgres://academy_portal:${api}@10.20.30.20:5432/academy?sslmode=verify-full\n`,
    );
    const r = t.run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("kept the passwords the settings already had: academy_portal");
    expect(t.log()).toContain(`password '${api}'`);
    expect(readFileSync(join(t.config, "db-roles.env"), "utf8")).toContain(`academy_portal=${api}`);
    // Nothing to change in the API's settings: they have it.
    expect(r.stdout).not.toContain("has the password the database has now");
    expect(readFileSync(join(t.dir, "api.env"), "utf8")).toContain(
      `academy_portal:${api}@10.20.30.20:5432/academy?sslmode=verify-full`,
    );
  }, 60_000);

  it("gives the API's and the relay's settings the password the database got, host and TLS as they were", () => {
    const t = setUp();
    t.run();
    const roles = readFileSync(join(t.config, "db-roles.env"), "utf8");
    const portal = /^academy_portal=(.+)$/m.exec(roles)![1]!;
    const relay = /^academy_relay=(.+)$/m.exec(roles)![1]!;
    writeFileSync(
      join(t.dir, "api.env"),
      "A=1\nDATABASE_URL=postgres://academy_portal:StaleStaleStale123456789012@10.20.30.20:5432/academy?sslmode=verify-full\nZ=2\n",
    );
    writeFileSync(
      join(t.dir, "relay.env"),
      "RELAY_DATABASE_URL=postgres://academy_relay:StaleRelayStale123456789012@127.0.0.1:5432/academy\n",
    );
    const r = t.run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("DATABASE_URL has the password the database has now");
    expect(readFileSync(join(t.dir, "api.env"), "utf8")).toBe(
      `A=1\nDATABASE_URL=postgres://academy_portal:${portal}@10.20.30.20:5432/academy?sslmode=verify-full\nZ=2\n`,
    );
    expect(readFileSync(join(t.dir, "relay.env"), "utf8")).toBe(
      `RELAY_DATABASE_URL=postgres://academy_relay:${relay}@127.0.0.1:5432/academy\n`,
    );
    // A third run changes nothing more.
    const again = t.run();
    expect(again.status).toBe(0);
    expect(again.stdout).not.toContain("has the password the database has now");
  }, 60_000);

  it("stops before any role without the admin console's database, schema and roles (ADR 0449)", () => {
    const t = setUp();
    rmSync(join(t.dir, "console"));
    let r = t.run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("install (or update) the admin console first");
    rmSync(join(t.dir, "db-exists"));
    r = t.run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("install the admin console first");
    expect(t.log()).not.toMatch(/create role|create database/);
  });

  it("takes no admin password from the answers or the environment", () => {
    const t = setUp();
    const r = t.run({ DB_ADMIN_PASSWORD: ADMIN });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("DB_ADMIN_PASSWORD isn't taken");
    expect(existsSync(join(t.dir, "psql.log"))).toBe(false);
  });

  it("gives the relay's rights after the migrations as the portal's own role", () => {
    const grants = readFileSync(`${root}deploy/db/grants.sql`, "utf8");
    expect(grants).toContain("grant select, insert on public.relay_nodes to academy_relay");
    expect(grants).not.toContain("academy_monitor");
    // No role is made there, nothing needs the admin.
    expect(grants).not.toMatch(/create role|alter role/);
    const relay = readFileSync(`${root}deploy/db/relay-role.sql`, "utf8");
    expect(relay).not.toMatch(/on public\.relay_/);
  });

  // Guard: an unclosed dollar quote (`end $;`) broke every update's grants step (ADR 0610).
  it("closes every dollar quote in its SQL files", () => {
    for (const f of readdirSync(`${root}deploy/db`).filter((n) => n.endsWith(".sql"))) {
      const tags = readFileSync(`${root}deploy/db/${f}`, "utf8").match(/\$[A-Za-z_]*\$/g) ?? [];
      const open = new Map<string, number>();
      for (const t of tags) open.set(t, (open.get(t) ?? 0) + 1);
      for (const [t, n] of open) expect(`${f} ${t} ${n % 2}`).toBe(`${f} ${t} 0`);
    }
  });

  it("is what install.sh --db-setup runs", () => {
    const install = shellText(root, "install.sh");
    expect(install).toMatch(/--db-setup\) db_setup=1 ;;/);
    expect(install).toMatch(/bash "\$here\/deploy\/db\/setup\.sh"/);
    // With the same questions as the console's --db-setup, and only those (deploy/db/ask.sh).
    expect(install).toMatch(/db_setup_only\(\) \{\n {2}db_defaults\n {2}db_questions\n/);
    // The same password prompt as the console's and the website's setup.
    expect(readFileSync(`${root}deploy/db/setup.sh`, "utf8")).toContain(
      `read -r -s -p "The admin user's password (hidden, kept nowhere): " admin_password`,
    );
  });
});
