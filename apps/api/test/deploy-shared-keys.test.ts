import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { shellText } from "./shell-text.js";

/**
 * The installers and updates the same in the console, the portal and the website (ADR
 * 0481): one file per shared key under /etc/academy/keys (deploy/keys.sh), which the console makes and
 * the portal only reads; the answers of an earlier run as the next run's defaults (deploy/answers.sh);
 * deploy/update.sh never pulls (HEAD or a given commit, compared with origin/main); --db-setup asks only the
 * database's questions. Run in bash with stand-ins for systemctl, node and psql.
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const sh = (p: string) => p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
/** A path quoted for bash (temporary folders may have spaces). */
const q = (p: string) => `'${sh(p)}'`;
const text = (file: string) => readFileSync(`${root}${file}`, "utf8").replace(/\r\n/g, "\n");
const KEY_A = Buffer.alloc(32, 1).toString("base64");
const KEY_B = Buffer.alloc(32, 2).toString("base64");
const KEY_C = Buffer.alloc(32, 3).toString("base64");

/** update.sh's functions, without its main, beside its keys.sh and the other files it sources from its own folder. */
function updateFunctions(dir: string) {
  mkdirSync(join(dir, "deploy", "host-probe"), { recursive: true });
  for (const f of ["keys.sh", "edge-tls.sh", "dump-notice.sh", "ui.sh", "host-probe/log-retention.sh"])
    copyFileSync(`${root}deploy/${f}`, join(dir, "deploy", f));
  writeFileSync(
    join(dir, "deploy", "update-functions.sh"),
    shellText(root, "deploy/update.sh").replace(/\nmain "\$@"; exit \$\?\n?$/, "\n"),
  );
  return join(dir, "deploy", "update-functions.sh");
}

function run(script: string, env: Record<string, string> = {}, arg0 = "bash") {
  return spawnSync(bash, ["-c", `set -euo pipefail\n${script}`, arg0], {
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", ...env },
    input: "",
  });
}

