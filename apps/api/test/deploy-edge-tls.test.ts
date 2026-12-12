import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { uiSource } from "./shell-text.js";

/**
 * Post-quantum TLS at the edge (ADR 0610): deploy/edge-tls.sh run in bash with stand-ins for nginx,
 * openssl and systemctl. An OpenSSL older than 3.5 gets a warning and the classic groups; the http context
 * gets TLS 1.3 and the hybrid groups, and the lines of nginx.conf and certbot's options that would allow TLS 1.2 or
 * stand twice are taken out; nginx refusing the result puts every file back.
 */

const root = new URL("../../../", import.meta.url);
const script = readFileSync(new URL("deploy/edge-tls.sh", root), "utf8");
const template = readFileSync(new URL("deploy/nginx-tls.conf", root), "utf8");
// Git's bash on Windows (System32's bash is WSL's); elsewhere the one in PATH.
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const posix = (p: string) => p.replace(/\\/g, "/");

function run(lines: string[]) {
  const r = spawnSync(
    bash,
    [
      "-c",
      [
        uiSource(new URL("../../../", import.meta.url)),
        script,
        `fail() { echo "!! $*"; exit 1; }`,
        `log() { echo "== $*"; }`,
        ...lines,
      ].join("\n"),
    ],
    { encoding: "utf8" },
  );
  return { out: `${r.stdout}${r.stderr}`, status: r.status };
}

describe("the OpenSSL check", () => {
  it("knows which versions have the hybrid", () => {
    const r = run([
      `for v in 3.5.0 3.5.9 3.6.1 3.10.0 4.0.0 3.0.13 3.2.4 1.1.1w x; do openssl_pq_version "$v" && echo "$v yes" || echo "$v no"; done`,
    ]);
    expect(r.out.trim().split("\n")).toEqual([
      "3.5.0 yes",
      "3.5.9 yes",
      "3.6.1 yes",
      "3.10.0 yes",
      "4.0.0 yes",
      "3.0.13 no",
      "3.2.4 no",
      "1.1.1w no",
      "x no",
    ]);
  });

  it("warns about an OpenSSL older than 3.5 where nginx runs, goes on, and says nothing without nginx", () => {
    const old = run([
      `nginx() { :; }`,
      `openssl() { echo "OpenSSL 3.0.13 30 Jan 2024"; }`,
      "openssl_pq_check",
      "echo went-on",
    ]);
    expect(old.status).toBe(0);
    expect(old.out).toMatch(/OpenSSL 3\.0\.13; post-quantum TLS .* needs 3\.5 or newer/);
    expect(old.out).toContain("went-on");
    const fine = run([
      `nginx() { :; }`,
      `openssl() { echo "OpenSSL 3.5.1 1 Jul 2025"; }`,
      "openssl_pq_check",
      "echo went-on",
    ]);
    expect(fine.out.trim()).toBe("went-on");
    // No nginx (Docker with Caddy): nothing to check; the installer checks the system's OpenSSL before nginx.
    const none = run([`openssl() { echo "OpenSSL 3.0.13"; }`, "PATH=/nonexistent", "openssl_pq_check", "echo went-on"]);
    expect(none.out.trim()).toBe("went-on");
    const install = run([`openssl() { echo "OpenSSL 3.0.13"; }`, "openssl_pq_check install", "echo went-on"]);
    expect(install.out).toMatch(/classic key exchange[\s\S]*went-on/);
  });
});

