import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { shellText } from "./shell-text.js";

/**
 * A new platform starts closed and nginx refuses hosts it has no site for: the
 * portal comes up in the beta mode until the admin console opens it, and a host without a site never
 * gets another site's certificate.
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const install = shellText(root, "install.sh");
const fn = (name: string) =>
  install.slice(install.indexOf(`\n${name}() {`), install.indexOf("\n}\n", install.indexOf(`\n${name}() {`)) + 3);

describe("the closed start", () => {
  it("asks for it, yes by default, and switches the beta mode on after the first update", () => {
    expect(install).toMatch(/answer BETA_MODE "[^"]*" yes\n/);
    const first = install.indexOf('bash "$here/deploy/update.sh" "$(git');
    expect(first).toBeGreaterThan(0);
    expect(install.indexOf('[ "$BETA_MODE" != yes ] || closed_start "$db_url"')).toBeGreaterThan(first);
    expect(readFileSync(`${root}install.env.example`, "utf8")).toMatch(/\nBETA_MODE=yes\r?\n/);
  });

  it("touches only a database without accounts and keeps a mode set before", () => {
    const f = fn("closed_start");
    expect(f).toContain("where not exists (select 1 from accounts) on conflict (key) do nothing");
  });

  it("gives psql the password in its environment, never on the command line", () => {
    const dir = mkdtempSync(join(tmpdir(), "closed-start-"));
    // psql as a function that notes what it got (in the working directory: no paths for Git Bash to turn).
    const psql = `psql() { printf 'args=%s\n' "$*" > seen; printf 'user=%s password=%s host=%s db=%s\n' "$PGUSER" "$PGPASSWORD" "$PGHOST" "$PGDATABASE" >> seen; echo betaMode; }`;
    const script = `warn() { echo "!! $*" >&2; }
${psql}
${fn("closed_start")}
DB_HOST=10.20.30.20 DB_PORT=5432 DB_NAME=academy DB_SSLMODE=verify-full closed_start 'postgres://academy_portal:Secret123abcDEF456ghiJKL@10.20.30.20:5432/academy?sslmode=verify-full'`;
    const r = spawnSync(bash, ["-c", script], { encoding: "utf8", cwd: dir });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("beta mode on");
    const seen = readFileSync(join(dir, "seen"), "utf8");
    expect(seen).toContain("user=academy_portal password=Secret123abcDEF456ghiJKL host=10.20.30.20 db=academy");
    expect(seen.split("\n")[0]).not.toContain("Secret123");
  });

  it("starts a Docker installation closed too, in its database container, before the services start", () => {
    const docker = fn("docker_install");
    const at = docker.indexOf('[ "$BETA_MODE" != yes ] || closed_start docker "${compose[@]}"');
    expect(at).toBeGreaterThan(docker.indexOf("dist/db/migrate-cli.js"));
    expect(at).toBeLessThan(docker.indexOf('"${compose[@]}" up -d --wait\n'));
    const dir = mkdtempSync(join(tmpdir(), "closed-start-docker-"));
    // docker compose as a function that notes what it got and answers as psql would.
    const script = `warn() { echo "!! $*" >&2; }
compose() { printf '%s\\n' "$@" > seen; echo betaMode; }
${fn("closed_start")}
closed_start docker compose --project-directory /srv/Academy-portal/deploy/docker`;
    const r = spawnSync(bash, ["-c", script], { encoding: "utf8", cwd: dir });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("beta mode on");
    const seen = readFileSync(join(dir, "seen"), "utf8").split("\n");
    expect(seen.slice(0, 6)).toEqual([
      "--project-directory",
      "/srv/Academy-portal/deploy/docker",
      "exec",
      "-T",
      "postgres",
      "psql",
    ]);
    expect(seen).toContain("set search_path = public, platform");
    expect(seen.join(" ")).toContain("where not exists (select 1 from accounts) on conflict (key) do nothing");
  });
});

describe("nginx's catch-all", () => {
  const script = readFileSync(`${root}deploy/nginx-catch-all.sh`, "utf8");

  it("refuses unknown hosts on both ports without a certificate of anyone's", () => {
    for (const line of [
      "listen 80 default_server;",
      "listen 443 ssl default_server;",
      "ssl_reject_handshake on;",
      "return 444;",
    ])
      expect(script).toContain(line);
  });

  it("is written once, and taken back (with Debian's welcome site) when nginx rejects it", () => {
    expect(script).toContain('[ -f "$f" ] && exit 0');
    const failed = script.slice(script.indexOf('else\n  rm -f "$f"'));
    expect(failed).toContain('ln -s /etc/nginx/sites-available/default "$welcome"');
  });

  it("runs once the installer has nginx, before anything gets a site", () => {
    const at = install.indexOf('bash "$here/deploy/nginx-catch-all.sh"');
    expect(at).toBeGreaterThan(install.indexOf("    rhel) packages_dnf ;;"));
    expect(at).toBeLessThan(install.indexOf('log "First update'));
  });
});