// Every case runs many short shell processes: Git Bash on Windows starts each slowly (cases went past the
// 15 s of a developer machine there, by turns), so 60 s, as deploy-data-dir.test.ts and the db-setup cases below.
describe("deploy/update.sh: the shared keys (deploy/keys.sh)", { timeout: 60_000 }, () => {
  function setUp() {
    const dir = mkdtempSync(join(tmpdir(), "shared-keys-"));
    const functions = updateFunctions(dir);
    const keys = join(dir, "keys");
    const unit = join(dir, "Academy-api.service");
    writeFileSync(
      unit,
      "[Unit]\nDescription=Academy portal API\n\n[Service]\nWorkingDirectory=/opt/academy/portal/current/apps/api\nEnvironmentFile=/etc/Academy-api.env\nExecStart=/usr/local/bin/node dist/main.js\n",
    );
    const apiEnv = join(dir, "api.env");
    const adminEnv = join(dir, "admin.env");
    const go = (script: string) =>
      run(
        [
          `. ${q(functions)}`,
          `systemctl() { case "$1" in show) echo ${q(unit)} ;; daemon-reload) echo daemon-reload >> ${q(join(dir, "systemd.log"))} ;; esac; }`,
          `env_file=${q(apiEnv)} api_service=Academy-api.service`,
          script,
        ].join("\n"),
        { ACADEMY_KEYS_DIR: sh(keys), ACADEMY_ADMIN_ENV: sh(adminEnv) },
      );
    const keyFile = (name: string) => {
      const f = join(keys, name);
      return existsSync(f) ? readFileSync(f, "utf8") : "";
    };
    const setKey = (file: string, name: string, value: string) => {
      mkdirSync(keys, { recursive: true });
      writeFileSync(join(keys, file), `${name}=${value}\n`, { mode: 0o600 });
    };
    return { dir, apiEnv, adminEnv, unit, go, keyFile, setKey };
  }

  it("takes the API's copies over once, drops them from its settings and gives the unit the key files", () => {
    const t = setUp();
    writeFileSync(
      t.apiEnv,
      `NODE_ENV=production\nCONSOLE_KMS_KEY=${KEY_A}\nMAIL_SETTINGS_KEY=${KEY_B}\nJWT_SECRET=x\n`,
    );
    const r = t.go("shared_keys");
    expect(r.status, r.stderr).toBe(0);
    expect(t.keyFile("console-kms-key.env")).toContain(`CONSOLE_KMS_KEY=${KEY_A}\n`);
    expect(t.keyFile("mail-settings-key.env")).toContain(`MAIL_SETTINGS_KEY=${KEY_B}\n`);
    const env = readFileSync(t.apiEnv, "utf8");
    expect(env).not.toMatch(/CONSOLE_KMS_KEY|MAIL_SETTINGS_KEY/);
    expect(env).toContain("JWT_SECRET=x");
    const unit = readFileSync(t.unit, "utf8");
    // After the API's settings, one line per key file, and systemd reloaded.
    expect(unit).toMatch(
      /EnvironmentFile=\/etc\/Academy-api\.env\nEnvironmentFile=[^\n]+\/keys\/console-kms-key\.env\nEnvironmentFile=[^\n]+\/keys\/mail-settings-key\.env\nExecStart=/,
    );
    expect(readFileSync(join(t.dir, "systemd.log"), "utf8")).toContain("daemon-reload");
    // A second run changes nothing and reloads nothing.
    const again = t.go(`rm -f ${q(join(t.dir, "systemd.log"))}; shared_keys`);
    expect(again.status, again.stderr).toBe(0);
    expect(readFileSync(t.unit, "utf8")).toBe(unit);
    expect(existsSync(join(t.dir, "systemd.log"))).toBe(false);
  });

  it("writes the identity pepper the API derived so far into its settings once (ADR 0619)", () => {
    const t = setUp();
    t.setKey("console-kms-key.env", "CONSOLE_KMS_KEY", KEY_A);
    t.setKey("mail-settings-key.env", "MAIL_SETTINGS_KEY", KEY_B);
    // As systemd reads it: quotes around the value are not part of it; no line end after the last line.
    writeFileSync(t.apiEnv, 'NODE_ENV=production\nJWT_SECRET="old root secret"');
    const r = t.go("shared_keys");
    expect(r.status, r.stderr).toBe(0);
    const pepper = createHash("sha256").update("identity:old root secret").digest("hex");
    const env = readFileSync(t.apiEnv, "utf8");
    expect(env).toBe(`NODE_ENV=production\nJWT_SECRET="old root secret"\nIDENTITY_PEPPER=${pepper}\n`);
    // Once: a second run, or settings with a pepper of their own, keep it as it is.
    expect(t.go("shared_keys").status).toBe(0);
    expect(readFileSync(t.apiEnv, "utf8")).toBe(env);
    const own = "JWT_SECRET=x\nIDENTITY_PEPPER=my-own-pepper-0123456789\n";
    writeFileSync(t.apiEnv, own);
    expect(t.go("shared_keys").status).toBe(0);
    expect(readFileSync(t.apiEnv, "utf8")).toBe(own);
  });

  it("takes them over from an older console's admin.env when the API has none", () => {
    const t = setUp();
    writeFileSync(t.apiEnv, "NODE_ENV=production\n");
    writeFileSync(t.adminEnv, `CONSOLE_KMS_KEY=${KEY_A}\nMAIL_SETTINGS_KEY=${KEY_B}\n`);
    const r = t.go("shared_keys");
    expect(r.status, r.stderr).toBe(0);
    expect(t.keyFile("console-kms-key.env")).toContain(`CONSOLE_KMS_KEY=${KEY_A}`);
    expect(t.keyFile("mail-settings-key.env")).toContain(`MAIL_SETTINGS_KEY=${KEY_B}`);
    // The console's own settings are the console's update's to clean up.
    expect(readFileSync(t.adminEnv, "utf8")).toContain("CONSOLE_KMS_KEY=");
  });

  it("stops when a copy differs from its key file, and leaves the copy where it is", () => {
    const t = setUp();
    writeFileSync(t.apiEnv, `CONSOLE_KMS_KEY=${KEY_C}\nMAIL_SETTINGS_KEY=${KEY_B}\n`);
    t.setKey("console-kms-key.env", "CONSOLE_KMS_KEY", KEY_A);
    t.setKey("mail-settings-key.env", "MAIL_SETTINGS_KEY", KEY_B);
    const r = t.go("shared_keys");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/CONSOLE_KMS_KEY in [^\n]+ differs from [^\n]+console-kms-key\.env/);
    expect(r.stderr).toMatch(/differs from its file/);
    expect(readFileSync(t.apiEnv, "utf8")).toContain(`CONSOLE_KMS_KEY=${KEY_C}`);
    expect(t.keyFile("console-kms-key.env")).toContain(`CONSOLE_KMS_KEY=${KEY_A}`);
  });

  it("never makes a key: without the console's it stops and says to update the console first", () => {
    const t = setUp();
    writeFileSync(t.apiEnv, `NODE_ENV=production\nMAIL_SETTINGS_KEY=${KEY_B}\n`);
    const r = t.go("shared_keys");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("update the admin console first");
    expect(t.keyFile("console-kms-key.env")).toBe("");
    // The copy it had stays in the settings until the console's key is there too.
    expect(readFileSync(t.apiEnv, "utf8")).toContain("MAIL_SETTINGS_KEY=");
    expect(shellText(root, "deploy/update.sh")).not.toMatch(/CONSOLE_KMS_KEY[^\n]*openssl rand/);
    expect(text("deploy/app-update.sh")).not.toMatch(/openssl rand/);
  });

  it("starts every node of the update with the API's settings and the key files", () => {
    const t = setUp();
    writeFileSync(t.apiEnv, "NODE_ENV=production\n");
    t.setKey("console-kms-key.env", "CONSOLE_KMS_KEY", KEY_A);
    t.setKey("mail-settings-key.env", "MAIL_SETTINGS_KEY", KEY_B);
    const r = t.go(`node() { printf '%s\\n' "$@"; }; api_node dist/db/migrate-cli.js`);
    expect(r.status, r.stderr).toBe(0);
    const args = r.stdout.trim().split("\n");
    expect(args[0]).toBe(`--env-file=${sh(t.apiEnv)}`);
    expect(args[1]).toMatch(/^--env-file=[^\n]+\/keys\/console-kms-key\.env$/);
    expect(args[2]).toMatch(/^--env-file=[^\n]+\/keys\/mail-settings-key\.env$/);
    expect(args[3]).toBe("dist/db/migrate-cli.js");
    // No node of the update starts with the API's settings alone.
    for (const file of ["deploy/update.sh", "deploy/app-update.sh"]) {
      const calls = shellText(root, file)
        .split("\n")
        .filter(
          (l) => !/^\s*#/.test(l) && /node --env-file="\$env_file"/.test(l) && !/echo "!!|warn "|err "|fail "/.test(l),
        );
      expect(
        calls.filter((l) => !/^\s*local args=/.test(l)),
        file,
      ).toEqual([]);
    }
    expect(text("deploy/lab-tunnel-sync.sh")).toMatch(
      /--env-file="\$keys_dir\/console-kms-key\.env" --env-file="\$keys_dir\/mail-settings-key\.env"/,
    );
    expect(text("deploy/install-portals.sh")).toContain(
      '--env-file="$(key_file CONSOLE_KMS_KEY)" --env-file="$(key_file MAIL_SETTINGS_KEY)"',
    );
  });

  it("finds the API's settings among its unit's files, not a key file", () => {
    const fn = shellText(root, "deploy/update.sh");
    const at = fn.indexOf("\napi_env_file() {");
    expect(fn.slice(at, fn.indexOf("\n}\n", at))).toContain('grep -v "^$KEYS_DIR/" | head -1');
  });

  it("does the keys in both paths, before anything is built", () => {
    const update = shellText(root, "deploy/update.sh");
    const app = text("deploy/app-update.sh");
    expect(update.indexOf("  shared_keys\n")).toBeGreaterThan(0);
    expect(update.indexOf("  shared_keys\n")).toBeLessThan(update.indexOf('  if deploy "$target"; then'));
    expect(app.indexOf("  shared_keys\n")).toBeGreaterThan(0);
    expect(app.indexOf("  shared_keys\n")).toBeLessThan(app.indexOf("$pnpm install --frozen-lockfile"));
  });
});

