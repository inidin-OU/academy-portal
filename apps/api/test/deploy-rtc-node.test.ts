import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { shellText, uiSource } from "./shell-text.js";

/**
 * A media server of its own (ADR 0480): the installer's role rtc (deploy/install-rtc-node.sh), LiveKit's
 * ports in the firewall (deploy/academy-network, version 3), its limits (deploy/sizing.sh,
 * deploy/provision.sh) and the role rtc on a portal whose LiveKit runs beside it (deploy/update.sh).
 */

const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const root = resolve(import.meta.dirname, "../../..");
const posix = (p: string) => p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
const run = (script: string, env: NodeJS.ProcessEnv = {}) => {
  const r = spawnSync(bash, ["-c", script], {
    encoding: "utf8",
    input: "",
    env: { ...process.env, MSYS_NO_PATHCONV: "1", ...env },
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
};
const read = (file: string) => readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n");

describe("academy-network: LiveKit's ports (version 3)", () => {
  const d = mkdtempSync(join(tmpdir(), "rtc-net-"));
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
  const base = 'THIS_ADDR=10.20.30.40\nPORTAL_ADDRS="10.20.30.10"\n';

  it("opens 80, 443 and LiveKit's media ports to everyone on a media server", () => {
    const r = check(`ACADEMY_ROLES="rtc"\n${base}`);
    expect(r.err).toBe("");
    expect(r.out).toContain("tcp dport { 80, 443 } accept");
    expect(r.out).toContain("tcp dport { 7881 } accept");
    expect(r.out).toContain("udp dport { 3478, 50000-60000, 30000-40000 } accept");
    // Nothing of the portal's, the lab's or the database's.
    expect(r.out).not.toMatch(/dport 7071|dport 4443|5432|6380/);
  });

  it("opens them where LiveKit runs beside the portal too, and nowhere without the role", () => {
    expect(check(`ACADEMY_ROLES="portal admin web rtc"\n${base}`).out).toContain("udp dport { 3478, 50000-60000");
    expect(check(`ACADEMY_ROLES="portal admin web"\n${base}`).out).not.toMatch(/udp dport|7881/);
  });

  it("takes other ports from roles.env and refuses what isn't a port or a range", () => {
    const own = check(`ACADEMY_ROLES="rtc"\n${base}RTC_TCP_PORTS="7881 7891"\nRTC_UDP_PORTS="3478 40000-45000"\n`);
    expect(own.out).toContain("tcp dport { 7881, 7891 } accept");
    expect(own.out).toContain("udp dport { 3478, 40000-45000 } accept");
    for (const bad of ["60000-50000", "0-10", "50000-70000", "5x", "1-2-3"]) {
      const r = check(`ACADEMY_ROLES="rtc"\n${base}RTC_UDP_PORTS="${bad}"\n`);
      expect(r.status, bad).not.toBe(0);
      expect(r.err, bad).toContain(`RTC_UDP_PORTS has "${bad}"`);
    }
    expect(check(`ACADEMY_ROLES="media"\n${base}`).err).toContain('unknown role "media"');
  });

  it("lets only the media servers reach a cluster's own Redis on the database server, never the platform's", () => {
    const db = 'ACADEMY_ROLES="db"\nTHIS_ADDR=10.20.30.20\nPORTAL_ADDRS="10.20.30.10"\n';
    const r = check(`${db}RTC_ADDRS="10.20.30.40 10.20.30.41"\nRTC_REDIS_PORT=6381\n`);
    expect(r.out).toContain("ip saddr { 10.20.30.40, 10.20.30.41 } tcp dport 6381 accept");
    // The platform's database and Redis stay the portal's.
    expect(r.out).toContain("ip saddr { 10.20.30.10 } tcp dport { 5432, 6380 } accept");
    expect(check(`${db}RTC_ADDRS="10.20.30.40"\nRTC_REDIS_PORT=6380\n`).err).toContain(
      "RTC_REDIS_PORT is the platform's Redis",
    );
    expect(check(`${db}RTC_ADDRS="10.20.30.40"\nRTC_REDIS_PORT=6379\n`).err).toContain("Redis's plain port");
    // Without media servers named, the port stays shut.
    expect(check(`${db}RTC_REDIS_PORT=6381\n`).out).not.toContain("6381");
  });

  it("is version 7 or newer (the tunnel-aware firewall), and the portal's deploy asks for 7", () => {
    expect(Number(/^ACADEMY_NETWORK_VERSION=(\d+)$/m.exec(read("deploy/academy-network"))?.[1])).toBeGreaterThanOrEqual(
      7,
    );
    expect(shellText(root, "deploy/update.sh")).toMatch(/^ACADEMY_NETWORK_MIN=7$/m);
  });
});

describe("sizing and provision: LiveKit's share", () => {
  const sizing = (args: string) => {
    const r = run(`bash '${posix(join(root, "deploy/sizing.sh"))}' ${args}`);
    return Object.fromEntries(
      r.out
        .split("\n")
        .map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l))
        .filter((m): m is RegExpExecArray => m !== null)
        .map((m) => [m[1], m[2]]),
    ) as Record<string, string>;
  };

  it("gives a media server of its own most of its memory for LiveKit", () => {
    const env = sizing("--roles rtc --mem-mb 16000 --cpus 8");
    expect(env.ACADEMY_ROLES).toBe("rtc");
    expect(env.LIVEKIT_RTC_MEMORY_MAX).toBe(`${env.BUDGET_MB}M`);
    expect(env.LIVEKIT_RTC_MEMORY_HIGH).toMatch(/^\d+M$/);
    expect(Object.keys(env).some((k) => k.startsWith("API_") || k.startsWith("PG_"))).toBe(false);
  });

  it("leaves LiveKit beside the portal without a unit limit, as before", () => {
    const env = sizing("--roles portal --modules live --mem-mb 8000 --cpus 4");
    expect(env.LIVEKIT_MEMORY_MAX).toBeTruthy();
    expect(env.LIVEKIT_RTC_MEMORY_MAX).toBeUndefined();
  });

  it("writes livekit.service's limits only with the role rtc (the optional prefix)", () => {
    const d = mkdtempSync(join(tmpdir(), "rtc-provision-"));
    mkdirSync(join(d, "bin"));
    writeFileSync(join(d, "bin", "systemctl"), "#!/usr/bin/env bash\nexit 1\n", { mode: 0o755 });
    const provision = (roles: string, modules: string) => {
      const dir = posix(join(d, roles.replace(/,/g, "-")));
      return run(
        [
          `bash '${posix(join(root, "deploy/sizing.sh"))}' --roles ${roles} --modules "${modules}" --mem-mb 8000 --cpus 4 --out '${dir}/sizing.env' >/dev/null`,
          `PATH='${posix(join(d, "bin"))}':"$PATH" SIZING_FILE='${dir}/sizing.env' SYSTEMD_DIR='${dir}/systemd' bash '${posix(join(root, "deploy/provision.sh"))}' >/dev/null`,
          `cat '${dir}/systemd/livekit.service.d/50-academy-sizing.conf' 2>/dev/null || echo NONE`,
        ].join("\n"),
      ).out;
    };
    const own = provision("rtc", "");
    expect(own).toContain("Slice=academy.slice");
    expect(own).toMatch(/^MemoryMax=\d+M$/m);
    expect(provision("portal", "live").trim()).toBe("NONE");
  }, 60_000);
});

