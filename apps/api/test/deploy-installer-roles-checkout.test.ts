// install.sh installing the portal from its checkout (ADR 0444): the roles it takes, the order of its steps, the
// settings and units it writes, the relay and the firewall tool. One part of the installer tests (see
// deploy-installer-roles.test.ts).
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { shellText } from "./shell-text.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";

/**
 * install.sh's functions without its main, beside the files it sources (deploy/answers.sh, keys.sh, edge-tls.sh,
 * host-probe/log-retention.sh).
 */
function installFunctions(script: string) {
  const dir = mkdtempSync(join(tmpdir(), "academy-install-"));
  mkdirSync(join(dir, "deploy", "host-probe"), { recursive: true });
  for (const f of ["answers.sh", "keys.sh", "edge-tls.sh", "ui.sh", "host-probe/log-retention.sh"])
    copyFileSync(`${root}deploy/${f}`, join(dir, "deploy", f));
  const file = join(dir, "install-functions.sh");
  writeFileSync(file, script.replace(/^main "\$@"\n?$/m, ""));
  return file;
}

describe("install.sh: the portal from its checkout (ADR 0444)", () => {
  const script = shellText(root, "install.sh");
  const body = (name: string) => {
    const start = script.indexOf(`\n${name}() {`);
    return script.slice(start, script.indexOf("\n}\n", start + 1));
  };
  const file = installFunctions(script);
  const roles = (value: string) =>
    spawnSync(bash, ["-c", '. "$0"; ROLES="$1"; ask_roles; echo "roles=$ROLES"', file.split("\\").join("/"), value], {
      encoding: "utf8",
      input: "",
    });

  it("installs only the portal or a media server: the console, the website and the lab nodes have their own, the database server is a provision", () => {
    expect(roles("portal").stdout).toContain("roles=portal");
    // A lab node installs from its own repository (ADR 0497).
    const lab = roles("lab");
    expect(lab.status).not.toBe(0);
    expect(lab.stderr).toContain("https://github.com/inidin-OU/academy-lab-node");
    expect(roles("rtc").stdout).toContain("roles=rtc");
    expect(roles("turn").stdout).toContain("roles=turn");
    for (const r of ["db", "admin", "web", "all", "portal,admin"]) {
      const out = roles(r);
      expect(out.status, r).not.toBe(0);
      expect(out.stderr).toMatch(/own checkouts|a provision/);
    }
    for (const gone of ["db_server", "admin_console", "website", "release_tools", "first_release", "postgres_tuning"]) {
      expect(script, gone).not.toMatch(new RegExp(`\\n${gone}\\(\\) \\{`));
    }
    expect(script).not.toMatch(/academy-release|SIGNER_FILE|CLIENT_KEY|MIGRATOR|RELEASE_COMMIT|--all-in-one\)/);
  });

  it("puts a media or TURN server on Debian 13 only and stops on any other system before it installs (ADR 0484)", () => {
    const osDir = mkdtempSync(join(tmpdir(), "academy-os-release-")).split("\\").join("/");
    const isDebian13 = (id: string, version: string) => {
      writeFileSync(`${osDir}/${id}-${version}`, `ID=${id}\nVERSION_ID="${version}"\nPRETTY_NAME="${id} ${version}"\n`);
      return spawnSync(bash, ["-c", '. "$0"; debian13 "$1"', file.split("\\").join("/"), `${osDir}/${id}-${version}`], {
        encoding: "utf8",
      }).status;
    };
    expect(isDebian13("debian", "13")).toBe(0);
    expect(isDebian13("debian", "13.2")).toBe(0);
    for (const [id, version] of [
      ["debian", "12"],
      ["ubuntu", "24.04"],
      ["almalinux", "10.1"],
      ["rocky", "9.6"],
      ["rhel", "10.0"],
    ] as const) {
      expect(isDebian13(id, version), `${id} ${version}`).not.toBe(0);
    }

    const check = (debian13: boolean, role: string) =>
      spawnSync(
        bash,
        [
          "-c",
          [
            '. "$0"',
            "os_family() { echo debian; }",
            `debian13() { ${debian13 ? "true" : "false"}; }`,
            // Nothing past the system's line is looked at here: no disk, no ports, no DNS.
            'mkdir() { :; }; df() { printf "x\\nx 0 0 99999999 0 /\\n"; }; port_used() { return 1; }',
            "rtc_checks() { :; }; turn_checks() { :; }",
            // The OpenSSL check (ADR 0610) has its own test (deploy-edge-tls.test.ts), not this machine's OpenSSL.
            "openssl_pq_check() { :; }",
            'ROLES="$1" INSTALL_MODE=native; checks',
          ].join("\n"),
          file.split("\\").join("/"),
          role,
        ],
        { encoding: "utf8", input: "" },
      );
    for (const role of ["rtc", "turn"]) {
      const other = check(false, role);
      expect(other.status, role).not.toBe(0);
      expect(other.stderr, role).toContain("a media or TURN server runs on Debian 13 only");
      expect(other.stdout, role).not.toContain("system:");
      expect(check(true, role).stdout, role).toContain("system: debian");
    }
    // The node roles install with apt only; the portal keeps AlmaLinux, Rocky and RHEL.
    for (const fn of ["turn_node", "rtc_node"]) {
      expect(body(fn), fn).toContain("apt-get install -y -qq");
      expect(body(fn), fn).not.toMatch(/dnf |epel/);
    }
  });

  it("sets the database up first, then the settings, the units and their limits, then the first update from this checkout", () => {
    const native = body("native");
    const order = [
      "deploy/db/setup.sh",
      "write_settings",
      "\n  units\n",
      "deploy/provision.sh",
      "network_settings",
      'deploy/update.sh" "$(git',
    ].map((s) => native.indexOf(s));
    for (const [i, at] of order.entries()) expect(at, `step ${i}`).toBeGreaterThan(0);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The database's address comes back from the setup, never from an answer.
    expect(native).toMatch(/db_url=\$\(sed -n 's\/\^DATABASE_URL=\/\/p' "\$CONFIG_DIR\/database\.env"/);
    // The live relay gets its address from the setup too, no second run with another machine's file.
    expect(native).toMatch(/relay_settings "\$relay_url"/);
  });

  it("names the console's address in the API's settings, so the support team's mails link to it", () => {
    // Without it the default was admin.<the web app's host>: admin.portal.<base>, a name nobody set up.
    expect(body("write_settings")).toContain("ADMIN_CONSOLE_URL=https://${ADMIN_HOST:-admin.$BASE_DOMAIN}");
  });

  it("points the services at APP_DIR/current and names APP_DIR for deploy/update.sh", () => {
    const units = body("units");
    expect(units).toContain("WorkingDirectory=$INSTALL_DIR/apps/api");
    expect(body("ask_everything")).toContain("INSTALL_DIR=$APP_DIR/current");
    for (const k of [
      "APP_DIR=$APP_DIR",
      "CONFIG_DIR=$CONFIG_DIR",
      "BACKUP_DIR=$BACKUP_DIR",
      "ACADEMY_ENV_FILE=$ENV_FILE",
    ])
      expect(units).toContain(k);
    expect(units).not.toMatch(/postgresql\.service|redis-server\.service/);
  });

  it("asks for the database server and Redis, and gives their CAs to their clients only", () => {
    const ask = body("ask_db");
    // The database's own questions are deploy/db/ask.sh's, the same as the console's and --db-setup's.
    expect(ask).toContain("db_questions");
    const shared = readFileSync(`${root}deploy/db/ask.sh`, "utf8");
    for (const k of ["DB_HOST", "DB_PORT", "DB_NAME", "DB_SSLMODE", "DB_ADMIN_USER"]) {
      expect(shared, k).toMatch(new RegExp(`answer ${k} `));
    }
    for (const k of ["REDIS_HOST", "REDIS_PORT", "REDIS_TLS", "REDIS_PASSWORD", "REDIS_CA_FILE"]) {
      expect(ask, k).toMatch(new RegExp(`(answer|maybe) ${k} `));
    }
    // No admin password among the answers: deploy/db/setup.sh asks for it hidden.
    expect(ask).not.toMatch(/DB_ADMIN_PASSWORD/);
    expect(script).toContain('[ -z "${DB_CA_FILE:-}" ] || echo "DATABASE_SSL_CA_FILE=$DB_CA_FILE"');
    expect(script).toContain('[ -z "${REDIS_CA_FILE:-}" ] || echo "REDIS_TLS_CA_FILE=$REDIS_CA_FILE"');
    expect(script).not.toMatch(/NODE_EXTRA_CA_CERTS=/);
  });

  it("brings psql and pg_dump of PostgreSQL 18 (an older pg_dump can't dump the server)", () => {
    expect(body("packages_apt")).toMatch(/apt-get install -y -qq postgresql-client-18/);
    expect(body("packages_dnf")).toMatch(/dnf install -y -q postgresql18\b/);
  });

  it("asks for no registry token: the platform builds the lab's images (ADR 0488)", () => {
    expect(body("native")).not.toMatch(/registry_token/);
    expect(script).not.toMatch(/registry-token|REGISTRY_TOKEN_SOURCE/);
  });

  it("writes roles.env for the firewall, keeping the console's roles and addresses, and the newer academy-network", () => {
    const fn = body("roles_env");
    expect(fn).toMatch(/^PORTAL_ADDRS="\$PORTAL_ADDRS"$/m);
    // The console's installer writes the file first (ADR 0449): its addresses stay.
    expect(fn).toMatch(/^ADMIN_ADDRS="\$\{ADMIN_ADDRS:-\}"$/m);
    expect(fn).not.toMatch(/DB_CLIENTS/);
    const net = body("network_settings");
    // The firewall tool is the console's: this installer only checks that it is there.
    expect(net).not.toContain("install -m 0755");
    expect(net).toContain("install the admin console first");
    expect(net).toContain("ACADEMY_ROLES=");
    // ... except on a media or TURN server, which have no console: those roles put this repository's copy in place
    // (a lab node brings its own, ADR 0497).
    expect(net).toMatch(
      /if has_role rtc \|\| has_role turn; then\n\s+lab_network_tool\n\s+else\n\s+\[ -x \/usr\/local\/sbin\/academy-network \] \|\| warn/,
    );
    // LiveKit beside the portal makes the machine a media server for the firewall (ADR 0480).
    expect(net).toContain("for r in ${ROLES//,/ } $extra; do");
    // ... once the console's firewall tool knows the role (version 3); an older one would refuse it.
    expect(net).toMatch(/academy-network version 2>\/dev\/null \|\| echo 0\)" -ge 3 \] 2>\/dev\/null; then extra=rtc/);
  });

  it("gives a lab node the firewall tool from its own copy: none there, an older one or a newer one (run for real)", () => {
    const posix = (p: string) => p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
    const dir = mkdtempSync(join(tmpdir(), "academy-labnet-"));
    mkdirSync(join(dir, "deploy"));
    const tool = (version: number) => `#!/usr/bin/env bash\n[ "\${1:-}" != version ] || { echo ${version}; exit 0; }\n`;
    writeFileSync(join(dir, "deploy", "academy-network"), tool(2));
    const dest = join(dir, "academy-network");
    const run = (have: number | null) => {
      if (have === null) rmSync(dest, { force: true });
      else writeFileSync(dest, tool(have), { mode: 0o755 });
      const r = spawnSync(
        bash,
        [
          "-c",
          '. "$0"; here="$1" ACADEMY_NETWORK_TOOL="$2"; warn() { echo "WARN $*"; }; lab_network_tool',
          posix(file),
          posix(dir),
          posix(dest),
        ],
        {
          encoding: "utf8",
          input: "",
          env: { ...process.env, MSYS_NO_PATHCONV: "1" },
        },
      );
      const version = spawnSync(bash, [posix(dest), "version"], { encoding: "utf8", input: "" }).stdout.trim();
      return { out: r.stdout + r.stderr, version, status: r.status };
    };
    const none = run(null);
    expect(none.version).toBe("2");
    expect(none.out).toContain("academy-network 2 in");
    expect(run(1).version).toBe("2");
    const newer = run(5);
    expect(newer.version).toBe("5");
    expect(newer.out).not.toContain("academy-network");
    // Neither run warns about a missing console: a lab node has none.
    expect([none.out, newer.out].join("")).not.toContain("WARN");
    expect([none.out, newer.out].join("")).not.toContain("install the admin console first");
  });

  it("sets the relay up from the database setup's address, keeping its node key", () => {
    const fn = body("relay_settings");
    expect(fn).toMatch(/RELAY_DATABASE_URL=%s/);
    expect(fn).toMatch(/grep -E '\^RELAY_NODE_KEY=\.' "\$RELAY_CONF"/);
    expect(fn).not.toMatch(/academy-release/);
  });

  it("writes relay.env one setting per line, the database server's CA on a line of its own", () => {
    // "\n" inside a printf argument left the CA path and RELAY_HOST on one line.
    const posix = (p: string) => p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
    const dir = mkdtempSync(join(tmpdir(), "academy-relay-"));
    mkdirSync(join(dir, "app", "current", "apps", "relay", "dist"), { recursive: true });
    writeFileSync(join(dir, "app", "current", "apps", "relay", "dist", "main.js"), "");
    mkdirSync(join(dir, "bin"));
    writeFileSync(join(dir, "bin", "node"), "#!/usr/bin/env bash\necho RELAY_NODE_KEY=k1\n", { mode: 0o755 });
    const relay = (ca: string) => {
      const r = spawnSync(
        bash,
        [
          "-c",
          [
            '. "$0"',
            "D=$1",
            'RELAY_CONF="$D/relay.env" APP_DIR="$D/app" ENV_FILE="$D/api.env" BASE_DOMAIN=academy.test DB_CA_FILE=$2',
            'PATH="$D/bin:$PATH"',
            'relay_settings "postgres://academy_relay:pw@10.0.0.2:5432/academy?sslmode=require" >/dev/null',
            'cat "$RELAY_CONF"',
          ].join("\n"),
          posix(file),
          posix(dir),
          ca,
        ],
        { encoding: "utf8", input: "" },
      );
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      return r.stdout.split("\n").filter(Boolean);
    };
    const withCa = relay("/etc/academy/db-ca.crt");
    expect(withCa).toEqual([
      "RELAY_NODE_NAME=main",
      "RELAY_REGION=eu",
      "RELAY_PUBLIC_URL=wss://relay.academy.test",
      "RELAY_NODE_KEY=k1",
      "RELAY_DATABASE_URL=postgres://academy_relay:pw@10.0.0.2:5432/academy?sslmode=require",
      "RELAY_DATABASE_SSL_CA_FILE=/etc/academy/db-ca.crt",
      "RELAY_HOST=127.0.0.1",
      "RELAY_PORT=4180",
      "RELAY_CAPACITY=50",
      // The API's platform zone (ADR 0535), Europe/Paris while its settings name none.
      "PLATFORM_TIME_ZONE=Europe/Paris",
    ]);
    writeFileSync(join(dir, "api.env"), "REGION=eu\nPLATFORM_TIME_ZONE=America/New_York\n");
    expect(relay("/etc/academy/db-ca.crt")).toContain("PLATFORM_TIME_ZONE=America/New_York");
    // Without a CA (a database on this machine) no CA line; the node key stays from the file before.
    const without = relay("");
    expect(without.filter((l) => l.startsWith("RELAY_DATABASE_SSL_CA_FILE"))).toEqual([]);
    expect(without).toContain("RELAY_HOST=127.0.0.1");
    expect(without).toContain("RELAY_NODE_KEY=k1");
  });

  it("writes the relay's settings on --db-setup when an installed portal has none, unless the relay is left out", () => {
    // Only install.sh's first run wrote relay.env: with the database on its own server no update made it later.
    expect(body("db_setup_only")).toMatch(/deploy\/db\/setup\.sh"\n\s+relay_after_db_setup/);
    const posix = (p: string) => p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
    const run = (apiSettings: string) => {
      const dir = mkdtempSync(join(tmpdir(), "academy-relay-later-"));
      mkdirSync(join(dir, "app", "current", "apps", "relay", "dist"), { recursive: true });
      writeFileSync(join(dir, "app", "current", "apps", "relay", "dist", "main.js"), "");
      mkdirSync(join(dir, "bin"));
      writeFileSync(join(dir, "bin", "node"), "#!/usr/bin/env bash\necho RELAY_NODE_KEY=k2\n", { mode: 0o755 });
      mkdirSync(join(dir, "portal"));
      writeFileSync(
        join(dir, "portal", "database.env"),
        "DATABASE_URL=postgres://academy_portal:a@10.0.0.2:5432/academy\nRELAY_DATABASE_URL=postgres://academy_relay:b@10.0.0.2:5432/academy?sslmode=verify-full\n",
      );
      writeFileSync(join(dir, "api.env"), `${apiSettings}DATABASE_SSL_CA_FILE=/etc/academy/db-ca.crt\n`);
      writeFileSync(join(dir, "deploy.env"), `ACADEMY_DOMAIN=academy.test\nAPP_DIR=${posix(join(dir, "app"))}\n`);
      const r = spawnSync(
        bash,
        [
          "-c",
          [
            '. "$0"',
            "D=$1",
            'RELAY_CONF="$D/relay.env" ENV_FILE="$D/api.env" DEPLOY_CONFIG="$D/deploy.env" CONFIG_DIR="$D/portal"',
            'PATH="$D/bin:$PATH"',
            "relay_after_db_setup",
            '[ ! -f "$RELAY_CONF" ] || cat "$RELAY_CONF"',
          ].join("\n"),
          posix(file),
          posix(dir),
        ],
        { encoding: "utf8", input: "" },
      );
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      return r.stdout;
    };
    const out = run("");
    expect(out).toContain("RELAY_DATABASE_URL=postgres://academy_relay:b@10.0.0.2:5432/academy?sslmode=verify-full\n");
    expect(out).toContain("RELAY_PUBLIC_URL=wss://relay.academy.test\n");
    expect(out).toContain("RELAY_DATABASE_SSL_CA_FILE=/etc/academy/db-ca.crt\n");
    expect(out).toContain("RELAY_NODE_KEY=k2\n");
    expect(out).toContain("Next: sudo deploy/update.sh");
    // The API's settings leave the relay out: no file.
    expect(run("#RELAY_NODE=\n")).not.toContain("RELAY_DATABASE_URL");
  });

  it("puts no build tool beside Node itself: the build uses the checkout's pnpm through corepack", () => {
    expect(body("node_runtime")).not.toMatch(/npm install -g pnpm/);
    // Node 26 brings no corepack (the build on the server needs it, ADR 0444): from npm at the pinned version.
    expect(body("node_runtime")).toMatch(/npm install -g [^\n]*corepack@0\.36\.0/);
    expect(body("node_runtime")).toMatch(/^  corepack enable$/m);
  });

  it("reads a setting from a file that may not exist yet without ending install.sh", () => {
    const lines = script
      .split("\n")
      .filter((l) => /^\s*\w+=\$\((sed|grep) [^\n]*2>\/dev\/null \| (tail|head) -1/.test(l));
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l).toMatch(/\|\| true\)$/);
    const line = lines.find((l) => l.includes("REGION="));
    expect(line).toBeDefined();
    const r = spawnSync(
      bash,
      ["-c", `set -euo pipefail; ENV_FILE=/nonexistent/api.env; ${line}\n echo "region: [$region]"`],
      { encoding: "utf8" },
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("region: []\n");
  });
});
