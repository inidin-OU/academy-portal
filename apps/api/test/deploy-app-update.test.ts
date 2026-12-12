import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error a plain ESM script without types
import { delivered, LOAD_CHECK } from "../../../scripts/deliver.mjs";
import { shellText } from "./shell-text.js";

/**
 * The update from the checkout into APP_DIR (ADR 0444): only the runtime goes
 * into releases/<commit>, current switches, two releases before stay, and the database's password
 * reaches psql and pg_dump in their environment only. deploy/app-update.sh run in bash with stand-ins.
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const sh = (p: string) => p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
const appUpdate = `${sh(root)}deploy/app-update.sh`;
// deploy/update.sh's api_node (node with the API's settings and the shared keys' files, ADR 0481), which app-update.sh calls.
const updateScript = shellText(root, "deploy/update.sh");
const apiNodeAt = updateScript.indexOf("\napi_node() {");
const apiNode = updateScript.slice(apiNodeAt + 1, updateScript.indexOf("\n}\n", apiNodeAt) + 2);

describe("scripts/deliver.mjs: what goes into a release folder", () => {
  it("leaves out the checkout's tools, tests, docs, settings and the bundled apps' sources", () => {
    for (const p of [
      ".git/HEAD",
      "node_modules/x",
      "apps/api/node_modules/x",
      "docs/adr/0001.md",
      "reports/x.md",
      ".gitea/workflows/ci.yml",
      "infra/ci/installer-e2e.sh",
      "apps/api/src/main.ts",
      "apps/api/test/x.test.ts",
      "apps/relay/src/main.ts",
      "apps/connector-host/src/main.ts",
      "apps/web/src/lib/x.test.ts",
      "apps/web/.next/cache/x",
      ".env",
      "apps/api/.env.production",
    ]) {
      expect(delivered(p), p).toBe(false);
    }
  });
  it("keeps the built code, the migrations, deploy/ and what the runtime reads", () => {
    for (const p of [
      "apps/api/dist/main.js",
      "apps/api/migrations/0001_init.sql",
      "apps/web/.next/BUILD_ID",
      "apps/web/.next/node_modules/x-1",
      "apps/web/public/robots.txt",
      "apps/web/src/app/page.tsx",
      "packages/contracts/src/index.ts",
      "deploy/update.sh",
      // update.sh's parts: the release's update.sh (companions, restore-check …) sources them.
      "deploy/update/main.sh",
      "deploy/db/grants.sql",
      "infra/git/hooks/pre-receive",
      // The lab images' templates: the update reads them from the release (ADR 0493).
      "infra/lab-images/python/Dockerfile",
      "scripts/release/load-check.mjs",
      "pnpm-lock.yaml",
      "package.json",
      "install.env.example",
    ]) {
      expect(delivered(p), p).toBe(true);
    }
    expect(LOAD_CHECK).toContain("apps/api");
  });
});

function setUp() {
  const dir = mkdtempSync(join(tmpdir(), "app-update-"));
  const app = join(dir, "app");
  for (const c of ["c1", "c2", "c3", "c4"]) mkdirSync(join(app, "releases", c), { recursive: true });
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(
    join(bin, "psql"),
    `#!/usr/bin/env bash\nprintf 'ARGS %s\\nPW %s HOST %s USER %s DB %s SSL %s\\n' "$*" "$PGPASSWORD" "$PGHOST" "$PGUSER" "$PGDATABASE" "$PGSSLMODE" >> ${sh(join(dir, "db.log"))}\ncase "$*" in *pg_namespace*) printf '%s\\n' \${SCHEMAS:-public} ;; *to_regclass*) if [ -n "\${NEW_DB:-}" ]; then echo f; else echo t; fi ;; *schema_migrations*) [ -z "\${NEW_DB:-}" ] || { echo 'ERROR:  relation "public.schema_migrations" does not exist' >&2; exit 1; }; echo "0001_a.sql" ;; *) echo "0001_a.sql" ;; esac\n`,
    { mode: 0o755 },
  );
  writeFileSync(
    join(dir, "api.env"),
    "DATABASE_URL=postgres://academy_portal:Pw0rd123456789012345678@10.20.30.20:5432/academy?sslmode=require\n",
  );
  const run = (script: string) =>
    spawnSync(
      bash,
      [
        "-c",
        [
          "set -euo pipefail",
          `log() { printf '== %s\\n' "$*"; }`,
          `fail() { printf '!! %s\\n' "$*"; exit 1; }`,
          `setting() { sed -n "s/^$1=//p" "$env_file" | tail -1; }`,
          `systemctl() { echo "systemctl $*" >> ${sh(join(dir, "systemd.log"))}; }`,
          `healthy() { [ -z "\${UNHEALTHY:-}" ]; }`,
          `ACADEMY_KEYS_DIR='${sh(join(dir, "keys"))}'`,
          `. '${sh(root)}deploy/keys.sh'`,
          apiNode,
          `. "${appUpdate}"`,
          `APP_DIR=${sh(app)} env_file=${sh(join(dir, "api.env"))} ACADEMY_SERVICES="Academy-api.service academy-portal.service" services="Academy-api.service academy-portal.service" PATH=${sh(bin)}:$PATH`,
          script,
        ].join("\n"),
      ],
      { encoding: "utf8" },
    );
  return {
    dir,
    app,
    run,
    current: () => {
      try {
        return readlinkSync(join(app, "current")).replace(/\\/g, "/");
      } catch {
        return "";
      }
    },
  };
}

describe("deploy/app-update.sh", () => {
  it("switches current in one step and keeps two releases before it", () => {
    const t = setUp();
    const r = t.run(
      'for c in c1 c2 c3 c4; do app_switch "$c"; echo "$c" >> "$APP_DIR/history"; done; app_prune; app_running',
    );
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(r.stdout.trim().split("\n").pop()).toBe("c4");
    expect(t.current()).toBe("releases/c4");
    expect(existsSync(join(t.app, "releases", "c1"))).toBe(false);
    for (const c of ["c2", "c3", "c4"]) expect(existsSync(join(t.app, "releases", c)), c).toBe(true);
  });

  it("goes back to the release before with rollback", () => {
    const t = setUp();
    const r = t.run(
      'for c in c2 c3; do app_switch "$c"; echo "$c" >> "$APP_DIR/history"; done; BACKUP_DIR=/nonexistent app_rollback',
    );
    expect(r.status).toBe(0);
    expect(t.current()).toBe("releases/c2");
    expect(readFileSync(join(t.dir, "systemd.log"), "utf8")).toContain(
      "systemctl restart Academy-api.service academy-portal.service",
    );
    expect(r.stdout).toContain("the database stays as it is");
  });

  it("wraps the organisations' data keys back by the master key before going back past ADR 0618, and stops when it can't", () => {
    for (const fails of [false, true]) {
      const t = setUp();
      const cli = join(t.app, "releases", "c3", "apps", "api", "dist", "crypto");
      mkdirSync(cli, { recursive: true });
      writeFileSync(join(cli, "tenant-keys-cli.js"), "");
      writeFileSync(
        join(t.dir, "bin", "node"),
        `#!/usr/bin/env bash
echo "node $*" >> ${sh(join(t.dir, "node.log"))}
[ -z "\${NODE_FAILS:-}" ]
`,
        { mode: 0o755 },
      );
      const r = t.run(
        `for c in c2 c3; do app_switch "$c"; echo "$c" >> "$APP_DIR/history"; done; ACADEMY_ENV_FILE="$env_file" ${fails ? "NODE_FAILS=1 " : ""}BACKUP_DIR=/nonexistent app_rollback`,
      );
      expect(readFileSync(join(t.dir, "node.log"), "utf8")).toMatch(/dist\/crypto\/tenant-keys-cli\.js back/);
      expect(r.status).toBe(fails ? 1 : 0);
      expect(t.current()).toBe(fails ? "releases/c3" : "releases/c2");
      if (fails)
        expect(`${r.stdout}${r.stderr}`).toContain("could not be wrapped back by the master key: not going back");
    }
  });

  it("hands the database's password to psql in its environment, never on its command line", () => {
    const t = setUp();
    const r = t.run("app_db psql -X -qtA -c 'select 1'");
    expect(r.status).toBe(0);
    const log = readFileSync(join(t.dir, "db.log"), "utf8");
    expect(log).toContain("PW Pw0rd123456789012345678 HOST 10.20.30.20 USER academy_portal DB academy SSL require");
    for (const line of log.split("\n").filter((l) => l.startsWith("ARGS "))) expect(line).not.toContain("Pw0rd");
  });

  it("counts the migrations the database hasn't applied", () => {
    const t = setUp();
    const mig = join(t.app, "releases", "c4", "apps", "api", "migrations");
    mkdirSync(mig, { recursive: true });
    for (const f of ["0001_a.sql", "0002_b.sql", "0003_c.sql"]) writeFileSync(join(mig, f), "");
    const r = t.run(`app_pending "$APP_DIR/releases/c4"`);
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("2");
    // A new database (the first install): no schema_migrations, so all of them, and that table isn't asked.
    const fresh = t.run(`NEW_DB=1 app_pending "$APP_DIR/releases/c4"`);
    expect(fresh.stderr).toBe("");
    expect(fresh.status).toBe(0);
    expect(fresh.stdout.trim()).toBe("3");
  });

  it("seals the dump through the release's CLI and opens it for a restore, the opened copy gone after (ADR 0448)", () => {
    const t = setUp();
    const bin = join(t.dir, "bin");
    // pg_dump writes its file, pg_restore notes what it read; the CLI stands in for the release's.
    writeFileSync(
      join(bin, "pg_dump"),
      `#!/usr/bin/env bash
while [ $# -gt 0 ]; do [ "$1" = -f ] && { printf 'PGDMP the schema' > "$2"; }; shift; done
`,
      { mode: 0o755 },
    );
    writeFileSync(
      join(bin, "pg_restore"),
      `#!/usr/bin/env bash
case " $* " in *" -l "*) printf '5; 2615 2200 SCHEMA - public pg_database_owner\\n6; 0 0 COMMENT - SCHEMA public pg_database_owner\\n7; 0 0 ACL - SCHEMA public pg_database_owner\\n8; 1259 1 TABLE public t academy_portal\\n'; exit 0 ;; esac
out=""; list=""; prev=""; for a; do [ "$prev" = -f ] && out=$a; [ "$prev" = -L ] && list=$a; prev=$a; done
for last; do :; done; { echo "from $last"; cat "$last"; echo; [ -z "$list" ] || { echo "list:"; cat "$list"; }; } >> ${sh(join(t.dir, "restore.log"))}
[ -z "$out" ] || echo "-- the dump's statements" > "$out"
`,
      { mode: 0o755 },
    );
    const cli = join(t.app, "releases", "c4", "apps", "api", "dist", "storage");
    mkdirSync(cli, { recursive: true });
    writeFileSync(
      join(cli, "dump-seal-cli.js"),
      `const fs = require("node:fs"); const [c, dir, name, file] = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(join(t.dir, "keys-seen.log"))}, c + (process.env.CONSOLE_KMS_KEY ? " console key" : " no key") + "\\n");
if (c === "seal") { fs.writeFileSync(dir + "/" + name, Buffer.concat([Buffer.from("AEF1"), fs.readFileSync(file)])); fs.rmSync(file); }
else fs.writeFileSync(file, fs.readFileSync(dir + "/" + name).subarray(4));
`,
    );
    // The release's CLI gets the shared keys from their files (ADR 0481), as the API's unit has them.
    const r = t.run(
      `mkdir -p "$KEYS_DIR"; printf 'CONSOLE_KMS_KEY=%s\n' ${Buffer.alloc(32, 7).toString("base64")} > "$(key_file CONSOLE_KMS_KEY)"; BACKUP_DIR=${sh(join(t.dir, "backups"))}; out=$(app_dump c4); head -c 4 "$out"; echo; new=$APP_DIR/releases/c4 app_restore "$out"; ls "$BACKUP_DIR"`,
    );
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain("backup sealed (ADR 0448)");
    expect(readFileSync(join(t.dir, "keys-seen.log"), "utf8")).toBe("seal console key\nopen console key\n");
    expect(r.stdout.split("\n")[0]).toBe("AEF1");
    expect(readFileSync(join(t.dir, "restore.log"), "utf8")).toMatch(/from \S+\.dump\.plain\nPGDMP the schema/);
    // Only the sealed dump stays.
    expect(r.stdout.trim().split("\n").pop()).toMatch(/^\d{8}T\d{6}Z-c4\.dump$/);
  });

  describe("the backup before a migration covers every schema the database has", { timeout: 60_000 }, () => {
    /**
     * The release's dump-seal-cli.js for a commit: "three" says no seal key is set up yet (exit 3), "fail" writes a
     * partial file and fails, "ok" seals (AEF1 in front).
     */
    function sealCli(t: { app: string }, commit: string, mode: "three" | "fail" | "ok") {
      const cli = join(t.app, "releases", commit, "apps", "api", "dist", "storage");
      mkdirSync(cli, { recursive: true });
      writeFileSync(
        join(cli, "dump-seal-cli.js"),
        `const fs = require("node:fs"); const [c, dir, name, file] = process.argv.slice(2);
if (${JSON.stringify(mode)} === "three") process.exit(3);
if (${JSON.stringify(mode)} === "fail") { fs.writeFileSync(dir + "/" + name, "AEF1 half"); process.exit(1); }
if (c === "seal") { fs.writeFileSync(dir + "/" + name, Buffer.concat([Buffer.from("AEF1"), fs.readFileSync(file)])); fs.rmSync(file); }
else fs.writeFileSync(file, fs.readFileSync(dir + "/" + name).subarray(4));
`,
      );
    }

    function withDumps() {
      const t = setUp();
      const bin = join(t.dir, "bin");
      // pg_dump names the role and the schema it ran for in the file; pg_restore notes what it read.
      writeFileSync(
        join(bin, "pg_dump"),
        `#!/usr/bin/env bash
n=""; f=""
while [ $# -gt 0 ]; do [ "$1" = -n ] && n=$2; [ "$1" = -f ] && f=$2; shift; done
printf 'PGDMP schema=%s role=%s' "$n" "$PGUSER" > "$f"
echo "pg_dump -n $n as $PGUSER" >> ${sh(join(t.dir, "dumps.log"))}
`,
        { mode: 0o755 },
      );
      writeFileSync(
        join(bin, "pg_restore"),
        `#!/usr/bin/env bash
case " $* " in *" -l "*) printf '5; 2615 2200 SCHEMA - public pg_database_owner\\n6; 0 0 COMMENT - SCHEMA public pg_database_owner\\n7; 0 0 ACL - SCHEMA public pg_database_owner\\n8; 1259 1 TABLE public t academy_portal\\n'; exit 0 ;; esac
out=""; list=""; prev=""; for a; do [ "$prev" = -f ] && out=$a; [ "$prev" = -L ] && list=$a; prev=$a; done
for last; do :; done; { echo "from $last"; cat "$last"; echo; [ -z "$list" ] || { echo "list:"; cat "$list"; }; } >> ${sh(join(t.dir, "restore.log"))}
[ -z "$out" ] || echo "-- the dump's statements" > "$out"
`,
        { mode: 0o755 },
      );
      writeFileSync(
        join(t.dir, "admin.env"),
        "DATABASE_URL=postgres://academy_admin:Admin0rd12345678901234@10.20.30.20:5432/academy?sslmode=require\n",
      );
      writeFileSync(
        join(t.dir, "site.env"),
        "DATABASE_URL=postgres://academy_site:Site0rd123456789012345@10.20.30.20:5432/academy?sslmode=require\n",
      );
      const all = `BACKUP_ETC_DIR=${sh(join(t.dir, "etc"))} SCHEMAS="public platform admin site" BACKUP_DIR=${sh(join(t.dir, "backups"))} BACKUP_ADMIN_ENV=${sh(join(t.dir, "admin.env"))} BACKUP_SITE_ENV=${sh(join(t.dir, "site.env"))}`;
      // No seal key set up yet unless a test says otherwise: the dumps stay as they are (exit 3, ADR 0623).
      for (const commit of ["abcdef0123456789", "c4", "c5"]) sealCli(t, commit, "three");
      return { ...t, all };
    }

    it("dumps public, platform, admin and site, each as the role that owns it, in one set", () => {
      const t = withDumps();
      const r = t.run(`export ${t.all}; out=$(app_dump abcdef0123456789); echo "$out"; ls "$BACKUP_DIR"`);
      expect(r.status, r.stderr).toBe(0);
      expect(readFileSync(join(t.dir, "dumps.log"), "utf8").trim().split("\n")).toEqual([
        "pg_dump -n public as academy_portal",
        "pg_dump -n platform as academy_admin",
        "pg_dump -n admin as academy_admin",
        "pg_dump -n site as academy_site",
      ]);
      const [out, ...files] = r.stdout.trim().split("\n");
      expect(out).toMatch(/\/\d{8}T\d{6}Z-abcdef012345\.dump$/);
      const stem = /(\d{8}T\d{6}Z-abcdef012345)/.exec(out ?? "")![1];
      expect(files.sort()).toEqual(
        [`${stem}.dump`, `${stem}.platform.dump`, `${stem}.admin.dump`, `${stem}.site.dump`].sort(),
      );
      // Never the password on a command line.
      for (const line of readFileSync(join(t.dir, "db.log"), "utf8")
        .split("\n")
        .filter((l) => l.startsWith("ARGS "))) {
        expect(line).not.toMatch(/Pw0rd|Admin0rd|Site0rd/);
      }
      expect(r.stderr).toContain("Backup of the schema platform");
    });

    it("seals every dump of the set", () => {
      const t = withDumps();
      sealCli(t, "c4", "ok");
      const r = t.run(
        `export ${t.all}; app_dump c4 >/dev/null; for f in "$BACKUP_DIR"/*; do echo "$(head -c 4 "$f") $(basename "$f")"; done`,
      );
      expect(r.status, r.stderr).toBe(0);
      const lines = r.stdout.trim().split("\n");
      expect(lines).toHaveLength(4);
      for (const l of lines) expect(l).toMatch(/^AEF1 /);
    });

    it("keeps the dumps unsealed only where no seal key is set up yet, and says so loudly with what to do", () => {
      const t = withDumps();
      const r = t.run(`export ${t.all}; app_dump c4 >/dev/null; ls "$BACKUP_DIR" | wc -l`);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout.trim()).toBe("4");
      expect(r.stderr).toContain("!! UNSEALED BACKUP:");
      expect(r.stderr).toContain("set up the seal key (FILES_ENCRYPTION=on");
    });

    it("stops before the migrations when the seal fails, and keeps no dump and no partial file", () => {
      const t = withDumps();
      sealCli(t, "c4", "fail");
      const r = t.run(`export ${t.all}; app_dump c4 || echo "rc=$?"; ls -A "$BACKUP_DIR" | wc -l`);
      expect(r.stdout).toContain("rc=1");
      expect(r.stdout.trim().split("\n").pop()).toBe("0");
      expect(r.stderr).toContain("couldn't be sealed (dump-seal-cli.js exit 1): it is removed");
      expect(r.stderr).toContain("!! not migrating: no backup is kept unsealed");
    });

    it("stops when the release has no dump-seal-cli.js, keeping nothing unsealed", () => {
      const t = withDumps();
      rmSync(join(t.app, "releases", "c4", "apps"), { recursive: true, force: true });
      const r = t.run(`export ${t.all}; app_dump c4 || echo "rc=$?"; ls -A "$BACKUP_DIR" | wc -l`);
      expect(r.stdout).toContain("rc=1");
      expect(r.stdout.trim().split("\n").pop()).toBe("0");
      expect(r.stderr).toContain("has no dump-seal-cli.js");
    });

    it("stops before the migrations, leaving nothing behind, when a schema's owner has no settings here", () => {
      const t = withDumps();
      const r = t.run(
        `export ${t.all} BACKUP_SITE_ENV=${sh(join(t.dir, "nope.env"))}; app_dump c4 || echo "rc=$?"; ls "$BACKUP_DIR" | wc -l`,
      );
      expect(r.stdout).toContain("rc=1");
      expect(r.stderr).toMatch(/the schema site is in the database, but its owner's settings aren't on this server/);
      expect(r.stderr).toContain("BACKUP_SITE_ENV");
      expect(r.stdout.trim().split("\n").pop()).toBe("0");
    });

    it("goes on without a schema only when it is named in BACKUP_SKIP_SCHEMAS, and says so", () => {
      const t = withDumps();
      const r = t.run(
        `export ${t.all} BACKUP_SITE_ENV=${sh(join(t.dir, "nope.env"))} BACKUP_SKIP_SCHEMAS=site; out=$(app_dump c4); ls "$BACKUP_DIR"`,
      );
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).toContain("the schema site is NOT backed up");
      expect(r.stdout).not.toMatch(/\.site\.dump/);
      expect(r.stdout).toMatch(/\.platform\.dump/);
    });

    it("names both of the console's schemas when its settings aren't here", () => {
      const t = withDumps();
      const r = t.run(`export ${t.all} BACKUP_ADMIN_ENV=${sh(join(t.dir, "nope.env"))}; app_dump c4 || echo "rc=$?"`);
      expect(r.stdout).toContain("rc=1");
      expect(r.stderr).toContain('BACKUP_SKIP_SCHEMAS="platform admin"');
    });

    it("skips the console's schemas when it runs elsewhere, and backs them up once its settings are here", () => {
      const t = withDumps();
      const elsewhere = t.run(
        `export ${t.all} BACKUP_ADMIN_ENV=${sh(join(t.dir, "nope.env"))} BACKUP_SKIP_SCHEMAS="platform admin"; out=$(app_dump c4); ls "$BACKUP_DIR"`,
      );
      expect(elsewhere.status, elsewhere.stderr).toBe(0);
      expect(elsewhere.stderr).toContain("the schema platform is NOT backed up");
      expect(elsewhere.stderr).toContain("the schema admin is NOT backed up");
      expect(elsewhere.stdout).not.toMatch(/\.(platform|admin)\.dump/);
      // The console installed on this server later: its settings are here, so its schemas are dumped again.
      const here = t.run(`export ${t.all} BACKUP_SKIP_SCHEMAS="platform admin"; out=$(app_dump c5); ls "$BACKUP_DIR"`);
      expect(here.status, here.stderr).toBe(0);
      expect(here.stderr).not.toContain("NOT backed up");
      expect(here.stdout).toMatch(/-c5\.platform\.dump/);
      expect(here.stdout).toMatch(/-c5\.admin\.dump/);
    });

    it("goes on without a skipped schema whose dump fails although its owner's settings are here", () => {
      const t = withDumps();
      writeFileSync(
        join(t.dir, "bin", "pg_dump"),
        `#!/usr/bin/env bash\nwhile [ $# -gt 0 ]; do [ "$1" = -n ] && n=$2; [ "$1" = -f ] && f=$2; shift; done\n[ "$n" = admin ] && exit 1\necho x > "$f"\n`,
        { mode: 0o755 },
      );
      const r = t.run(`export ${t.all} BACKUP_SKIP_SCHEMAS="platform admin"; out=$(app_dump c4); ls "$BACKUP_DIR"`);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).toContain("the backup of the schema admin failed: going on without it");
      expect(r.stdout).toMatch(/\.platform\.dump/);
      expect(r.stdout).not.toMatch(/\.admin\.dump/);
    });

    it("never skips public, and stops when a dump fails", () => {
      const t = withDumps();
      const bin = join(t.dir, "bin");
      writeFileSync(
        join(bin, "pg_dump"),
        `#!/usr/bin/env bash\nwhile [ $# -gt 0 ]; do [ "$1" = -n ] && n=$2; [ "$1" = -f ] && f=$2; shift; done\n[ "$n" = admin ] && exit 1\necho x > "$f"\n`,
        { mode: 0o755 },
      );
      const r = t.run(
        `export ${t.all} BACKUP_SKIP_SCHEMAS="public"; app_dump c4 || echo "rc=$?"; ls "$BACKUP_DIR" | wc -l`,
      );
      expect(r.stdout).toContain("rc=1");
      expect(r.stderr).toContain("the backup of the schema admin failed: not migrating");
      // The public dump was made (skip doesn't apply to it); the failed set is removed whole.
      expect(r.stdout.trim().split("\n").pop()).toBe("0");
    });

    it("keeps the last five sets, each with its other schemas' dumps, and no orphans of older ones", () => {
      const t = withDumps();
      const script = [
        `export ${t.all}`,
        `mkdir -p "$BACKUP_DIR"`,
        `for i in 1 2 3 4 5 6 7; do s=$BACKUP_DIR/2026010\${i}T000000Z-aaaaaaaaaaaa; for e in dump platform.dump admin.dump site.dump; do echo x > "$s.$e"; touch -d "2026-01-0\${i}" "$s.$e"; done; done`,
        `app_prune_dumps`,
        `ls "$BACKUP_DIR" | wc -l; ls "$BACKUP_DIR" | grep -c '2026010[12]' || true; app_dumps | head -1`,
      ].join("\n");
      const r = t.run(script);
      expect(r.status, r.stderr).toBe(0);
      const lines = r.stdout.trim().split("\n");
      expect(lines[0]).toBe("20");
      expect(lines[1]).toBe("0");
      expect(lines[2]).toMatch(/2026010 7T000000Z|20260107T000000Z-aaaaaaaaaaaa\.dump$/);
    });

    it("puts back only the schema public, and names the other schemas' dumps beside it", () => {
      const t = withDumps();
      const r = t.run(
        `export ${t.all}; out=$(app_dump c4); new=$APP_DIR/releases/c4 app_restore "$out"; cat ${sh(join(t.dir, "restore.log"))}`,
      );
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain("the schema public is as before the update");
      expect(r.stdout).toMatch(
        /the other schemas weren't touched; their dumps of that moment:.*\.platform\.dump.*\.admin\.dump.*\.site\.dump/,
      );
      // pg_restore made the statements once, for the schema public as the portal's role, without the schema's own entries (the
      // role doesn't own the schema: "must be owner of schema public").
      expect(r.stdout.match(/^from /gm)).toHaveLength(1);
      expect(r.stdout).toContain("PGDMP schema=public role=academy_portal");
      expect(r.stdout).toContain("8; 1259 1 TABLE public t academy_portal");
      expect(r.stdout).not.toMatch(/SCHEMA - public|COMMENT - SCHEMA public|ACL - SCHEMA public/);
      // psql ran them in one transaction, after dropping what the portal's role owns in public (also what the failed update made).
      const db = readFileSync(join(t.dir, "db.log"), "utf8");
      const restore = db.split("\n").filter((l) => l.startsWith("ARGS ") && l.includes("--single-transaction"));
      expect(restore).toHaveLength(1);
      expect(restore[0]).toMatch(/-v ON_ERROR_STOP=1 --single-transaction -d \S+ -c do \$\$ declare r record;/);
      expect(db).toContain("c.relowner = current_user::regrole");
    });
  });

  it("is where deploy/update.sh hands over when the settings name APP_DIR", () => {
    const update = shellText(root, "deploy/update.sh");
    expect(update).toMatch(
      /if \[ -n "\$\{APP_DIR:-\}" \][^\n]*\n[^\n]*\n[\s\S]{0,200}\. "\$dir\/deploy\/app-update\.sh"/,
    );
    expect(update).toContain('if [ -n "$rollback" ]; then app_rollback; else app_main "$wanted" "$bundle"; fi');
    const app = readFileSync(`${root}deploy/app-update.sh`, "utf8");
    // Before the migrations: a dump of the schema public when any are pending; after a failure, back.
    expect(app).toMatch(/pending=\$\(app_pending "\$new"\)[\s\S]*dump=\$\(app_dump "\$target"\)[\s\S]*migrate-cli\.js/);
    // After them the lab images' templates from the release (ADR 0493), as the checkout's deploy does; a failure only warns.
    expect(app).toMatch(
      /migrate-cli\.js[\s\S]*cd "\$new\/apps\/api" && api_node dist\/labs\/lab-templates-cli\.js\) \|\|\n\s*warn "/,
    );
    expect(app).toMatch(/Not healthy: going back[\s\S]*app_restore "\$dump"[\s\S]*app_switch "\$previous"/);
  });

  it("runs only the API's programs its build makes (tsup entries)", () => {
    // A program the update calls that isn't an entry is never built: the call fails with "Cannot find
    // module" and the update goes on (as the lab templates did until ADR 0493's fix).
    const tsup = readFileSync(`${root}apps/api/tsup.config.ts`, "utf8");
    const called = new Set<string>();
    for (const f of ["deploy/update.sh", "deploy/app-update.sh", "install.sh"]) {
      for (const m of shellText(root, f).matchAll(/\bdist\/([\w/-]+-cli)\.js/g)) called.add(m[1]!);
    }
    expect(called).toContain("labs/lab-templates-cli");
    for (const p of called) {
      expect(existsSync(`${root}apps/api/src/${p}.ts`), p).toBe(true);
      expect(tsup, p).toContain(`"src/${p}.ts"`);
    }
  });
});
