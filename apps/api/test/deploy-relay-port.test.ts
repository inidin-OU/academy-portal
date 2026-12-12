import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { shellText, uiSource } from "./shell-text.js";

/**
 * The live relay node's port (ADR 0334): the deploy's own functions, run in bash with stand-ins for
 * ss, systemctl and nginx. On the main server the admin console's API took 4100, the relay's first
 * default, so the node couldn't listen and nginx handed browsers to the console. The
 * deploy now moves a taken port to a free one and points the relay's nginx site at it.
 */

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(`../../../${rel}`, import.meta.url)), "utf8").replace(/\r\n/g, "\n");
const update = shellText(new URL("../../../", import.meta.url), "deploy/update.sh");
const fn = (name: string) => {
  const m = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, "m").exec(update);
  if (!m) throw new Error(`${name} not in update.sh`);
  return m[0];
};
// Git's bash on Windows (System32's bash is WSL's); elsewhere the one in PATH.
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const posix = (p: string) => p.replace(/\\/g, "/");

function run(body: string, { taken = [] as number[], nginxOk = true, extra = "" } = {}) {
  const dir = posix(mkdtempSync(join(tmpdir(), "relay-port-")));
  const script = [
    uiSource(new URL("../../../", import.meta.url)),
    fn("relay_port"),
    fn("relay_site_port"),
    fn("relay_status"),
    `port_free() { case " ${taken.join(" ")} " in *" $1 "*) return 1 ;; *) return 0 ;; esac; }`,
    `systemctl() { echo "systemctl $*" >> "${dir}"/calls; }`,
    `nginx() { echo "nginx $*" >> "${dir}"/calls; ${nginxOk ? "return 0" : "return 1"}; }`,
    extra,
    `D="${dir}"`,
    body,
    `echo "rc=$?"`,
  ].join("\n");
  const r = spawnSync(bash, ["-c", script], { encoding: "utf8" });
  const calls = existsSync(`${dir}/calls`) ? readFileSync(`${dir}/calls`, "utf8").trim().split("\n") : [];
  return { dir, out: r.stdout, err: r.stderr, rc: /rc=(\d+)/.exec(r.stdout)?.[1], calls };
}

const site = (port: number) => `server {
\tserver_name relay.academy.example.test;
\tlocation = /v1/session {
\t\tproxy_pass http://127.0.0.1:${port};
\t}
\tlocation / {
\t\treturn 404;
\t}
\tlisten 443 ssl; # managed by Certbot
}
`;

describe("the relay node's port (deploy/update.sh)", () => {
  it("keeps a free port, after stopping the node so it doesn't count as taken", () => {
    const r = run(`printf 'RELAY_HOST=127.0.0.1\\nRELAY_PORT=4180\\n' > $D/relay.env; relay_port $D/relay.env`, {
      taken: [4100],
    });
    expect(r.rc, r.err).toBe("0");
    expect(r.out.split("\n")[0]).toBe("4180");
    expect(r.calls).toEqual(["systemctl stop academy-relay"]);
    expect(readFileSync(`${r.dir}/relay.env`, "utf8")).toBe("RELAY_HOST=127.0.0.1\nRELAY_PORT=4180\n");
  }, 30_000);

  it("moves a port another service listens on (the admin console's 4100) to the first free one", () => {
    const r = run(
      `printf 'RELAY_HOST=127.0.0.1\\nRELAY_PORT=4100\\nRELAY_CAPACITY=50\\n' > $D/relay.env; relay_port $D/relay.env`,
      { taken: [4100, 4180] },
    );
    expect(r.rc, r.err).toBe("0");
    expect(r.out.split("\n")[0]).toBe("4181");
    expect(r.err).toContain("port 4100 is taken by another service; it listens on 4181 now");
    expect(readFileSync(`${r.dir}/relay.env`, "utf8")).toBe(
      "RELAY_HOST=127.0.0.1\nRELAY_CAPACITY=50\nRELAY_PORT=4181\n",
    );
  }, 30_000);

  it("fails, and says so, when no port is free", () => {
    const all = Array.from({ length: 21 }, (_, i) => 4179 + i);
    const r = run(`printf 'RELAY_PORT=4179\\n' > $D/relay.env; relay_port $D/relay.env`, { taken: all });
    expect(r.rc).toBe("1");
    expect(r.out.trim()).toBe("rc=1");
    expect(r.err).toContain("!! relay node: port 4179 is taken and 4180–4199 too; not started");
  }, 30_000);

  it("points the existing site, HTTPS from certbot included, at the node's port and reloads nginx", () => {
    const r = run(`printf '%s' '${site(4100)}' > $D/site.conf; relay_site_port $D/site.conf 4180`);
    expect(r.rc, r.err).toBe("0");
    expect(readFileSync(`${r.dir}/site.conf`, "utf8")).toBe(site(4180));
    expect(r.calls).toEqual(["nginx -t", "systemctl reload nginx"]);
    expect(r.out).toContain("forwards to port 4180");
  }, 30_000);

  it("leaves a site that already forwards to the port alone, without reloading nginx", () => {
    const r = run(`printf '%s' '${site(4180)}' > $D/site.conf; relay_site_port $D/site.conf 4180`);
    expect(r.rc, r.err).toBe("0");
    expect(r.calls).toEqual([]);
  }, 30_000);

  it("puts the file back when nginx rejects the change", () => {
    const r = run(`printf '%s' '${site(4100)}' > $D/site.conf; relay_site_port $D/site.conf 4180`, { nginxOk: false });
    expect(r.rc, r.err).toBe("0");
    expect(readFileSync(`${r.dir}/site.conf`, "utf8")).toBe(site(4100));
    expect(r.out).toContain("!! relay site: nginx rejected port 4180");
  }, 30_000);

  it("says in the deploy log who listens on the node's port and whether it answers there", () => {
    const stubs = [
      `ss() { echo 'LISTEN 0 511 127.0.0.1:4180 0.0.0.0:* users:(("node",pid=4242,fd=21))'; }`,
      `ps() { echo ' academy-relay.service'; }`,
      `curl() { printf ok; }`,
      `sleep() { :; }`,
    ].join("\n");
    const r = run(`systemctl() { [ "$1" = is-active ] && echo active; }; relay_status 4180 ""`, { extra: stubs });
    expect(r.rc, r.err).toBe("0");
    expect(r.out).toContain(
      "relay node: active, port 4180 held by node (pid 4242, academy-relay.service), /health: ok",
    );
    const down = run(`systemctl() { [ "$1" = is-active ] && echo activating; }; relay_status 4180 ""`, {
      extra: "ss() { :; }\ncurl() { return 7; }\nsleep() { :; }",
    });
    expect(down.out).toContain("relay node: activating, port 4180 held by nobody, /health: no answer");
  }, 30_000);

  it("names 4180 everywhere the node is set up, never the admin console's 4100", () => {
    for (const rel of [
      "deploy/nginx-relay.conf",
      "deploy/Caddyfile",
      "deploy/relay.env.example",
      "apps/relay/src/main.ts",
    ]) {
      const text = read(rel);
      expect(text, rel).toContain("4180");
      expect(text, rel).not.toMatch(/127\.0\.0\.1:4100|RELAY_PORT=4100|\?\? 4100/);
    }
    expect(update).toContain("RELAY_PORT=4180");
    expect(update).toMatch(/rport=\$\(relay_port "\$conf"\) \|\| return 0\n\s+systemctl restart academy-relay/);
  });
});
