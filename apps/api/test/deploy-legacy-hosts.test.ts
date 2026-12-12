import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { shellText, uiSource } from "./shell-text.js";

/**
 * The old host names after a move (ADR 0501, deploy/update.sh legacy_sites): ACADEMY_LEGACY_HOSTS gives
 * the API's old name the API's own site, every other old name a 301 to its new name with the same path
 * and query, and the passkeys' old relying party its /.well-known/webauthn from the web app. Without
 * the setting nothing happens. The functions run in bash with nginx, certbot and DNS stood in for.
 */
const root = new URL("../../../", import.meta.url);
const path = (p: string) => fileURLToPath(new URL(p, root)).replace(/\\/g, "/");
const update = shellText(root, "deploy/update.sh");
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const fn = (name: string) => new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, "m").exec(update)![0];

/** Runs `body` in bash with the deploy's functions named in `fns`; the script goes as a file (Windows eats backslashes). */
function run(fns: string[], body: string, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "legacy-hosts-"));
  const script = join(dir, "run.sh");
  writeFileSync(script, `set -euo pipefail\n${fns.map(fn).join("\n")}\n${body}\n`);
  const r = spawnSync(bash, [script], { encoding: "utf8", env: { ...process.env, ...env } });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.replace(/\r\n/g, "\n");
}

/** The configuration without its comments. */
const directives = (conf: string) =>
  conf
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");

describe("the old host names' sites", () => {
  const template = path("deploy/nginx-legacy.conf");

  it("redirect for good to the new name with the same path and query", () => {
    const out = run(["legacy_site"], `legacy_site "${template}" docs.academy.example.com 3001 ""`);
    expect(out).toContain("server_name old.academy.example.com;");
    expect(out).toContain("return 301 https://docs.academy.example.com$request_uri;");
    expect(directives(out)).not.toMatch(/webauthn|proxy_pass/);
    expect(out).not.toContain("new.academy.example.com");
  });

  it("serve the passkeys' related origins from the web app on the old relying party", () => {
    const out = run(["legacy_site"], `legacy_site "${template}" portal.academy.example.com 3007 webauthn`);
    expect(out).toMatch(/location = \/\.well-known\/webauthn \{\n\t\tproxy_pass http:\/\/127\.0\.0\.1:3007;/);
    expect(out).toContain("return 301 https://portal.academy.example.com$request_uri;");
    expect(out).not.toContain("webauthn:begin");
    // Only that one file, from the web app: everything else redirects.
    expect(directives(out).match(/location /g)).toHaveLength(2);
  });

  it("set up each pair: the API's own site under its old name, the others as redirects", () => {
    const env = join(mkdtempSync(join(tmpdir(), "legacy-env-")), "api.env").replace(/\\/g, "/");
    writeFileSync(
      env,
      "PUBLIC_API_URL=https://api.academy.example.com\nPUBLIC_WEB_URL=https://portal.academy.example.com\nPASSKEY_LEGACY_RP_ID=portal.old.example.org\n",
    );
    const stubs = `
      ${uiSource(new URL("../../../", import.meta.url))}
      env_file="${env}" dir="${path("")}" api_url=http://127.0.0.1:4100 web_url=http://127.0.0.1:3005
      nginx() { :; }
      log() { echo "== $*"; }
      getent() { [ "$2" != nodns.old.example.org ]; }
      setting() { sed -n "s/^$1=//p" "$env_file" | tail -1; }
      host_of() { printf '%s' "$1" | sed -E 's#^https?://##; s#[:/].*$##'; }
      nginx_site() { echo "site $2 placeholder $4"; sed "s/$4/$2/g" "$3"; echo "end $2"; }
    `;
    const off = run(["legacy_sites", "legacy_site"], `${stubs}\nlegacy_sites "$dir"`);
    expect(off).toBe("");

    const out = run(["legacy_sites", "legacy_site"], `${stubs}\nlegacy_sites "$dir"`, {
      ACADEMY_LEGACY_HOSTS:
        "api.old.example.org=api.academy.example.com portal.old.example.org=portal.academy.example.com docs.old.example.org=docs.academy.example.com nodns.old.example.org=x.academy.example.com Bad_Name=api.academy.example.com same.example.org=same.example.org",
    });
    const site = (host: string) =>
      new RegExp(`site ${host.replace(/\./g, "\\.")} [\\s\\S]*?end ${host}`).exec(out)?.[0] ?? "";
    const api = site("api.old.example.org");
    expect(api).toContain("placeholder api\\.academy\\.example\\.com");
    expect(api).toContain("server_name api.old.example.org;");
    expect(api).toContain("proxy_pass http://127.0.0.1:4100;");
    expect(api).toContain("include /etc/nginx/academy-readyz/api.conf;");
    expect(api).not.toContain("return 30");

    const portal = site("portal.old.example.org");
    expect(portal).toContain("return 301 https://portal.academy.example.com$request_uri;");
    expect(portal).toContain("location = /.well-known/webauthn");
    expect(portal).toContain("proxy_pass http://127.0.0.1:3005;");

    const docs = site("docs.old.example.org");
    expect(docs).toContain("return 301 https://docs.academy.example.com$request_uri;");
    expect(directives(docs)).not.toContain("webauthn");

    expect(out).toContain("nodns.old.example.org: no DNS entry yet");
    expect(out).not.toContain("site nodns");
    expect(out).toContain('"Bad_Name=api.academy.example.com" is not old=new');
    expect(out).toContain('"same.example.org=same.example.org" is not old=new');
  });

  it("include the API's old names in the maintenance page's hosts", () => {
    const names = run(
      ["legacy_names"],
      'legacy_names api.academy.example.com; echo "|"; legacy_names none.example.org; echo "|"',
      {
        ACADEMY_LEGACY_HOSTS:
          "api.old.example.org=api.academy.example.com portal.old.example.org=portal.academy.example.com",
      },
    );
    expect(names).toBe(" api.old.example.org|\n|\n");
    expect(update).toMatch(/hosts="\$hosts\$\(legacy_names "\$\(host_of "\$\(setting PUBLIC_API_URL\)"\)"\)"/);
    expect(update).toMatch(/\n {2}legacy_sites "\$dir"\n/);
  });
});
