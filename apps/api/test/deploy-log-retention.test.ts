/**
 * Server and access logs 30 days on every server (ADR 0324, ADR 0666): deploy/host-probe/log-retention.sh run in bash
 * with a stand-in for systemctl. It sets the journal to 30 days and a file a day, nginx's logrotate file to daily
 * rotation with 30 kept and none older, and gives the update helper's log a logrotate file of its own; running it
 * again changes nothing. The settings come from the environment, else from the machine's deploy settings. The
 * installer, the update and the host probe's installer all run it.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { shellText, uiSource } from "./shell-text.js";

const root = resolve(import.meta.dirname, "../../..");
const script = posix(join(root, "deploy/host-probe/log-retention.sh"));
// Git's bash on Windows (System32's bash is WSL's); elsewhere the one in PATH.
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";

/** A path with forward slashes, as bash on Windows takes it. */
function posix(p: string): string {
  return p.replace(/\\/g, "/");
}

// The files the distributions ship (RHEL-like and Debian), as they are.
const RHEL = `/var/log/nginx/*log {
    create 0664 nginx root
    daily
    rotate 10
    missingok
    notifempty
    compress
    sharedscripts
    postrotate
        /bin/kill -USR1 \`cat /run/nginx.pid 2>/dev/null\` 2>/dev/null || true
    endscript
}
`;
const DEBIAN = `/var/log/nginx/*.log {
\tweekly
\tmissingok
\trotate 52
\tcompress
\tdelaycompress
\tnotifempty
\tcreate 0640 www-data adm
\tsharedscripts
\tpostrotate
\t\tinvoke-rc.d nginx rotate >/dev/null 2>&1
\tendscript
}
`;

/** A folder standing in for /etc: nginx's logrotate file (or none), the helper's log when asked, deploy settings. */
function setUp(nginx: string | null, opts: { helperLog?: boolean; settings?: string } = {}) {
  const dir = posix(mkdtempSync(join(tmpdir(), "log-retention-")));
  if (nginx !== null) writeFileSync(`${dir}/nginx`, nginx);
  if (opts.helperLog) writeFileSync(`${dir}/academy-host-update.log`, "");
  if (opts.settings !== undefined) writeFileSync(`${dir}/deploy.env`, opts.settings);
  const run = (env = "") => {
    const lines = [
      uiSource(root),
      `log() { printf '== %s\\n' "$*"; }`,
      `systemctl() { echo "systemctl $*" >> ${dir}/calls; }`,
      `export ACADEMY_LOG_SETTINGS='${dir}/missing.env ${dir}/deploy.env'`,
      `. '${script}'`,
      `ACADEMY_JOURNALD_DIR=${dir}/journald.conf.d ACADEMY_NGINX_LOGROTATE=${dir}/nginx ACADEMY_LOGROTATE_DIR=${dir} HOST_UPDATE_LOG=${dir}/academy-host-update.log ${env} log_retention`,
      `echo "rc=$?"`,
    ];
    const r = spawnSync(bash, ["-c", lines.join("\n")], { encoding: "utf8" });
    return { out: `${r.stdout}${r.stderr}`, rc: /rc=(\d+)/.exec(r.stdout)?.[1] };
  };
  const read = (f: string) => (existsSync(`${dir}/${f}`) ? readFileSync(`${dir}/${f}`, "utf8") : null);
  return { run, read, dir };
}

