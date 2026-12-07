import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { shellText } from "./shell-text.js";

/**
 * Our own TURN server (ADR 0484): the installer's role turn (deploy/install-turn-node.sh), its ports in the
 * firewall (deploy/academy-network, version 4), its limits, and the console's host probe on the node roles.
 */

const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const root = resolve(import.meta.dirname, "../../..");
const posix = (p: string) => p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
const native = (p: string) => p.replace(/^\/([a-z])\//, "$1:/");
const run = (script: string, env: NodeJS.ProcessEnv = {}) => {
  const r = spawnSync(bash, ["-c", script], {
    encoding: "utf8",
    input: "",
    env: { ...process.env, MSYS_NO_PATHCONV: "1", ...env },
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
};
const read = (file: string) => readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n");

describe("academy-network: a TURN server's ports (version 4)", () => {
  const d = mkdtempSync(join(tmpdir(), "turn-net-"));
  mkdirSync(join(d, "bin"));
  writeFileSync(join(d, "bin", "nft"), "#!/usr/bin/env bash\nexit 0\n", { mode: 0o755 });
  const check = (roles: string) => {
    writeFileSync(join(d, "roles.env"), roles);
    return run(`PATH='${posix(join(d, "bin"))}':"$PATH" bash '${posix(join(root, "deploy/academy-network"))}' check`, {
      ACADEMY_RELEASE_NOT_ROOT: "test",
      ACADEMY_ROLES_FILE: posix(join(d, "roles.env")),
      ACADEMY_NETWORK_DIR: posix(join(d, "net")),
    });
  };
  const base = 'THIS_ADDR=10.20.30.50\nPORTAL_ADDRS="10.20.30.10"\n';

  it("opens 80 for the certificate, TURN and TURN over TLS, and the relays, to everyone", () => {
    const r = check(`ACADEMY_ROLES="turn"\n${base}`);
    expect(r.err).toBe("");
    expect(r.out).toContain("tcp dport { 80, 3478, 5349 } accept");
    expect(r.out).toContain("udp dport { 3478, 49152-65535 } accept");
    // No web server's 443, nothing of LiveKit's, the portal's or the database's.
    expect(r.out).not.toMatch(/443|7881|50000|dport 7071|5432|6380/);
  });

  it("takes other ports from roles.env and refuses what isn't a port or a range", () => {
    const own = check(`ACADEMY_ROLES="turn"\n${base}TURN_TCP_PORTS="3478 443"\nTURN_UDP_PORTS="3478 40000-49999"\n`);
    expect(own.out).toContain("tcp dport { 80, 3478, 443 } accept");
    expect(own.out).toContain("udp dport { 3478, 40000-49999 } accept");
    expect(check(`ACADEMY_ROLES="turn"\n${base}TURN_UDP_PORTS="70000"\n`).err).toContain('TURN_UDP_PORTS has "70000"');
  });

  it("is version 4 or newer (5: the only firewall)", () => {
    expect(Number(/^ACADEMY_NETWORK_VERSION=(\d+)$/m.exec(read("deploy/academy-network"))?.[1])).toBeGreaterThanOrEqual(
      4,
    );
  });
});

describe("sizing and provision: coturn's share", () => {
  it("writes coturn.service's limits only on a TURN server", () => {
    const d = mkdtempSync(join(tmpdir(), "turn-provision-"));
    mkdirSync(join(d, "bin"));
    writeFileSync(join(d, "bin", "systemctl"), "#!/usr/bin/env bash\nexit 1\n", { mode: 0o755 });
    const provision = (roles: string) => {
      const dir = posix(join(d, roles));
      return run(
        [
          `bash '${posix(join(root, "deploy/sizing.sh"))}' --roles ${roles} --mem-mb 4000 --cpus 2 --out '${dir}/sizing.env' >/dev/null`,
          `grep -E '^TURN_' '${dir}/sizing.env' || true`,
          `PATH='${posix(join(d, "bin"))}':"$PATH" SIZING_FILE='${dir}/sizing.env' SYSTEMD_DIR='${dir}/systemd' bash '${posix(join(root, "deploy/provision.sh"))}' >/dev/null`,
          `cat '${dir}/systemd/coturn.service.d/50-academy-sizing.conf' 2>/dev/null || echo NONE`,
        ].join("\n"),
      ).out;
    };
    const turn = provision("turn");
    expect(turn).toMatch(/^TURN_MEMORY_MAX=3400M$/m);
    expect(turn).toContain("Slice=academy.slice");
    expect(turn).toMatch(/^MemoryMax=3400M$/m);
    expect(provision("lab")).toContain("NONE");
  }, 60_000);
});

describe("deploy/install-turn-node.sh", () => {
  const script = posix(join(root, "deploy/install-turn-node.sh"));
  const sourced = (dir: string, body: string) =>
    run(
      [
        "set -euo pipefail",
        `. '${script}'`,
        "getent() { return 2; }",
        "chgrp() { return 0; }",
        `CONF='${dir}/turnserver.conf' SECRET='${dir}/turn-secret' CERTS='${dir}/certs' SYSTEMD_DIR='${dir}/systemd'`,
        "TURN_HOST=turn.academy.example.com",
        body,
      ].join("\n"),
    );
  const fresh = () => posix(mkdtempSync(join(tmpdir(), "turn-node-")));

  it("makes its secret once and writes coturn's settings: short-lived credentials, TLS, no way into private networks", () => {
    const d = fresh();
    const r = sourced(
      d,
      "check_answers; turn_secret; turn_config; CHANGED=''; turn_secret; turn_config; echo \"again=$CHANGED\"",
    );
    expect(r.err).toBe("");
    expect(r.out).toContain("again=\n");
    const secret = readFileSync(join(native(d), "turn-secret"), "utf8").trim();
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(r.out).not.toContain(secret);
    const conf = readFileSync(join(native(d), "turnserver.conf"), "utf8");
    for (const line of [
      "listening-port=3478",
      "tls-listening-port=5349",
      "min-port=49152",
      "max-port=65535",
      "realm=turn.academy.example.com",
      "use-auth-secret",
      `static-auth-secret=${secret}`,
      `cert=${d}/certs/fullchain.pem`,
      "no-tlsv1",
      "no-tlsv1_1",
      "no-tcp-relay",
      "no-multicast-peers",
      "no-cli",
      "user-quota=12",
    ])
      expect(conf, line).toMatch(new RegExp(`^${line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
    // Our private network, loopback, link-local and the cloud's metadata address are no relay targets.
    for (const range of [
      "10.0.0.0-10.255.255.255",
      "172.16.0.0-172.31.255.255",
      "192.168.0.0-192.168.255.255",
      "127.0.0.0-127.255.255.255",
      "169.254.0.0-169.254.255.255",
      "100.64.0.0-100.127.255.255",
      "::1",
      "fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
      "fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
    ])
      expect(conf).toContain(`\ndenied-peer-ip=${range}\n`);
    expect(conf).not.toMatch(/allow-loopback-peers|^user=|lt-cred-mech/m);
    expect(conf).not.toContain("external-ip");
  });

  it("names the public address behind NAT, and refuses a wrong name, address or relay range", () => {
    const d = fresh();
    expect(sourced(d, "TURN_PUBLIC_IP=203.0.113.9; check_answers; turn_secret; turn_config").err).toBe("");
    expect(readFileSync(join(native(d), "turnserver.conf"), "utf8")).toContain("\nexternal-ip=203.0.113.9\n");
    expect(sourced(d, "TURN_HOST=Not_A_Host; check_answers").err).toContain("TURN_HOST is this server's DNS name");
    expect(sourced(d, "TURN_PUBLIC_IP=10.0.0; check_answers").err).toContain("TURN_PUBLIC_IP is an IPv4 address");
    expect(sourced(d, "RELAY_MIN=80; check_answers").err).toContain("relay ports are a range");
  });

  it("puts coturn on the installation's settings with a drop-in, and the renewed certificate in coturn's reach", () => {
    const d = fresh();
    const r = sourced(
      d,
      `command() { echo /usr/bin/turnserver; }; turn_unit; cat '${d}/systemd/coturn.service.d/10-academy.conf'`,
    );
    expect(r.out).toContain("ExecStart=\nExecStart=/usr/bin/turnserver -c");
    expect(r.out).toContain("--pidfile=");
    const text = read("deploy/install-turn-node.sh");
    expect(text).toContain('certbot certonly --standalone -d "$TURN_HOST"');
    expect(text).toMatch(/install -m 640 -g \$group "\/etc\/letsencrypt\/live\/\$TURN_HOST\/privkey\.pem"/);
  });
});

describe("install.sh: the role turn and the host probe of the node roles", () => {
  const install = shellText(root, "install.sh");
  const fn = (name: string) => {
    const start = install.indexOf(`\n${name}() {`);
    return install.slice(start, install.indexOf("\n}\n", start + 1));
  };

  it("installs coturn and certbot, the limits, then deploy/install-turn-node.sh; never beside LiveKit", () => {
    const node = fn("turn_node");
    expect(node).toMatch(/apt-get install -y -qq [^\n]*coturn certbot/);
    expect(node.indexOf("deploy/install-turn-node.sh")).toBeGreaterThan(node.indexOf("deploy/provision.sh"));
    expect(fn("turn_checks")).toContain("/etc/academy/livekit.yaml");
  });

  it("asks a node for the console's address and its probe certificate, and runs the probe after roles.env", () => {
    const ask = fn("ask_network");
    expect(ask).toContain(
      'maybe ADMIN_ADDRS "The admin console\'s private address (it reads this server\'s status)" "$PORTAL_ADDRS"',
    );
    expect(ask).toContain("ask_host_probe");
    expect(fn("ask_host_probe")).toContain('grep -q "BEGIN CERTIFICATE" "$HOST_PROBE_CLIENT_CERT"');
    const main = fn("main");
    expect(main.indexOf("host_probe_node")).toBeGreaterThan(main.indexOf("turn_node"));
    expect(main.indexOf("host_probe_node")).toBeLessThan(main.indexOf("summary"));
  });
});