describe("deploy/update.sh and git: HEAD or the given commit, never pulled", () => {
  function setUp() {
    const dir = mkdtempSync(join(tmpdir(), "update-git-"));
    const functions = updateFunctions(dir);
    const origin = join(dir, "origin.git");
    const work = join(dir, "work");
    const git = (args: string | string[], cwd = work) => {
      const list = typeof args === "string" ? args.split(" ") : args;
      const r = spawnSync("git", ["-c", "user.email=ci@academy.test", "-c", "user.name=CI", ...list], {
        cwd,
        encoding: "utf8",
      });
      if (r.status !== 0) throw new Error(`git ${args}: ${r.stderr}`);
      return r.stdout.trim();
    };
    spawnSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
    spawnSync("git", ["init", "-q", "-b", "main", work]);
    git(["remote", "add", "origin", origin]);
    for (const n of ["one", "two"]) {
      writeFileSync(join(work, n), n);
      git(`add ${n}`);
      git(`commit -q -m ${n}`);
    }
    git("push -q origin main");
    git("fetch -q origin");
    const go = (script: string) =>
      run([`. ${q(functions)}`, `cd ${q(work)}; dir=$PWD branch=main git=git`, script].join("\n"));
    return { dir, work, origin, git, go };
  }

  it("deploys HEAD when it is origin/main, and says what first", () => {
    const t = setUp();
    const r = t.go('deploy_target "" ""; echo "target=$target"');
    expect(r.status, r.stderr).toBe(0);
    const head = t.git("rev-parse HEAD");
    expect(r.stdout).toContain(`Deploying ${head.slice(0, 7)} two`);
    expect(r.stdout).toContain(`target=${head}`);
  });

  it("stops when the checkout is behind origin/main: git pull first, nothing pulled", () => {
    const t = setUp();
    const head = t.git("rev-parse HEAD");
    // origin moves on without this checkout (another clone pushes).
    const other = join(t.dir, "other");
    spawnSync("git", ["clone", "-q", t.origin, other]);
    writeFileSync(join(other, "three"), "3");
    t.git("add three", other);
    t.git("commit -q -m three", other);
    t.git("push -q origin main", other);
    // The administrator fetched without merging: origin/main in the checkout is ahead of HEAD.
    t.git("fetch -q origin");
    const r = t.go('deploy_target "" ""');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("this checkout is 1 commits behind origin/main: git pull first");
    expect(t.git("rev-parse HEAD")).toBe(head);
    expect(t.git("symbolic-ref HEAD")).toBe("refs/heads/main");
  });

  it("stops when HEAD has commits that aren't on origin/main", () => {
    const t = setUp();
    writeFileSync(join(t.work, "local"), "l");
    t.git("add local");
    t.git("commit -q -m local");
    const r = t.go('deploy_target "" ""');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("HEAD isn't on origin/main");
  });

  it("deploys a given commit only when it is on origin/main", () => {
    const t = setUp();
    const first = t.git("rev-parse HEAD~1");
    const r = t.go(`deploy_target ${first.slice(0, 12)} ""; echo "target=$target"`);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`target=${first}`);
    expect(r.stdout).toContain(`Deploying ${first.slice(0, 7)} one`);
    writeFileSync(join(t.work, "local"), "l");
    t.git("add local");
    t.git("commit -q -m local");
    const local = t.git("rev-parse HEAD");
    const off = t.go(`deploy_target ${local} ""`);
    expect(off.status).not.toBe(0);
    expect(off.stderr).toContain(`${local} isn't on origin/main`);
  });

  it("never reaches origin: what origin has since the administrator's pull changes nothing, no credentials asked", () => {
    const t = setUp();
    const head = t.git("rev-parse HEAD");
    const other = join(t.dir, "other");
    spawnSync("git", ["clone", "-q", t.origin, other]);
    writeFileSync(join(other, "three"), "3");
    t.git("add three", other);
    t.git("commit -q -m three", other);
    t.git("push -q origin main", other);
    // An origin that would ask for a login isn't touched either.
    t.git(["remote", "set-url", "origin", "https://git.invalid/needs-a-login.git"]);
    const r = t.go('deploy_target "" ""; echo "target=$target"');
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`target=${head}`);
    expect(r.stdout).not.toContain("could not reach origin");
  });

  it("deploys the checkout as it is when it has no origin/main to compare with", () => {
    const t = setUp();
    t.git("update-ref -d refs/remotes/origin/main");
    const r = t.go('deploy_target "" ""; echo "target=$target"');
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("!! no origin/main in this checkout to compare with: deploying the checkout as it is");
    expect(r.stdout).toContain(`target=${t.git("rev-parse HEAD")}`);
    expect(t.go(`deploy_target ${t.git("rev-parse HEAD")} ""`).status).not.toBe(0);
  });

  it("is back on its branch after building another commit, also when the update stops", () => {
    const t = setUp();
    const app = q(`${root}deploy/app-update.sh`);
    const r = t.go(
      `. "${app}"; app_back=$($git symbolic-ref -q --short HEAD) app_back_dir=$dir; trap app_checkout_back EXIT; $git checkout --quiet --detach HEAD~1; fail "the build failed"`,
    );
    expect(r.status).not.toBe(0);
    expect(t.git("symbolic-ref HEAD")).toBe("refs/heads/main");
    expect(t.git("rev-parse HEAD")).toBe(t.git("rev-parse origin/main"));
    // Neither path pulls, nor moves main to origin/main.
    expect(text("deploy/app-update.sh")).not.toMatch(/checkout --quiet -B "\$branch"/);
    expect(text("deploy/app-update.sh")).not.toMatch(/\$\{wanted:-origin/);
    expect(shellText(root, "deploy/update.sh")).not.toMatch(
      /\$\{wanted:-origin|\$git pull|\$git checkout --quiet -B "\$branch" "origin/,
    );
    // Nor fetches: the Git server is never reached, so no credentials are asked (owner, 28.11.2026). The only
    // fetch left reads a bundle file from stdin (receive_bundle).
    for (const file of ["deploy/update.sh", "deploy/app-update.sh"]) {
      expect(shellText(root, file)).not.toMatch(/\$git fetch (?!--quiet "\$file")|\$git (pull|ls-remote|remote)( |$)/m);
    }
    expect(shellText(root, "install.sh")).not.toMatch(/git -C "\$here" (fetch|pull)/);
  });
});