describe("log retention (deploy/host-probe/log-retention.sh, ADR 0666)", () => {
  it("keeps the journal 30 days and restarts it only when that changes", () => {
    const s = setUp(RHEL);
    expect(s.run().rc).toBe("0");
    expect(s.read("journald.conf.d/academy-retention.conf")).toBe(
      "[Journal]\nMaxRetentionSec=30day\nMaxFileSec=1day\n",
    );
    expect(s.read("calls")).toBe("systemctl restart systemd-journald\n");
    s.run();
    expect(s.read("calls")).toBe("systemctl restart systemd-journald\n");
  });

  it("rotates nginx's logs daily with 30 kept, on RHEL-like systems and on Debian, once", () => {
    for (const shipped of [RHEL, DEBIAN]) {
      const s = setUp(shipped);
      s.run();
      const once = s.read("nginx") ?? "";
      expect(once).toMatch(/^\s*daily$/m);
      expect(once).not.toMatch(/weekly/);
      expect(once).toMatch(/^\s*rotate 30$/m);
      expect(once).toMatch(/^\s*maxage 30$/m);
      expect(once.match(/maxage/g)).toHaveLength(1);
      expect(once.match(/daily/g)).toHaveLength(1);
      // The rest stays as it was.
      expect(once).toContain("sharedscripts");
      expect(once.trim().endsWith("}")).toBe(true);
      s.run();
      expect(s.read("nginx")).toBe(once);
    }
  });

  it("rotates the update helper's log daily, 30 kept, compressed, where it is, also when the rest is left alone", () => {
    const s = setUp(null, { helperLog: true });
    s.run();
    const rotate = s.read("academy-host-update") ?? "";
    expect(rotate).toContain(`${s.dir}/academy-host-update.log {`);
    for (const line of ["daily", "rotate 30", "maxage 30", "compress", "missingok", "create 0640 root root"]) {
      expect(rotate).toMatch(new RegExp(`^\\s+${line}$`, "m"));
    }
    s.run();
    expect(s.read("academy-host-update")).toBe(rotate);
    const off = setUp(DEBIAN, { helperLog: true });
    off.run("ACADEMY_LOG_RETENTION=no");
    expect(off.read("academy-host-update")).toContain("rotate 30");
    // Without the helper there is nothing to rotate.
    const none = setUp(null);
    none.run();
    expect(none.read("academy-host-update")).toBeNull();
  });

  it("takes other days, or leaves the server's logs alone when told", () => {
    const s = setUp(DEBIAN);
    s.run("ACADEMY_LOG_DAYS=14");
    expect(s.read("journald.conf.d/academy-retention.conf")).toContain("MaxRetentionSec=14day");
    expect(s.read("nginx")).toMatch(/^\s*rotate 14$/m);
    const off = setUp(DEBIAN);
    expect(off.run("ACADEMY_LOG_RETENTION=no").out).toContain("left to you");
    expect(off.read("journald.conf.d/academy-retention.conf")).toBeNull();
    expect(off.read("nginx")).toBe(DEBIAN);
    for (const bad of ["thirty", "0"]) {
      const b = setUp(null);
      expect(b.run(`ACADEMY_LOG_DAYS=${bad}`).out).toContain("not a number of days");
      expect(b.read("journald.conf.d/academy-retention.conf")).toBeNull();
    }
  });

  it("reads the machine's deploy settings when the environment doesn't set them", () => {
    const off = setUp(DEBIAN, { settings: 'APP_DIR=/opt/x\nACADEMY_LOG_RETENTION="no"\n' });
    expect(off.run().out).toContain("left to you");
    expect(off.read("nginx")).toBe(DEBIAN);
    const days = setUp(null, { settings: "ACADEMY_LOG_DAYS=7\n" });
    days.run();
    expect(days.read("journald.conf.d/academy-retention.conf")).toContain("MaxRetentionSec=7day");
    // The environment (a caller's own settings, already read) wins.
    const env = setUp(null, { settings: "ACADEMY_LOG_DAYS=7\n" });
    env.run("ACADEMY_LOG_DAYS=21");
    expect(env.read("journald.conf.d/academy-retention.conf")).toContain("MaxRetentionSec=21day");
  });

  it("runs on every role: the installer, every deploy's companions and the host probe's installer", () => {
    const install = shellText(root, "install.sh");
    expect(install).toContain('. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/deploy/host-probe/log-retention.sh"');
    expect(install).toMatch(/host_probe_node\n(?:\s*#[^\n]*\n)*\s*log_retention \|\| warn/);
    const update = shellText(root, "deploy/update.sh");
    expect(update).toContain('. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/host-probe/log-retention.sh"');
    expect(update).toMatch(/ {2}system_updates\n {2}log_retention \|\| warn/);
    const probe = readFileSync(join(root, "deploy/host-probe/install.sh"), "utf8");
    expect(probe).toContain('bash "$here/log-retention.sh"');
  });
});
