// The portal's installer: deploy/sizing.sh, the units install.sh writes, the CI's test switch, a server without the
// admin console, deploy/update.sh beside it and the console's own key (ADR 0442). One part of the installer tests;
// the portal from its checkout is in deploy-installer-roles-checkout.test.ts.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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

function sizing(args: string[]): { env: Record<string, string>; stderr: string; status: number | null } {
  const r = spawnSync(bash, [`${root}deploy/sizing.sh`, ...args], { encoding: "utf8" });
  const env: Record<string, string> = {};
  for (const line of r.stdout.split("\n")) {
    const [, key, value] = /^([A-Z0-9_]+)=(.*)$/.exec(line) ?? [];
    if (key && value !== undefined) env[key] = value.replace(/^"|"$/g, "");
  }
  return { env, stderr: r.stderr, status: r.status };
}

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

const mb = (v: string | undefined) => {
  const [, n, unit] = /^(\d+)(M|G|MB|GB|mb)$/.exec(v ?? "") ?? [];
  if (!n || !unit) throw new Error(`not a size: ${v}`);
  return Number(n) * (unit.startsWith("G") ? 1024 : 1);
};

/** The memory every service may take: the sum of MemoryMax as provision applies it, and the lab's runs. */
const caps = (env: Record<string, string>) =>
  Object.entries(env)
    .filter(([k]) => k.endsWith("_MEMORY_MAX") || k === "LAB_RUN_MEMORY")
    .reduce((sum, [k, v]) => sum + mb(v) * (k === "LAB_RUN_MEMORY" ? Number(env.LAB_PARALLEL_RUNS) : 1), 0);

describe("deploy/sizing.sh", () => {
  it("keeps every service of an all-in-one machine within 85 % of its memory", () => {
    const { env, status } = sizing(["--roles", "all", "--modules", "live docling", "--mem-mb", "16000", "--cpus", "8"]);
    expect(status).toBe(0);
    expect(env.ACADEMY_ROLES).toBe("portal,admin,db,lab");
    expect(env.TOO_SMALL).toBe("");
    expect(Number(env.BUDGET_MB)).toBe(13600);
    expect(caps(env)).toBeLessThanOrEqual(13600);
    // Every key provision reads is there.
    for (const k of [
      "API_MEMORY_HIGH",
      "API_NODE_HEAP",
      "WEB_MEMORY_MAX",
      "CONSOLE_MEMORY_MAX",
      "CONNECTORS_MEMORY_MAX",
      "RELAY_MEMORY_MAX",
      "C2PA_MEMORY_MAX",
      "GIT_AREA_MEMORY_MAX",
      "OPENBAO_MEMORY_MAX",
      "CLAMD_MEMORY_MAX",
      "DOCLING_MEMORY_MAX",
      "LIVEKIT_MEMORY_MAX",
      "PG_SHARED_BUFFERS",
      "PG_MAX_CONNECTIONS",
      "REDIS_MAXMEMORY",
      "LAB_AGENT_MEMORY_MAX",
      "LAB_PARALLEL_RUNS",
      "SWAP_SIZE",
    ]) {
      expect(env[k], k).toBeTruthy();
    }
    expect(mb(env.API_MEMORY_HIGH)).toBeLessThan(mb(env.API_MEMORY_MAX));
    expect(Number(env.API_NODE_HEAP)).toBeLessThan(mb(env.API_MEMORY_MAX));
  });

  it("gives a database machine alone most of its memory, in PostgreSQL's own units", () => {
    const { env } = sizing(["--roles", "db", "--mem-mb", "32000", "--cpus", "8"]);
    expect(Object.keys(env).some((k) => k.startsWith("API_"))).toBe(false);
    expect(env.PG_SHARED_BUFFERS).toMatch(/^\d+(MB|GB)$/);
    expect(env.PG_WORK_MEM).toMatch(/^\d+MB$/);
    expect(env.REDIS_MAXMEMORY).toMatch(/^\d+mb$/);
    // shared_buffers a quarter of what PostgreSQL gets, which is most of the budget.
    expect(mb(env.PG_MEMORY_MAX)).toBeGreaterThan(20000);
    expect(mb(env.PG_SHARED_BUFFERS)).toBeGreaterThan(mb(env.PG_MEMORY_MAX) / 5);
    expect(env.SWAP_SIZE).toBe("1G");
  });

  it("sizes a lab machine's parallel runs by its memory and CPUs", () => {
    expect(Number(sizing(["--roles", "lab", "--mem-mb", "64000", "--cpus", "16"]).env.LAB_PARALLEL_RUNS)).toBe(32);
    expect(
      Number(sizing(["--roles", "lab", "--mem-mb", "8000", "--cpus", "4"]).env.LAB_PARALLEL_RUNS),
    ).toBeLessThanOrEqual(8);
  });

  it("says a machine is too small instead of handing out numbers that don't fit", () => {
    const { env, stderr, status } = sizing([
      "--roles",
      "all",
      "--modules",
      "docling",
      "--mem-mb",
      "3800",
      "--cpus",
      "2",
    ]);
    expect(status).toBe(0);
    expect(env.TOO_SMALL).toMatch(/floors need \d+ MB, the budget is \d+ MB/);
    expect(stderr).toMatch(/small for its roles/);
  });

  it("refuses an unknown role", () => {
    expect(sizing(["--roles", "portal,cache", "--mem-mb", "8000"]).status).not.toBe(0);
  });

  it("sizes portal, admin and web (the marketing site) apart", () => {
    const portal = sizing(["--roles", "portal", "--mem-mb", "8000", "--cpus", "4"]).env;
    expect(portal.API_MEMORY_MAX).toBeTruthy();
    expect(portal.CONSOLE_MEMORY_MAX).toBeUndefined();
    expect(Object.keys(portal).some((k) => k.startsWith("SITE_"))).toBe(false);
    const both = sizing(["--roles", "portal,admin", "--mem-mb", "8000", "--cpus", "4"]).env;
    expect(both.CONSOLE_MEMORY_MAX).toBeTruthy();
    // The console takes its share from the portal's machine, never more than the budget.
    expect(caps(both)).toBeLessThanOrEqual(Number(both.BUDGET_MB));
    // The website on the portal's machine.
    const three = sizing(["--roles", "portal,admin,web", "--mem-mb", "8000", "--cpus", "4"]).env;
    expect(three.SITE_MEMORY_MAX).toBeTruthy();
    expect(three.SITE_NODE_HEAP).toBeTruthy();
    expect(caps(three)).toBeLessThanOrEqual(Number(three.BUDGET_MB));
  });
});