describe("install.sh: the shared keys and the answers", () => {
  const script = shellText(root, "install.sh");
  const body = (name: string) => {
    const at = script.indexOf(`\n${name}() {`);
    return script.slice(at, script.indexOf("\n}\n", at + 1));
  };

  it("asks no CONSOLE_KMS_KEY_FILE, needs the console's key files, and writes no key into the API's settings", () => {
    expect(script).not.toContain("CONSOLE_KMS_KEY_FILE");
    expect(body("ask_db")).toContain("shared_keys_ready");
    expect(body("shared_keys_ready")).toContain("keys_ready $KEYS_SHARED");
    expect(body("shared_keys_ready")).toContain("install or update the admin console first");
    expect(body("shared_keys_ready")).toContain("copy $KEYS_DIR from the console's server, root only");
    const settings = body("write_settings");
    // Natively none; Docker has no key files and keeps its own in its api.env.
    expect(settings).not.toMatch(/^CONSOLE_KMS_KEY=|^MAIL_SETTINGS_KEY=/m);
    expect(settings).toMatch(
      /\[ "\$INSTALL_MODE" = native \] \|\|\n\s+printf [^\n]*"CONSOLE_KMS_KEY=\$CONSOLE_KMS_KEY"/,
    );
    expect(body("secrets")).toMatch(
      /if \[ "\$INSTALL_MODE" = docker \]; then\n\s+\[ -n "\$\{CONSOLE_KMS_KEY:-\}" \] \|\| CONSOLE_KMS_KEY=\$\(openssl rand/,
    );
  });

  it("gives the API's unit both key files after its settings", () => {
    const start = script.indexOf("cat > /etc/systemd/system/Academy-api.service <<EOF");
    const unit = script.slice(start, script.indexOf("\nEOF", start));
    expect(unit).toMatch(
      /EnvironmentFile=\$ENV_FILE\n#[^\n]*\nEnvironmentFile=\$\(key_file CONSOLE_KMS_KEY\)\nEnvironmentFile=\$\(key_file MAIL_SETTINGS_KEY\)\n/,
    );
  });

  it("asks through deploy/answers.sh and has no answer() or maybe() of its own", () => {
    expect(script).toContain('. "$here/deploy/answers.sh"');
    expect(script).toContain('. "$here/deploy/keys.sh"');
    expect(script).not.toMatch(/\n(answer|maybe)\(\) \{/);
    // The update's line is the same in every installer's summary and message.
    expect(script).toContain("sudo git -C %s pull --ff-only && sudo %s/deploy/update.sh");
    expect(body("docker_update")).not.toMatch(/git -C "\$here" pull/);
    // Behind origin/main only on purpose (--older): the way back for Docker, as rollback is natively.
    expect(body("docker_update")).toMatch(/if \[ "\$behind" != 0 \] && \[ -z "\$older" \]; then\n\s+fail /);
    expect(body("main")).toContain('docker_update "$older"');
  });
});

// Each test starts bash with stand-ins: on Windows under a whole run more than the local 15 s.
describe("install.sh --db-setup: only the database's questions, the defaults from before", { timeout: 60_000 }, () => {
  function setUp() {
    const dir = mkdtempSync(join(tmpdir(), "db-setup-answers-"));
    mkdirSync(join(dir, "deploy", "db"), { recursive: true });
    mkdirSync(join(dir, "deploy", "host-probe"), { recursive: true });
    const parts = ["deploy/answers.sh", "deploy/keys.sh", "deploy/edge-tls.sh", "deploy/db/ask.sh", "deploy/ui.sh"];
    for (const f of [...parts, "deploy/host-probe/log-retention.sh"]) copyFileSync(`${root}${f}`, join(dir, f));
    writeFileSync(join(dir, "install-functions.sh"), shellText(root, "install.sh").replace(/^main "\$@"\n?$/m, ""));
    // The setup itself stands in: it shows what it was given.
    writeFileSync(
      join(dir, "deploy", "db", "setup.sh"),
      'echo "setup DB_HOST=$DB_HOST DB_PORT=$DB_PORT DB_NAME=$DB_NAME DB_SSLMODE=$DB_SSLMODE CA=${DB_CA_FILE:-} CONFIG_DIR=$CONFIG_DIR"\n',
    );
    const bin = join(dir, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "psql"), "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
    const answers = join(dir, "answers.env");
    const config = join(dir, "portal");
    mkdirSync(config);
    const go = (env: Record<string, string> = {}) =>
      run(
        [
          '. "$0"',
          // Every question it asks, by name (the answers file's answer, wrapped).
          `eval "orig_$(declare -f answer)"; answer() { echo "asked $1" >> ${q(join(dir, "asked.log"))}; orig_answer "$@"; }`,
          `eval "orig_$(declare -f maybe)"; maybe() { echo "asked $1" >> ${q(join(dir, "asked.log"))}; orig_maybe "$@"; }`,
          `ENV_FILE=${q(join(dir, "api.env"))} CONFIG_DIR=${q(config)}`,
          "db_setup_only",
        ].join("\n"),
        { PATH: `${sh(bin)}:${process.env.PATH}`, ACADEMY_ANSWERS_FILE: sh(answers), ...env },
        sh(join(dir, "install-functions.sh")),
      );
    const asked = () => readFileSync(join(dir, "asked.log"), "utf8").trim().split("\n");
    // A CA file of the database server's own, for a database on another machine.
    const ca = sh(join(dir, "db-ca.crt"));
    writeFileSync(join(dir, "db-ca.crt"), "-----BEGIN CERTIFICATE-----\n");
    return { dir, answers, config, go, asked, ca };
  }

  it("asks only the database's questions", () => {
    const t = setUp();
    const r = t.go({ DB_HOST: "10.0.0.5", DB_SSL_CA_FILE: t.ca });
    expect(r.status, r.stderr).toBe(0);
    expect(t.asked()).toEqual([
      "asked DB_HOST",
      "asked DB_PORT",
      "asked DB_NAME",
      "asked DB_SSLMODE",
      "asked DB_SSL_CA_FILE",
      "asked DB_ADMIN_USER",
    ]);
    // Another machine: verify-full, with its CA (ADR 0615).
    expect(r.stdout).toContain(`setup DB_HOST=10.0.0.5 DB_PORT=5432 DB_NAME=academy DB_SSLMODE=verify-full CA=${t.ca}`);
  });

  it("refuses require or disable for a database on another machine", () => {
    const t = setUp();
    for (const mode of ["require", "disable"]) {
      const r = t.go({ DB_HOST: "10.0.0.5", DB_SSLMODE: mode });
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain(
        `DB_SSLMODE=${mode}: the database server 10.0.0.5 is another machine, so only verify-full`,
      );
    }
  });

  it("takes a second run's defaults from the answers of the first (answers.env, no secrets)", () => {
    const t = setUp();
    const first = t.go({
      DB_HOST: "10.0.0.5",
      DB_PORT: "6432",
      DB_NAME: "learn",
      DB_ADMIN_USER: "admin",
      DB_SSL_CA_FILE: t.ca,
    });
    expect(first.status, first.stderr).toBe(0);
    const kept = readFileSync(t.answers, "utf8");
    expect(kept).toContain("DB_HOST=10.0.0.5\n");
    expect(kept).not.toMatch(/PASSWORD/);
    const second = t.go();
    expect(second.status, second.stderr).toBe(0);
    expect(second.stdout).toContain("setup DB_HOST=10.0.0.5 DB_PORT=6432 DB_NAME=learn DB_SSLMODE=verify-full");
  });

  it("takes its defaults from the portal's own settings when nothing was answered before", () => {
    const t = setUp();
    writeFileSync(
      join(t.config, "database.env"),
      "DATABASE_URL=postgres://academy_portal:pw@127.0.0.1:5433/academy_x?sslmode=disable\n",
    );
    const r = t.go();
    expect(r.status, r.stderr).toBe(0);
    // On this machine its sslmode stays the default; on another machine it is verify-full (above).
    expect(r.stdout).toContain("setup DB_HOST=127.0.0.1 DB_PORT=5433 DB_NAME=academy_x DB_SSLMODE=disable");
    // The API's settings when there is no database.env.
    const u = setUp();
    writeFileSync(
      join(u.dir, "api.env"),
      "DATABASE_URL=postgres://academy_portal:pw@10.1.2.3/academy?sslmode=require\nDATABASE_SSL_CA_FILE=/etc/academy/db-ca.crt\n",
    );
    const v = u.go({ DB_SSLMODE: "verify-full", DB_SSL_CA_FILE: "" });
    // verify-full asks for the CA file, with the API's as its default (not on this machine here, so it says so).
    expect(v.stderr).toContain("DB_SSL_CA_FILE: no file /etc/academy/db-ca.crt");
    expect(u.asked()).toContain("asked DB_SSL_CA_FILE");
  });
});
