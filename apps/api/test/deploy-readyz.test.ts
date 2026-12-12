import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { shellText, uiSource } from "./shell-text.js";

/**
 * /readyz names the cell, the region and the running release: the operator's business. nginx answers
 * it only to this machine and to the admin console (ADMIN_ADDRS, THIS_ADDR of roles.env); /healthz
 * stays open. The deploy's function writes the location into a snippet and includes it once in every
 * server block of the API's host (run in bash with stand-ins for nginx and systemctl).
 */

const repo = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), "utf8").replace(/\r\n/g, "\n");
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

describe("the places that serve the API", () => {
  it("includes the snippet in the site a new installation gets, and keeps /healthz out of it", () => {
    const site = repo("deploy/nginx-api.conf");
    expect(site).toContain("include /etc/nginx/academy-readyz/api.conf;");
    expect(site).not.toContain("healthz");
  });

  it("refuses /readyz to anyone but loopback in the Docker installation's Caddyfile", () => {
    const caddy = repo("deploy/Caddyfile");
    expect(caddy).toMatch(
      /@readyz_outside \{\s*path \/readyz\s*not remote_ip 127\.0\.0\.1 ::1\s*\}\s*respond @readyz_outside 403/,
    );
    expect(caddy.indexOf("respond @readyz_outside")).toBeLessThan(caddy.indexOf("reverse_proxy 127.0.0.1:4000"));
  });

  it("is not asked over the public address by the installer: it asks /healthz", () => {
    expect(shellText(new URL("../../../", import.meta.url), "install.sh")).not.toMatch(/https:\/\/\$API_HOST\/readyz/);
  });
});

describe("readyz_access (deploy/update.sh)", () => {
  const site = (host: string) => `server {
	server_name ${host}; # managed by Certbot
	location / { proxy_pass http://127.0.0.1:4000; }
	listen 443 ssl;
}
server {
	if ($host = ${host}) { return 301 https://$host$request_uri; }
	listen 80;
	server_name ${host};
	return 404;
}
`;
  function setUp(
    roles = 'ACADEMY_ROLES="admin portal"\nTHIS_ADDR="10.20.30.10"\nADMIN_ADDRS="10.20.30.11 10.20.30.12"\n',
  ) {
    const dir = posix(mkdtempSync(join(tmpdir(), "readyz-access-")));
    mkdirSync(`${dir}/nginx`, { recursive: true });
    writeFileSync(`${dir}/nginx/api`, site("api.academy.example.test"));
    writeFileSync(`${dir}/nginx/portal`, site("portal.academy.example.test"));
    writeFileSync(`${dir}/api.env`, "PUBLIC_API_URL=https://api.academy.example.test\n");
    writeFileSync(`${dir}/roles.env`, roles);
    const run = (nginxOk = true) => {
      const script = [
        uiSource(new URL("../../../", import.meta.url)),
        line("setting"),
        line("host_of"),
        fn("readyz_access"),
        `log() { printf '== %s\\n' "$*"; }`,
        `nginx() { if [ "$1" = -T ]; then for f in "${dir}"/nginx/*; do echo "# configuration file $f:"; cat "$f"; done; else ${nginxOk ? "return 0" : "return 1"}; fi; }`,
        `systemctl() { echo "systemctl $*"; }`,
        `restorecon() { :; }`,
        `env_file="${dir}/api.env" api_url=http://127.0.0.1:4100`,
        `ACADEMY_READYZ_NGINX="${dir}/snippets" ACADEMY_READYZ_KEEP="${dir}/keep" ACADEMY_ROLES_FILE="${dir}/roles.env"`,
        `readyz_access "${deployDir}"`,
        `echo "rc=$?"`,
      ].join("\n");
      const r = spawnSync(bash, ["-c", script], { encoding: "utf8" });
      return { out: `${r.stdout}${r.stderr}`, rc: /rc=(\d+)/.exec(r.stdout)?.[1] };
    };
    const file = (name: string) => readFileSync(`${dir}/nginx/${name}`, "utf8");
    return { dir, run, file, inc: `include ${dir}/snippets/api.conf;` };
  }

  it("lets loopback, the console's and this machine's addresses ask, and nobody else", () => {
    const { dir, run } = setUp();
    const r = run();
    expect(r.rc, r.out).toBe("0");
    const snippet = readFileSync(`${dir}/snippets/api.conf`, "utf8");
    expect(snippet).toMatch(
      /location = \/readyz \{\n\tallow 127\.0\.0\.1;\n\tallow ::1;\n(\tallow 10\.20\.30\.1[012];\n){3}\tdeny all;\n\tproxy_pass http:\/\/127\.0\.0\.1:4100;/,
    );
    for (const a of ["10.20.30.10", "10.20.30.11", "10.20.30.12"]) expect(snippet).toContain(`allow ${a};`);
    expect(snippet).not.toContain("location = /healthz");
  });

  it("includes the snippet once in every server block of the API's host and in no other", () => {
    const { run, file, inc } = setUp();
    const r = run();
    expect(r.out).toContain("nginx answers /readyz only to this machine and the admin console");
    expect(file("api").split(inc).length - 1).toBe(2);
    expect(file("api")).toMatch(/server_name api\.academy\.example\.test; # managed by Certbot\n\tinclude /);
    expect(file("portal")).not.toContain("academy-readyz");
    // Again: nothing to do, nothing reloaded.
    const again = run();
    expect(again.rc).toBe("0");
    expect(file("api").split(inc).length - 1).toBe(2);
    expect(again.out).not.toContain("systemctl reload");
  });

  it("with no console address, only loopback and this machine ask", () => {
    const { dir, run } = setUp('ACADEMY_ROLES="portal"\n');
    expect(run().rc).toBe("0");
    const snippet = readFileSync(`${dir}/snippets/api.conf`, "utf8");
    expect(snippet).toMatch(/allow 127\.0\.0\.1;\n\tallow ::1;\n\tdeny all;/);
  });

  it("puts the files back when nginx rejects the change", () => {
    const { dir, run, file } = setUp();
    const before = file("api");
    const r = run(false);
    expect(r.out).toContain("!! nginx rejected the /readyz rule");
    expect(file("api")).toBe(before);
    expect(existsSync(`${dir}/snippets/api.conf`)).toBe(false);
  });
});