// Every case runs many short shell processes: Git Bash on Windows starts each slowly (cases went past the
// 15 s of a developer machine there, by turns), so 60 s, as deploy-data-dir.test.ts.
describe("deploy/install-rtc-node.sh", { timeout: 60_000 }, () => {
  const script = posix(join(root, "deploy/install-rtc-node.sh"));
  // Sourced with what a test machine lacks stubbed: the user livekit and the DNS.
  const sourced = (dir: string, body: string, env: NodeJS.ProcessEnv = {}) =>
    run(
      [
        "set -euo pipefail",
        `. '${script}'`,
        "id() { return 0; }",
        "getent() { return 2; }",
        "hostname() { return 1; }",
        `CONF='${dir}/livekit.yaml' KEYS='${dir}/livekit-keys' REDIS_CA_DEST='${dir}/redis-ca.crt' ROLES_FILE='${dir}/roles.env'`,
        "RTC_HOST=rtc-par-1.academy.example.com API_HOST=api.academy.example.com",
        body,
      ].join("\n"),
      env,
    );
  const fresh = () => posix(mkdtempSync(join(tmpdir(), "rtc-node-")));

  it("makes its key and secret once, writes LiveKit's settings with the webhook to the API, and changes nothing the second time", () => {
    const d = fresh();
    const r = sourced(
      d,
      `RTC_NODE_IP=203.0.113.7; check_answers; rtc_keys; rtc_config; CHANGED=""; rtc_keys; rtc_config; echo "again=$CHANGED"`,
    );
    expect(r.err).toBe("");
    expect(r.out).toContain("again=");
    expect(r.out).not.toContain("again=1");
    const conf = readFileSync(join(d.replace(/^\/([a-z])\//, "$1:/"), "livekit.yaml"), "utf8");
    const keys = readFileSync(join(d.replace(/^\/([a-z])\//, "$1:/"), "livekit-keys"), "utf8").trim();
    expect(keys).toMatch(/^API[0-9a-f]{12}: [0-9a-f]{64}$/);
    const [key, secret] = keys.split(": ");
    expect(conf).toContain(`  ${key}: ${secret}\n`);
    expect(conf).toContain("  node_ip: 203.0.113.7\n");
    expect(conf).not.toContain("use_external_ip: true");
    expect(conf).toContain("  domain: rtc-par-1.academy.example.com\n");
    // The template's own host is gone (read from the template: the operator's name stays out of the code).
    const templateHost = /^ {2}domain: (\S+)$/m.exec(read("deploy/livekit.yaml"))?.[1];
    expect(templateHost).toBeTruthy();
    expect(conf).not.toContain(String(templateHost));
    expect(conf).toContain(
      `# BEGIN Academy attendance webhook\nwebhook:\n  api_key: "${key}"\n  urls:\n    - "https://api.academy.example.com/v1/livekit/webhook"\n# END Academy attendance webhook\n`,
    );
    // Nothing prints the secret.
    expect(r.out).not.toContain(secret);
    expect(conf).not.toContain("BEGIN Academy media cluster");
  });

  it("joins a cluster with its own Redis (TLS, its CA) and the first server's keys, and leaves it again", () => {
    const d = fresh();
    const r = sourced(
      d,
      [
        `printf 'pw-123\\n' > '${d}/pw'; printf 'ca' > '${d}/ca.crt'`,
        `printf 'APIfirst: %s\\n' "$(printf 'a%.0s' $(seq 1 40))" > '${d}/first-keys'`,
        `RTC_REDIS_ADDRESS=redis-rtc.internal:6381 RTC_REDIS_PASSWORD_FILE='${d}/pw' RTC_REDIS_CA_FILE='${d}/ca.crt' RTC_KEYS_FILE='${d}/first-keys'`,
        "check_answers; rtc_keys; rtc_config",
        `cp '${d}/livekit.yaml' '${d}/cluster.yaml'`,
        "unset RTC_REDIS_ADDRESS; rtc_config",
      ].join("\n"),
    );
    expect(r.err).toBe("");
    const win = d.replace(/^\/([a-z])\//, "$1:/");
    const cluster = readFileSync(join(win, "cluster.yaml"), "utf8");
    expect(cluster).toContain(`  APIfirst: ${"a".repeat(40)}\n`);
    expect(cluster).toContain(
      `# BEGIN Academy media cluster\nredis:\n  address: "redis-rtc.internal:6381"\n  password: "pw-123"\n  tls:\n    enabled: true\n    insecure: false\n    ca_cert_file: ${d}/redis-ca.crt\n# END Academy media cluster\n`,
    );
    // Without RTC_NODE_IP and a DNS name of this machine: STUN.
    expect(cluster).toContain("  use_external_ip: true\n");
    expect(readFileSync(join(win, "livekit.yaml"), "utf8")).not.toContain("redis:");
  });

  it("refuses the platform's Redis, a server with other keys, and values YAML would misread", () => {
    const d = fresh();
    writeFileSync(join(d.replace(/^\/([a-z])\//, "$1:/"), "roles.env"), 'DB_ADDRS="10.20.30.20"\n');
    const pw = `printf 'pw\\n' > '${d}/pw'; RTC_REDIS_PASSWORD_FILE='${d}/pw'`;
    const platform = sourced(d, `${pw}; RTC_REDIS_ADDRESS=10.20.30.20:6380; check_answers`);
    expect(platform.status).not.toBe(0);
    expect(platform.err).toContain("is the platform's Redis");
    expect(sourced(d, `${pw}; RTC_REDIS_ADDRESS=10.20.30.20:6381; check_answers; echo fine`).out).toContain("fine");
    expect(sourced(d, `${pw}; RTC_REDIS_ADDRESS=10.20.30.20:6379; check_answers`).err).toContain("plain port");
    const quote = sourced(
      d,
      `printf 'p"w\\n' > '${d}/pw'; RTC_REDIS_PASSWORD_FILE='${d}/pw' RTC_REDIS_ADDRESS=x.internal:6381; rtc_keys; rtc_config; echo GOT-HERE`,
    );
    expect(quote.status).not.toBe(0);
    expect(quote.err).toContain("holds a quote");
    expect(quote.out).not.toContain("GOT-HERE");
    const other = sourced(
      d,
      `printf 'APIother: %s\\n' "$(printf 'b%.0s' $(seq 1 40))" > '${d}/other'; RTC_KEYS_FILE='${d}/other'; rtc_keys`,
    );
    expect(other.err).toContain("holds other keys");
    expect(sourced(d, "RTC_HOST=Not_A_Host; check_answers").err).toContain("RTC_HOST is this server's DNS name");
  });

  it("is what install.sh's role rtc runs, after the packages and the limits", () => {
    const install = shellText(root, "install.sh");
    const fn = install.slice(
      install.indexOf("\nrtc_node() {"),
      install.indexOf("\n}\n", install.indexOf("\nrtc_node() {")),
    );
    expect(fn.indexOf("deploy/provision.sh")).toBeGreaterThan(fn.indexOf("auto_updates"));
    expect(fn.indexOf("deploy/install-rtc-node.sh")).toBeGreaterThan(fn.indexOf("deploy/provision.sh"));
    // The cluster Redis's password only as a file, never in the answers or the environment as text.
    expect(install).not.toMatch(/RTC_REDIS_PASSWORD=/);
    expect(install).toContain('read -r -s -p "The media cluster\'s Redis password: " pw');
  });
});

describe("deploy/update.sh: LiveKit beside the portal", () => {
  const update = shellText(root, "deploy/update.sh");
  const fn = update.slice(
    update.indexOf("\nrtc_firewall_role() {"),
    update.indexOf("\n}\n", update.indexOf("\nrtc_firewall_role() {")) + 3,
  );

  const roles = (version: number) => {
    const d = posix(mkdtempSync(join(tmpdir(), "rtc-roles-")));
    writeFileSync(
      join(d.replace(/^\/([a-z])\//, "$1:/"), "tool"),
      `#!/usr/bin/env bash\n[ "\${1:-}" != version ] || { echo ${version}; exit 0; }\n`,
      { mode: 0o755 },
    );
    return run(
      [
        uiSource(root),
        `printf '# x\\nACADEMY_ROLES="portal admin web"\\nTHIS_ADDR=10.20.30.10\\n' > '${d}/roles.env'`,
        fn,
        `export ACADEMY_ROLES_FILE='${d}/roles.env' ACADEMY_NETWORK_TOOL='${d}/tool'`,
        "rtc_firewall_role; rtc_firewall_role",
        `cat '${d}/roles.env'`,
      ].join("\n"),
    ).out;
  };

  it("names the role rtc in roles.env once, keeping the other roles", () => {
    const out = roles(3);
    expect(out).toContain('ACADEMY_ROLES="portal admin web rtc"');
    expect(out).toContain("THIS_ADDR=10.20.30.10");
    expect(out.match(/names the role rtc/g)).toHaveLength(1);
  });

  it("waits for the console's firewall tool when it doesn't know the role yet", () => {
    const out = roles(2);
    expect(out).toContain('ACADEMY_ROLES="portal admin web"\n');
    expect(out).toContain("academy-network 2 doesn't know its ports yet: update the admin console first");
  });

  it("does so right after LiveKit is installed", () => {
    expect(update).toMatch(
      /"\$dir\/deploy\/install-livekit\.sh" 9>&- \|\| warn "[^\n]*" 2>&1\n {2}rtc_firewall_role\n/,
    );
  });
});
