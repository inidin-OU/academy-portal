import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { shellText, uiSource } from "./shell-text.js";

/**
 * The docs site (ADR 0274): the deploy's own function, run in bash with stand-ins for nginx, DNS,
 * curl and systemctl. It copies the build of apps/docs where nginx reads it, sets up the site once
 * the host has a DNS entry, and tells the API the site's address once it answers over HTTPS.
 */

const update = shellText(new URL("../../../", import.meta.url), "deploy/update.sh");
const fn = (name: string) => {
  const m = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, "m").exec(update);
  if (!m) throw new Error(`${name} not in update.sh`);
  return m[0];
};
const settingLine = /^setting\(\) \{.*\}$/m.exec(update)![0];
// The host in deploy/nginx-docs.conf that nginx_site replaces, as update.sh passes it (the code names no operator, ADR 0269).
const placeholder = /nginx-docs\.conf" '([^']+)'/.exec(update)![1];
// Git's bash on Windows (System32's bash is WSL's); elsewhere the one in PATH.
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const posix = (p: string) => p.replace(/\\/g, "/");

function setUp() {
  const dir = posix(mkdtempSync(join(tmpdir(), "docs-site-")));
  const build = (page: string) => {
    rmSync(`${dir}/repo/apps/docs/dist`, { recursive: true, force: true });
    mkdirSync(`${dir}/repo/apps/docs/dist/en`, { recursive: true });
    writeFileSync(`${dir}/repo/apps/docs/dist/index.html`, "start");
    writeFileSync(`${dir}/repo/apps/docs/dist/en/${page}.html`, page);
  };
  const run = (env: string, { dns = true, answer = "200" } = {}) => {
    writeFileSync(`${dir}/api.env`, env);
    rmSync(`${dir}/calls`, { force: true });
    const script = [
      uiSource(new URL("../../../", import.meta.url)),
      settingLine,
      fn("docs_site"),
      `log() { printf '== %s\\n' "$*"; }`,
      `base_host() { printf academy.example.test; }`,
      `nginx() { :; }`,
      `getent() { ${dns ? "return 0" : "return 2"}; }`,
      `nginx_site() { echo "nginx_site $2 $3 $4" >> "${dir}"/calls; }`,
      `curl() { printf '%s' '${answer}'; }`,
      `systemctl() { echo "systemctl $*" >> "${dir}"/calls; }`,
      `healthy() { :; }`,
      `chown() { :; }`,
      `restorecon() { :; }`,
      `env_file="${dir}"/api.env api_service=academy-api.service api_url="" web_url=""`,
      `ACADEMY_DOCS_DIR="${dir}"/www/academy-docs`,
      `docs_site "${dir}"/repo`,
      `echo "rc=$?"`,
    ].join("\n");
    const r = spawnSync(bash, ["-c", script], { encoding: "utf8" });
    const calls = existsSync(`${dir}/calls`) ? readFileSync(`${dir}/calls`, "utf8").trim().split("\n") : [];
    return {
      out: `${r.stdout}${r.stderr}`,
      rc: /rc=(\d+)/.exec(r.stdout)?.[1],
      calls,
      env: readFileSync(`${dir}/api.env`, "utf8"),
    };
  };
  const served = (path: string) => existsSync(`${dir}/www/academy-docs/${path}`);
  return { dir, build, run, served };
}

describe("the docs site (deploy/update.sh)", () => {
  it("copies the build where nginx reads it, and serves nothing while the host has no DNS entry", () => {
    const { build, run, served } = setUp();
    build("learn");
    const r = run("PUBLIC_WEB_URL=https://portal.academy.example.test\n", { dns: false });
    expect(r.rc, r.out).toBe("0");
    expect(served("index.html") && served("en/learn.html")).toBe(true);
    expect(r.out).toContain("docs.academy.example.test has no DNS entry yet");
    expect(r.calls).toEqual([]);
    expect(r.env).not.toContain("DOCS_SITE_URL");
  }, 30_000);

  it("sets up the site, then tells the API its address and restarts the API once", () => {
    const { dir, build, run } = setUp();
    build("learn");
    const r = run("PUBLIC_WEB_URL=https://portal.academy.example.test\n");
    expect(r.rc, r.out).toBe("0");
    expect(r.calls).toEqual([
      `nginx_site docs.academy.example.test ${dir}/repo/deploy/nginx-docs.conf ${placeholder}`,
      "systemctl restart academy-api.service",
    ]);
    expect(r.env).toContain("\nDOCS_SITE_URL=https://docs.academy.example.test\n");
    // The next deploy: the address is known, nothing restarts.
    const again = run(r.env);
    expect(again.calls).toEqual([
      `nginx_site docs.academy.example.test ${dir}/repo/deploy/nginx-docs.conf ${placeholder}`,
    ]);
  }, 30_000);

  it("replaces the whole site with the new build, so removed pages go", () => {
    const { build, run, served } = setUp();
    build("learn");
    run("PUBLIC_WEB_URL=https://portal.academy.example.test\n", { dns: false });
    build("teach");
    run("PUBLIC_WEB_URL=https://portal.academy.example.test\n", { dns: false });
    expect(served("en/teach.html")).toBe(true);
    expect(served("en/learn.html")).toBe(false);
  }, 30_000);

  it("doesn't link a site that doesn't answer over HTTPS", () => {
    const { build, run } = setUp();
    build("learn");
    const r = run("PUBLIC_WEB_URL=https://portal.academy.example.test\n", { answer: "000" });
    expect(r.rc, r.out).toBe("0");
    expect(r.out).toContain("answered 000: the portal doesn't link the docs site yet");
    expect(r.env).not.toContain("DOCS_SITE_URL=");
    expect(r.calls).not.toContain("systemctl restart academy-api.service");
  }, 30_000);

  it("keeps the site it has when there is no build, and does nothing when switched off", () => {
    const { dir, build, run, served } = setUp();
    build("learn");
    run("PUBLIC_WEB_URL=https://portal.academy.example.test\n", { dns: false });
    rmSync(`${dir}/repo/apps/docs/dist`, { recursive: true });
    expect(run("PUBLIC_WEB_URL=https://portal.academy.example.test\n").out).toContain("apps/docs/dist is missing");
    expect(served("en/learn.html")).toBe(true);
    build("teach");
    const off = run("PUBLIC_WEB_URL=https://portal.academy.example.test\n#DOCS_SITE_URL=\n");
    expect(off.out).not.toContain("Docs site");
    expect(served("en/teach.html")).toBe(false);
  }, 30_000);
});
