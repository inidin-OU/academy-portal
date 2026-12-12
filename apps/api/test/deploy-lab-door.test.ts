import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { shellText, uiSource } from "./shell-text.js";

/**
 * Lab nodes in the private network (ADR 0213, addendum: the nodes, rented ones too, sit in the
 * private network; TLS as for the database and Redis, no tunnel). deploy/update.sh's lab door: the lab
 * CA and the door's certificate for the portal's private address, and nginx with TLS as the nodes' only
 * way in, to their API paths alone. Nodes pair with the console (ADR 0492) and build their images
 * themselves (ADR 0493): the registry of before and the join file go. Run in bash with stand-ins for
 * docker, nginx and systemctl; openssl is the real one.
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (f: string) => readFileSync(join(root, f), "utf8").replace(/\r\n/g, "\n");
const update = shellText(root, "deploy/update.sh");
const fn = (name: string) => {
  const m = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, "m").exec(update);
  if (!m) throw new Error(`${name} not in update.sh`);
  return m[0];
};
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const posix = (p: string) => p.replace(/\\/g, "/");
const unix = (p: string) => posix(p).replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
const openssl = spawnSync(bash, ["-c", "openssl version"], { encoding: "utf8" }).status === 0;

describe("the lab door's nginx sites", () => {
  const door = read("deploy/nginx-lab-door.conf");
  const tunnel = read("deploy/nginx-lab-tunnel.conf");

  it("lets nodes in with TLS on the private address, to their API paths, nothing else", () => {
    expect(door).toMatch(/listen 192\.0\.2\.10:4443 ssl;/);
    expect(door).toContain("ssl_certificate /etc/academy/lab-ca/door.crt;");
    expect(door).toContain("ssl_certificate_key /etc/academy/lab-ca/door.key;");
    expect(door).toContain("ssl_protocols TLSv1.3;");
    for (const site of [door, tunnel]) {
      const locations = [...site.matchAll(/^\tlocation (\S+) \{/gm)].map((m) => m[1]);
      expect(locations).toEqual(["/v1/lab-nodes/", "/"]);
      expect(site).toMatch(/location \/ \{\n\t\treturn 404;/);
    }
  });

  it("has no registry of before (ADR 0488), in the door or in the tunnel", () => {
    for (const site of [door, tunnel]) {
      expect(site).not.toMatch(/\/v2\/|registry_write|127\.0\.0\.1:5000|X-Academy-Door-|__LAB_REGISTRY_WRITE_KEY__/);
    }
    expect(door).not.toContain("ssl_verify_client");
    expect(tunnel).not.toMatch(/listen [^;]*:5000;/);
  });
});

describe("deploy/update.sh: the door, and the registry of before gone", () => {
  it("removes what the registry of before left: its container, its images, its keys, the join file", () => {
    expect(update).not.toMatch(
      /docker run [^\n]*academy-registry|registry:[\d.]+|LAB_REGISTRY_WRITE_KEY|lab-join\.env\.new/,
    );
    expect(update).not.toMatch(/^(lab_registry|lab_registry_key|old_registry_token)\(\)/m);
    const dir = posix(mkdtempSync(join(tmpdir(), "lab-registry-gone-")));
    mkdirSync(`${dir}/registry/docker`, { recursive: true });
    const r = spawnSync(
      bash,
      [
        "-c",
        [
          "set -euo pipefail",
          uiSource(new URL("../../../", import.meta.url)),
          fn("lab_registry_gone"),
          `docker() { echo "docker $*" >> "${unix(dir)}/calls"; }`,
          `rm() { echo "rm $*" >> "${unix(dir)}/calls"; }`,
          `mountpoint() { return 1; }`,
          `ACADEMY_LAB_REGISTRY_DIR="${unix(dir)}/registry" lab_registry_gone; echo "rc $?"`,
        ].join("\n"),
      ],
      { encoding: "utf8" },
    );
    expect(r.stdout).toContain("rc 0");
    const calls = readFileSync(`${dir}/calls`, "utf8");
    expect(calls).toContain("docker rm -f academy-registry");
    expect(calls).toContain(`rm -rf ${unix(dir)}/registry`);
    expect(calls).toContain(
      "rm -f /etc/academy/lab-registry-write.key /etc/academy/release/registry-token /etc/academy/lab-join.env",
    );
    // Both the door and the tunnel take it away.
    expect(fn("lab_door")).toContain("  lab_registry_gone\n");
    expect(fn("lab_tunnel")).toContain("  lab_registry_gone\n");
  });

  // 28.11.2026: the folder was a data folder, so a bind mount of DATA_DIR, which rm can't remove; under set -e
  // the failed rm ended the deploy right after the switch, and the docs site and the companions after it never ran.
  it("never ends the deploy: a folder that is a mount is emptied and stays, a folder rm can't take is named", () => {
    const go = (mounted: boolean, rmWorks: boolean) => {
      const dir = posix(mkdtempSync(join(tmpdir(), "lab-registry-mount-")));
      mkdirSync(`${dir}/registry/docker/blobs`, { recursive: true });
      writeFileSync(`${dir}/registry/docker/blobs/layer`, "x");
      const r = spawnSync(
        bash,
        [
          "-c",
          [
            "set -euo pipefail",
            uiSource(new URL("../../../", import.meta.url)),
            fn("lab_registry_gone"),
            `docker() { [ "$1" != rm ]; }`,
            `mountpoint() { return ${mounted ? 0 : 1}; }`,
            rmWorks ? "" : `rm() { [ "$1" = -f ] || return 1; }`,
            `ACADEMY_LAB_REGISTRY_DIR="${unix(dir)}/registry" lab_registry_gone`,
            `echo "went on"`,
          ].join("\n"),
        ],
        { encoding: "utf8" },
      );
      return { r, dir };
    };
    const mount = go(true, false);
    expect(mount.r.stdout).toContain("went on");
    expect(mount.r.stdout).toContain("is still a mount of the data folder");
    expect(existsSync(`${mount.dir}/registry`)).toBe(true);
    expect(existsSync(`${mount.dir}/registry/docker`)).toBe(false);
    const stuck = go(false, false);
    expect(stuck.r.stdout).toContain("went on");
    expect(stuck.r.stdout).toContain("could not be removed (sudo rm -rf");
    expect(stuck.r.stdout).toContain("!! lab registry: the container academy-registry could not be removed");
  });

  it("opens the door only with ACADEMY_LAB_NODES=internal and a private IPv4 address, after the tunnel's step", () => {
    expect(update).toMatch(/\n  lab_tunnel "\$dir" "\$services"\n  lab_door "\$dir" "\$services"\n/);
    const run = (vars: string) => {
      const dir = posix(mkdtempSync(join(tmpdir(), "lab-door-")));
      writeFileSync(`${dir}/api.env`, "PORT=4000\n");
      return spawnSync(
        bash,
        [
          "-c",
          [
            uiSource(new URL("../../../", import.meta.url)),
            fn("lab_door"),
            `log() { echo "== $*"; }`,
            `lab_ca() { echo "lab_ca $*"; }`,
            `lab_registry_gone() { :; }`,
            `nginx() { :; }`,
            `env_file=${unix(dir)}/api.env`,
            `${vars} lab_door /nonexistent`,
          ].join("\n"),
        ],
        { encoding: "utf8" },
      );
    };
    expect(run("ACADEMY_LAB_NODES=").stdout).toBe("");
    expect(run("ACADEMY_LAB_NODES=wireguard ACADEMY_LAB_DOOR_ADDR=10.20.30.10").stdout).toBe("");
    const r = run("ACADEMY_LAB_NODES=internal ACADEMY_LAB_DOOR_ADDR='10.20.30.10;rm'");
    expect(r.stdout, r.stderr).toContain(
      "!! ACADEMY_LAB_DOOR_ADDR (this server's private address) is missing or no IPv4 address",
    );
    expect(r.stdout).not.toContain("lab_ca");
  });

  it.skipIf(!openssl)(
    "makes the lab CA once and the door's certificate for the address, anew when the address changes",
    () => {
      const dir = posix(mkdtempSync(join(tmpdir(), "lab-ca-")));
      mkdirSync(`${dir}/etc`, { recursive: true });
      const run = (addr: string) =>
        spawnSync(
          bash,
          [
            "-c",
            [
              `LAB_CA_FILE="${dir}"/etc/lab-ca.crt LAB_CA_DIR="${dir}"/etc/lab-ca`,
              // NTFS takes no mode from Git Bash's install; the modes are checked off Windows below.
              process.platform === "win32" ? `install() { shift 3; mkdir -p "$@"; }` : "",
              fn("lab_ca"),
              `lab_ca ${addr}; echo "rc $?"`,
              // Git Bash would make openssl's -subj "/CN=…" a Windows path.
            ].join("\n"),
          ],
          { encoding: "utf8", env: { ...process.env, MSYS_NO_PATHCONV: "1" } },
        );
      let r = run("10.20.30.10");
      expect(r.stdout, r.stderr).toContain("rc 0");
      expect(r.stdout).toContain("lab CA: made");
      expect(r.stdout).toContain("lab door: certificate for 10.20.30.10");
      const ca = `${dir}/etc/lab-ca.crt`;
      const crt = `${dir}/etc/lab-ca/door.crt`;
      const check = (ip: string) =>
        spawnSync(
          bash,
          ["-c", `openssl verify -CAfile ${ca} ${crt} && openssl x509 -noout -checkip ${ip} -in ${crt}`],
          { encoding: "utf8", env: { ...process.env, MSYS_NO_PATHCONV: "1" } },
        ).stdout;
      expect(check("10.20.30.10")).toMatch(/OK[\s\S]*does match/);
      // The CA's key never goes into the certificate a node gets.
      expect(readFileSync(`${dir}/etc/lab-ca.crt`, "utf8")).not.toContain("PRIVATE KEY");
      if (process.platform !== "win32") {
        expect(statSync(`${dir}/etc/lab-ca/ca.key`).mode & 0o777).toBe(0o600);
        expect(statSync(`${dir}/etc/lab-ca/door.key`).mode & 0o777).toBe(0o600);
        expect(statSync(`${dir}/etc/lab-ca`).mode & 0o777).toBe(0o700);
        expect(statSync(`${dir}/etc/lab-ca.crt`).mode & 0o777).toBe(0o644);
      }
      const before = readFileSync(`${dir}/etc/lab-ca/door.crt`, "utf8");
      r = run("10.20.30.10");
      expect(r.stdout).toBe("rc 0\n");
      expect(readFileSync(`${dir}/etc/lab-ca/door.crt`, "utf8")).toBe(before);
      r = run("10.20.30.12");
      expect(r.stdout).not.toContain("lab CA: made");
      expect(r.stdout).toContain("lab door: certificate for 10.20.30.12");
      expect(check("10.20.30.12")).toMatch(/OK[\s\S]*does match/);
    },
    // Three runs of bash and openssl: on Windows under a whole run more than the local 15 s.
    60_000,
  );

  it("hands the API the door and the CA, and no join file: nodes pair with the console", () => {
    const door = fn("lab_door");
    expect(door).toContain(
      `printf 'LAB_DOOR_URL=https://%s:%s\\nLAB_DOOR_CA_FILE=%s\\n' "$addr" "$port" "$LAB_CA_FILE" >> "$env_file"`,
    );
    expect(door).not.toMatch(/lab-join\.env|LAB_CA_B64|ca\.key/);
  });
});

describe("the portal's installer: the door by default, the tunnel only when asked, no lab node here", () => {
  const install = shellText(root, "install.sh");

  it("sets up the portal's door by default, the tunnel only with LAB_NODES=wireguard", () => {
    expect(install).toContain(
      `answer LAB_NODES "How lab nodes reach this portal server: internal (the private network, TLS) or wireguard (a tunnel over the internet)" internal`,
    );
    expect(install).toContain(
      `printf 'ACADEMY_LAB_NODES=internal\\nACADEMY_LAB_DOOR_ADDR=%s\\n' "\${THIS_ADDR:-$(private_address)}" >> "$DEPLOY_CONFIG"`,
    );
    expect(install).toMatch(/if \[ "\$\{LAB_NODES:-internal\}" = wireguard \]; then\n\s+printf 'ACADEMY_LAB_TUNNEL=on/);
    expect(install).toContain("LAB_NODES=${LAB_NODES:-internal}\nEOF");
  });

  it("installs no lab node: those come from their own repository (ADR 0497)", () => {
    expect(install).toContain(
      'lab) fail "lab nodes install from their own repository (https://github.com/inidin-OU/academy-lab-node, ADR 0497): clone it on the node and run its install.sh" ;;',
    );
    expect(install).not.toMatch(/install-lab-node\.sh|lab-pair\.mjs|--pair-again|ACADEMY_LAB_LOCAL/);
    for (const gone of ["deploy/install-lab-node.sh", "deploy/lab-pair.mjs", "deploy/install-lab-sandbox.sh"])
      expect(existsSync(join(root, gone)), gone).toBe(false);
  });
});
