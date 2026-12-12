import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { shellText, uiSource } from "./shell-text.js";

/**
 * The maintenance page always works (ADR 0355): a static page that needs nothing, nginx's snippet for
 * every host of the portal, the deploy's function that installs both (run in bash with stand-ins for
 * nginx and systemctl), and the state file the page reads during a lock.
 */

const repo = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), "utf8").replace(/\r\n/g, "\n");
const page = repo("deploy/maintenance/academy-maintenance.html");
const snippet = repo("deploy/maintenance/nginx-web.conf");
const update = shellText(new URL("../../../", import.meta.url), "deploy/update.sh");
const fn = (name: string) => {
  const m = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, "m").exec(update);
  if (!m) throw new Error(`${name} not in update.sh`);
  return m[0];
};
const line = (name: string) => new RegExp(`^${name}\\(\\) \\{.*\\}$`, "m").exec(update)![0];
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const posix = (p: string) => p.replace(/\\/g, "/");
const deployDir = posix(fileURLToPath(new URL("../../../", import.meta.url))).replace(/\/$/, "");

describe("the static maintenance page", () => {
  it("loads nothing from anywhere: no address, no outside file, no font", () => {
    expect(page).not.toMatch(/https?:\/\//i);
    expect(page).not.toMatch(/\s(src|href|action|srcset|poster|data)\s*=/i);
    expect(page).not.toMatch(/@import|url\(|<link|<iframe|<img|<object|<embed|<form/i);
    // The one request: the state file on the same host.
    expect([...page.matchAll(/fetch\(\s*"([^"]+)"/g)].map((m) => m[1])).toEqual(["/academy-maintenance.json"]);
  });

  it("speaks six languages, each with the plain and the planned text, and has a switch for them", () => {
    for (const lang of ["en", "de", "fr", "es", "it", "et"]) {
      const section = new RegExp(`<section lang="${lang}">([\\s\\S]*?)</section>`).exec(page)?.[1] ?? "";
      expect(section, lang).toContain('class="plain"');
      expect(section, lang).toContain('class="planned"');
      expect(section, lang).toMatch(/data-until="[^"]*\{time\}[^"]*"/);
      expect(page).toContain(`data-lang="${lang}"`);
    }
  });

  it("never puts the file's text in as HTML", () => {
    expect(page).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
  });
});

describe("nginx's snippet", () => {
  it("shows the page to browsers and a JSON 503 to everyone else, for nginx's 500, 502, 503 and 504", () => {
    expect(snippet).toContain("error_page 500 502 503 504 =503 $academy_unavailable;");
    expect(snippet).toMatch(
      /if \(\$http_accept ~\* "text\/html"\) \{\s*set \$academy_unavailable \/academy-maintenance\.html;/,
    );
    expect(snippet).toContain('return 503 \'{"error":"unavailable"');
    // What the app answers itself passes through: the snippet never intercepts.
    expect(snippet).not.toMatch(/proxy_intercept_errors\s+on/);
    expect(snippet).toContain("default-src 'none'");
  });

  it("serves the page and the state file from where the deploy and the timer put them", () => {
    expect(snippet).toMatch(
      /location = \/academy-maintenance\.html \{\s*root \/var\/www\/academy-maintenance;\s*internal;/,
    );
    expect(snippet).toMatch(/location = \/academy-maintenance\.json \{\s*root \/var\/www\/academy-maintenance;/);
    expect(fn("maintenance_pages")).toContain("root=${ACADEMY_MAINTENANCE_WWW:-/var/www/academy-maintenance}");
    // The writer of the state file is the console's (its ADR 0007): nginx serves what it writes.
    expect(repo("deploy/maintenance/nginx-api.conf")).toContain("include /etc/nginx/academy-maintenance/web.conf;");
  });
});

describe("maintenance_pages (deploy/update.sh)", () => {
  const sites = (host: string) => `server {
	server_name ${host}; # managed by Certbot
	location / { proxy_pass http://127.0.0.1:3001; }
	listen 443 ssl;
}
server {
	if ($host = ${host}) { return 301 https://$host$request_uri; }
	listen 80;
	server_name ${host};
	return 404;
}
`;
  function setUp() {
    const dir = posix(mkdtempSync(join(tmpdir(), "maintenance-page-")));
    mkdirSync(`${dir}/nginx`, { recursive: true });
    writeFileSync(`${dir}/nginx/portal`, sites("portal.academy.example.test"));
    // The API's host included the API's snippet before ADR 0355: it keeps that.
    writeFileSync(
      `${dir}/nginx/api`,
      'server {\n\tserver_name api.academy.example.test;\n\tinclude /etc/nginx/academy-maintenance/api.conf;\n\tlocation / { return 503 \'{"a":"}"}\'; }\n}\n',
    );
    writeFileSync(`${dir}/nginx/content`, sites("content.academy.example.test"));
    writeFileSync(`${dir}/nginx/docs`, sites("docs.academy.example.test"));
    writeFileSync(`${dir}/nginx/other`, sites("academy.example.test.other"));
    writeFileSync(
      `${dir}/api.env`,
      "PUBLIC_WEB_URL=https://portal.academy.example.test\nPUBLIC_API_URL=https://api.academy.example.test\n",
    );
    const run = (nginxOk = true) => {
      const script = [
        uiSource(new URL("../../../", import.meta.url)),
        line("setting"),
        line("host_of"),
        fn("base_host"),
        fn("maintenance_pages"),
        `log() { printf '== %s\\n' "$*"; }`,
        `nginx() { if [ "$1" = -T ]; then for f in "${dir}"/nginx/*; do echo "# configuration file $f:"; cat "$f"; done; else ${nginxOk ? "return 0" : "return 1"}; fi; }`,
        `systemctl() { echo "systemctl $*"; }`,
        `restorecon() { :; }`,
        `env_file="${dir}"/api.env ACADEMY_DOMAIN=academy.example.test`,
        `ACADEMY_MAINTENANCE_WWW="${dir}"/www ACADEMY_MAINTENANCE_NGINX="${dir}"/snippets ACADEMY_MAINTENANCE_KEEP="${dir}"/keep`,
        `maintenance_pages "${deployDir}"`,
        `echo "rc=$?"`,
      ].join("\n");
      const r = spawnSync(bash, ["-c", script], { encoding: "utf8" });
      return { out: `${r.stdout}${r.stderr}`, rc: /rc=(\d+)/.exec(r.stdout)?.[1] };
    };
    const file = (name: string) => readFileSync(`${dir}/nginx/${name}`, "utf8");
    const inc = `include ${dir}/snippets/web.conf;`;
    return { dir, run, file, inc };
  }

  it("copies the page and the snippet, and includes it once in every server block of the portal's hosts", () => {
    const { dir, run, file, inc } = setUp();
    const r = run();
    expect(r.rc, r.out).toBe("0");
    expect(readFileSync(`${dir}/www/academy-maintenance.html`, "utf8").replace(/\r\n/g, "\n")).toBe(page);
    expect(readFileSync(`${dir}/snippets/web.conf`, "utf8").replace(/\r\n/g, "\n")).toBe(snippet);
    for (const name of ["portal", "content", "docs"]) expect(file(name).split(inc).length - 1, name).toBe(2);
    expect(file("portal")).toContain(`server_name portal.academy.example.test; # managed by Certbot\n\t${inc}`);
    expect(file("api")).not.toContain(inc);
    expect(file("other")).not.toContain(inc);
    expect(r.out).toContain("systemctl reload nginx");
    // The next deploy changes nothing.
    const before = ["portal", "content", "docs", "api"].map(file);
    const again = run();
    expect(again.out).not.toContain("nginx: maintenance pages");
    expect(["portal", "content", "docs", "api"].map(file)).toEqual(before);
  }, 30_000);

  it("puts the files back when nginx refuses the change", () => {
    const { run, file, inc } = setUp();
    const before = ["portal", "content", "docs"].map(file);
    const r = run(false);
    expect(r.rc, r.out).toBe("0");
    expect(r.out).toContain("!! nginx rejected the maintenance pages; the files are as before");
    expect(["portal", "content", "docs"].map(file)).toEqual(before);
    expect(file("portal")).not.toContain(inc);
  }, 30_000);
});