describe("edge_tls", () => {
  function setUp(nginxAccepts: boolean, openssl = "3.5.1") {
    const dir = posix(mkdtempSync(join(tmpdir(), "edge-tls-")));
    mkdirSync(`${dir}/repo/deploy`, { recursive: true });
    mkdirSync(`${dir}/conf.d`, { recursive: true });
    writeFileSync(`${dir}/repo/deploy/nginx-tls.conf`, template);
    const nginxConf = "http {\n\tssl_protocols TLSv1 TLSv1.1 TLSv1.2 TLSv1.3; # Dropping SSLv3\n\tgzip on;\n}\n";
    const certbot =
      "ssl_session_cache shared:le_nginx_SSL:10m;\nssl_protocols TLSv1.2 TLSv1.3;\nssl_prefer_server_ciphers off;\n";
    const door = "server {\n\tssl_protocols TLSv1.3;\n\tssl_ecdh_curve X25519MLKEM768;\n}\n";
    writeFileSync(`${dir}/nginx.conf`, nginxConf);
    writeFileSync(`${dir}/options-ssl-nginx.conf`, certbot);
    writeFileSync(`${dir}/door.conf`, door);
    const files = ["nginx.conf", "options-ssl-nginx.conf", "door.conf"].map((f) => `${dir}/${f}`);
    const r = run([
      `nginx() { if [ "$1" = -T ]; then for f in ${files.join(" ")}; do echo "# configuration file $f:"; cat "$f"; done; else return ${nginxAccepts ? 0 : 1}; fi; }`,
      `systemctl() { echo "systemctl $*"; }`,
      `openssl() { echo "OpenSSL ${openssl}"; }`,
      `ACADEMY_PQ_TLS_CONF=${dir}/conf.d/academy-pq-tls.conf ACADEMY_PQ_TLS_KEEP=${dir}/keep`,
      `edge_tls ${dir}/repo`,
      "echo rc=$?",
    ]);
    const read = (f: string) => (existsSync(`${dir}/${f}`) ? readFileSync(`${dir}/${f}`, "utf8") : null);
    return { r, read, nginxConf, certbot, door };
  }

  it("puts TLS 1.3 and the hybrid into the http context and takes out what would allow less", () => {
    const { r, read, door } = setUp(true);
    expect(r.out).toContain("rc=0");
    expect(r.out).toContain("systemctl reload nginx");
    expect(read("conf.d/academy-pq-tls.conf")).toBe(template);
    expect(template).toMatch(/^ssl_protocols TLSv1\.3;$/m);
    expect(template).toMatch(/^ssl_ecdh_curve X25519MLKEM768:X25519:secp256r1:secp384r1;$/m);
    expect(read("nginx.conf")).toContain("# academy-pq-tls (ADR 0610): \tssl_protocols TLSv1 TLSv1.1");
    expect(read("nginx.conf")).toMatch(/^\tgzip on;$/m);
    expect(read("options-ssl-nginx.conf")).toContain("# academy-pq-tls (ADR 0610): ssl_protocols TLSv1.2 TLSv1.3;");
    expect(read("options-ssl-nginx.conf")).toMatch(/^ssl_prefer_server_ciphers off;$/m);
    // A site that already says TLS 1.3 and the hybrid keeps its lines.
    expect(read("door.conf")).toBe(door);
  });

  it("leaves the hybrid out everywhere on an OpenSSL older than 3.5, which nginx would refuse", () => {
    const { r, read } = setUp(true, "3.0.13");
    expect(r.out).toContain("nginx speaks TLS 1.3 with the classic key exchange");
    expect(read("conf.d/academy-pq-tls.conf")).toMatch(
      /^ssl_protocols TLSv1\.3;\nssl_ecdh_curve X25519:secp256r1:secp384r1;$/m,
    );
    // A site's own line with the hybrid (written on a newer system) goes; the http context's counts then.
    expect(read("door.conf")).toContain("# academy-pq-tls (ADR 0610): \tssl_ecdh_curve X25519MLKEM768;");
  });

  it("writes our other nginx files for the server's OpenSSL", () => {
    const door = posix(new URL("deploy/nginx-lab-door.conf", root).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
    const groups = (version: string) =>
      /^\tssl_ecdh_curve (.*);$/m.exec(
        run([`openssl() { echo "OpenSSL ${version}"; }`, `nginx_tls_file "${decodeURIComponent(door)}"`]).out,
      )?.[1];
    expect(groups("3.5.1")).toBe("X25519MLKEM768");
    expect(groups("3.0.13")).toBe("X25519");
  });

  it("puts every file back when nginx refuses the result", () => {
    const { r, read, nginxConf, certbot } = setUp(false);
    expect(r.out).toContain("rc=0");
    expect(r.out).toContain("!! nginx rejected TLS 1.3 with the post-quantum hybrid");
    expect(read("conf.d/academy-pq-tls.conf")).toBeNull();
    expect(read("nginx.conf")).toBe(nginxConf);
    expect(read("options-ssl-nginx.conf")).toBe(certbot);
  });
});