describe("install.sh: the units it writes", () => {
  const script = shellText(root, "install.sh");
  const unit = (name: string) => {
    const start = script.indexOf(`cat > /etc/systemd/system/${name} <<EOF`);
    return script.slice(start, script.indexOf("\nEOF", start));
  };

  it("stop cleanly: SIGTERM, 30 s, and next start's 143 is no failure (P6)", () => {
    const api = unit("Academy-api.service");
    expect(api).toMatch(/^KillSignal=SIGTERM$/m);
    expect(api).toMatch(/^TimeoutStopSec=30$/m);
    const web = unit("academy-portal.service");
    expect(web).toMatch(/^KillSignal=SIGTERM$/m);
    expect(web).toMatch(/^TimeoutStopSec=30$/m);
    expect(web).toMatch(/^SuccessExitStatus=143$/m);
  });
});

describe("install.sh: the CI's test switch, three locks (ADR 0428)", () => {
  const script = shellText(root, "install.sh");
  const file = installFunctions(script);
  const guard = (env: Record<string, string>) => {
    const clean = { ...process.env };
    delete clean.GITEA_ACTIONS;
    delete clean.GITHUB_ACTIONS;
    delete clean.INSTALL_CI_TEST;
    delete clean.ACADEMY_INSTALL_CI_TEST;
    return spawnSync(
      bash,
      [
        "-c",
        '. "$0"; ci_test_guard; echo "on=$CI_TEST"; bash -c \'echo "child=${INSTALL_CI_TEST-}${ACADEMY_INSTALL_CI_TEST-}"\'',
        file.split("\\").join("/"),
      ],
      { encoding: "utf8", env: { ...clean, ...env }, input: "" },
    );
  };

  it("takes the answer and the CI's environment together, and stops at one without the other", () => {
    expect(guard({}).stdout).toContain("on=\n");
    // On Gitea's runners or on GitHub's (the public repository's install test, infra/ci/public-install-e2e.sh).
    for (const runner of ["GITEA_ACTIONS", "GITHUB_ACTIONS"]) {
      const all = guard({ INSTALL_CI_TEST: "yes", ACADEMY_INSTALL_CI_TEST: "1", [runner]: "true" });
      expect(all.status, runner).toBe(0);
      expect(all.stdout, runner).toContain("on=1");
    }
    const halves: Record<string, string>[] = [
      { INSTALL_CI_TEST: "yes" },
      { INSTALL_CI_TEST: "yes", ACADEMY_INSTALL_CI_TEST: "1" },
      { ACADEMY_INSTALL_CI_TEST: "1", GITEA_ACTIONS: "true" },
      { ACADEMY_INSTALL_CI_TEST: "1", GITHUB_ACTIONS: "true" },
      { INSTALL_CI_TEST: "yes", GITHUB_ACTIONS: "true" },
      { INSTALL_CI_TEST: "1", ACADEMY_INSTALL_CI_TEST: "1", GITEA_ACTIONS: "true" },
      { INSTALL_CI_TEST: "1", ACADEMY_INSTALL_CI_TEST: "1", GITHUB_ACTIONS: "true" },
      // A runner's mark must be exactly true.
      { INSTALL_CI_TEST: "yes", ACADEMY_INSTALL_CI_TEST: "1", GITHUB_ACTIONS: "1" },
      { INSTALL_CI_TEST: "yes", ACADEMY_INSTALL_CI_TEST: "1", GITEA_ACTIONS: "yes", GITHUB_ACTIONS: "false" },
    ];
    for (const env of halves) {
      const r = guard(env);
      expect(r.status, JSON.stringify(env)).not.toBe(0);
      expect(r.stderr).toMatch(/the CI's end-to-end test only/);
    }
  });

  it("is kept nowhere: out of the environment at once, in no settings file", () => {
    // Nothing started after the guard (academy-release, its companions) inherits it.
    expect(guard({ INSTALL_CI_TEST: "yes", ACADEMY_INSTALL_CI_TEST: "1", GITEA_ACTIONS: "true" }).stdout).toContain(
      "child=\n",
    );
    const writes = script.split("\n").filter((l) => /INSTALL_CI_TEST/.test(l) && />>?\s*"?\$/.test(l));
    expect(writes).toEqual([]);
    // It skips only DNS, Let's Encrypt and the mail server, and the summary says so.
    expect(script).toMatch(/CI TEST: DNS, outgoing and mail server checks skipped/);
    expect(script).toMatch(/warn "CI TEST installation/);
  });
});

describe("install.sh on a server without the admin console, on RHEL and with Valkey", () => {
  const script = shellText(root, "install.sh");
  const body = (name: string) => {
    const start = script.indexOf(`\n${name}() {`);
    return script.slice(start, script.indexOf("\n}\n", start + 1));
  };
  const file = installFunctions(script).split("\\").join("/");
  const dir = mkdtempSync(join(tmpdir(), "academy-console-elsewhere-")).split("\\").join("/");
  // The same folder as bash names it (Git Bash: /d/… for D:/…), for an answer that must be an absolute path.
  const posix = dir.replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
  const run = (lines: string) =>
    spawnSync(bash, ["-c", `. "$0"\n${lines}`, file], {
      encoding: "utf8",
      input: "",
      env: { ...process.env, ACADEMY_ANSWERS_FILE: `${dir}/answers.env` },
    });

  it("asks where the console's schemas are backed up only without its settings here, and writes it for the update", () => {
    expect(body("ask_everything")).toMatch(/answer BACKUP_DIR [^\n]*\n\s+ask_console_backup\n/);
    expect(body("units")).toContain('console_backup_settings >> "$DEPLOY_CONFIG"');
    // Unattended, the default: the console runs elsewhere and backs its schemas up there.
    const elsewhere = run("ask_console_backup; console_backup_settings");
    expect(elsewhere.status, elsewhere.stderr).toBe(0);
    expect(elsewhere.stdout).toContain('BACKUP_SKIP_SCHEMAS="platform admin"');
    // A copy of the console's settings on this server names its role instead.
    writeFileSync(`${dir}/admin.env`, "DATABASE_URL=postgres://academy_admin:x@db:5432/academy\n");
    const copy = run(`BACKUP_CONSOLE=${posix}/admin.env; ask_console_backup; console_backup_settings`);
    expect(copy.status, copy.stderr).toBe(0);
    expect(copy.stdout).toContain(`BACKUP_ADMIN_ENV=${posix}/admin.env`);
    expect(copy.stdout).not.toContain("BACKUP_SKIP_SCHEMAS");
    const given = run(`BACKUP_ADMIN_ENV=${dir}/admin.env; ask_console_backup; console_backup_settings`);
    expect(given.stdout).toContain(`BACKUP_ADMIN_ENV=${dir}/admin.env`);
    for (const wrong of ["maybe", `${posix}/missing.env`]) {
      const r = run(`BACKUP_CONSOLE=${wrong}; ask_console_backup`);
      expect(r.status, wrong).not.toBe(0);
      expect(r.stderr).toContain("BACKUP_CONSOLE");
    }
  });

  it("keeps the platform's time zone as the next run's default (deploy/answers.sh, ADR 0535)", () => {
    // The question as ask_everything asks it, with its check.
    const question = /^\s*answer PLATFORM_TIME_ZONE .*\n\s*iana_zone .*$/m.exec(body("ask_everything"))?.[0];
    expect(question).toBeDefined();
    const first = run(`PLATFORM_TIME_ZONE=America/New_York\n${question}`);
    expect(first.status, first.stderr).toBe(0);
    expect(readFileSync(`${dir}/answers.env`, "utf8")).toContain("PLATFORM_TIME_ZONE=America/New_York\n");
    // A second run, unattended: the zone of the first, not Europe/Paris.
    const second = run(`unset PLATFORM_TIME_ZONE\n${question}\necho "zone=$PLATFORM_TIME_ZONE"`);
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toContain("zone=America/New_York");
  });

  it("asks Redis through valkey-cli where redis-cli isn't there, the password only in the environment", () => {
    const r = run(
      [
        "PATH=/nonexistent",
        'timeout() { shift; "$@"; }',
        `valkey-cli() { printf 'auth=%s,%s args=%s\\n' "$VALKEYCLI_AUTH" "$REDISCLI_AUTH" "$*" > "${dir}"/valkey.log; echo PONG; }`,
        "REDIS_PASSWORD=Secret12345",
        "redis_ping --tls -h db.internal -p 6380",
      ].join("\n"),
    );
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe("PONG");
    const seen = readFileSync(`${dir}/valkey.log`, "utf8");
    expect(seen).toContain("auth=Secret12345,Secret12345");
    expect(seen).toContain("args=--no-auth-warning --tls -h db.internal -p 6380 ping");
    expect(seen.slice(seen.indexOf("args="))).not.toContain("Secret12345");
  });

  it("installs EPEL from the system's repositories, else (RHEL) from the Fedora project, for the portal", () => {
    const epel = (first: "ok" | "fails") =>
      spawnSync(
        bash,
        [
          "-c",
          [
            '. "$0"',
            "rpm() { return 1; }",
            'timeout() { shift; "$@"; }',
            `dnf() { echo "dnf $*" >> "${dir}"/dnf-${first}.log; [ ${first} = ok ] || [ "$4" != epel-release ]; }`,
            "epel",
          ].join("\n"),
          `${root.split("\\").join("/")}deploy/epel.sh`,
        ],
        { encoding: "utf8" },
      );
    // AlmaLinux and Rocky: their own package, nothing else.
    expect(epel("ok").status).toBe(0);
    expect(readFileSync(`${dir}/dnf-ok.log`, "utf8").trim().split("\n")).toEqual(["dnf install -y -q epel-release"]);
    // RHEL: not in its repositories, so EPEL's own package for the major version.
    const rhel = epel("fails");
    expect(rhel.status, rhel.stderr).toBe(0);
    const calls = readFileSync(`${dir}/dnf-fails.log`, "utf8").trim().split("\n");
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatch(
      /^dnf install -y -q https:\/\/dl\.fedoraproject\.org\/pub\/epel\/epel-release-latest-[0-9]*\.noarch\.rpm$/,
    );
    expect(body("packages_dnf")).toMatch(/\n\s+epel \|\| fail "EPEL could not be installed/);
    expect(body("packages_dnf")).not.toContain("dnf install -y -q epel-release");
    const clamav = readFileSync(`${root}deploy/install-clamav.sh`, "utf8");
    expect(clamav).toContain('. "$dir/epel.sh"');
    expect(clamav).not.toContain("dnf install -y -q epel-release");
  });
});

describe("deploy/update.sh beside it", () => {
  const update = shellText(root, "deploy/update.sh");
  const fn = (name: string) =>
    update.slice(update.indexOf(`\n${name}() {`), update.indexOf("\n}\n", update.indexOf(`\n${name}() {`) + 1));

  it("goes on past a Node that belongs to no package", () => {
    const line = update.split("\n").find((l) => /^\s*owner=\$\( \{ rpm -qf "\$node"/.test(l));
    expect(line).toBeDefined();
    const r = spawnSync(
      bash,
      ["-c", `set -euo pipefail; f() { local node=/nonexistent/node owner; ${line}\n echo "owner: [$owner]"; }; f`],
      { encoding: "utf8" },
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("owner: []\n");
  });

  it("gives the Git area gVisor, and runs no lab code here (ADR 0497)", () => {
    const f = fn("git_area");
    expect(f).toContain('"$dir/deploy/install-gvisor.sh"');
    expect(f.indexOf("install-gvisor.sh")).toBeLessThan(f.indexOf("Git area off"));
    const gvisor = readFileSync(`${root}deploy/install-gvisor.sh`, "utf8");
    // The runtime only: no lab image is built on this server.
    expect(gvisor).toContain("grep -q '\"runsc\"'");
    expect(gvisor).not.toMatch(/infra\/lab-images|docker build/);
    // An agent of before on this server goes; a lab node's own (from its repository) stays.
    const gone = fn("lab_local_gone");
    expect(gone).toContain(`if [ -f "$unit" ] && ! grep -q '/opt/academy-lab/' "$unit"; then`);
    expect(gone).toContain('mv -f "$agent_env" "$agent_env.before-lab-node-repo"');
  });

  it("names no health address for the lab agent, which has none", () => {
    for (const f of ["install.sh", "deploy/update.sh", "deploy/app-update.sh", "deploy/provision.sh"])
      expect(shellText(root, f), f).not.toMatch(/4310/);
  });

  it("lets no hidden, piped read end the deploy scripts under pipefail", () => {
    for (const f of ["install.sh", "deploy/update.sh", "deploy/app-update.sh"]) {
      const text = shellText(root, f);
      const lines = text
        .split("\n")
        .filter((l) => !/^\s*#/.test(l) && /\w=\$\((sed|grep|awk|find|openssl) [^\n]*2>\/dev\/null [^\n]*\| /.test(l));
      for (const l of lines) expect(`${f}: ${l.trim()}`).toMatch(/\|\| (true|echo \S+)\)$/);
    }
    const line = update.split("\n").find((l) => /^\s*files=\$\(grep -rlE "server_name/.test(l));
    expect(line).toBeDefined();
    const r = spawnSync(
      bash,
      [
        "-c",
        `set -euo pipefail; host=api.example.test; ${line!.replace("/etc/nginx", "/nonexistent/nginx")}\n echo "files: [$files]"`,
      ],
      { encoding: "utf8" },
    );
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("files: []\n");
  });

  it("grants the admin console's roles nothing: their rights are the console's database-role.sql (ADR 0478)", () => {
    // No grant and no default privilege to academy_admin or academy_admin_core, anywhere in the deploy:
    // between a portal update and the console's next --db-setup the core role would get new tables.
    for (const [i, line] of update.split("\n").entries()) {
      if (/^\s*#/.test(line)) continue;
      expect(line, `update.sh:${i + 1}`).not.toMatch(/\bgrant\b[^;]*\bto\b[^;]*academy_admin/i);
      expect(line, `update.sh:${i + 1}`).not.toMatch(/default privileges[^;]*\bgrant\b/i);
    }
    // Default privileges an earlier deploy set for them are taken back, for both roles.
    const role = fn("database_role");
    expect(role).toContain("array['academy_admin_core', 'academy_admin']");
    expect(role).toMatch(/in schema public revoke all on tables from %I/);
    expect(role).toMatch(/in schema public revoke all on sequences from %I/);
  });
});

describe("install.sh and the admin console's own key (ADR 0442)", () => {
  // Under `set -u` a setting written but never made ends the installation (installer e2e 9718).
  it("needs the console's key files (installed first, ADR 0449, 0481), and makes the keys only for Docker", () => {
    const script = shellText(root, "install.sh");
    const start = script.indexOf("\nsecrets() {");
    const secrets = script.slice(start, script.indexOf("\n}\n", start));
    expect(secrets).toMatch(
      /if \[ "\$INSTALL_MODE" = docker \]; then\n\s*\[ -n "\$\{CONSOLE_KMS_KEY:-\}" \] \|\| CONSOLE_KMS_KEY=\$\(openssl rand -base64 32/,
    );
    const at = script.indexOf("\nask_db() {");
    const db = script.slice(at, script.indexOf("\n}\n", at));
    expect(db).not.toContain("CONSOLE_KMS_KEY_FILE");
    expect(db).toContain("shared_keys_ready");
    expect(script).toContain("install or update the admin console first");
    // Docker's api.env only: it has no key files.
    expect(script).toContain('"CONSOLE_KMS_KEY=$CONSOLE_KMS_KEY"');
  });
});
