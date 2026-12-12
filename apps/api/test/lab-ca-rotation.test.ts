/**
 * The lab CA's and the lab door's lifetimes and rotation (deploy/lab-ca.sh, ADR 0617, post-quantum stage 2): a CA of a
 * year at most, the next one made 120 days before its end and handed to the nodes in the bundle, the switch once
 * they had time to fetch it (or with 45 days left), a door certificate of 90 days at most. Since post-quantum stage 3
 * (ADR 0624) the CA and the door are ML-DSA-65, and an install from before moves there by the same rotation. Run in
 * bash with the real openssl (without ML-DSA, the P-256 way is tested and the ML-DSA cases skip; the installer end to
 * end on Debian 13 runs them); the time is moved by the CA's lifetime (LAB_CA_DAYS), not by the clock.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const posix = (p: string) => p.replace(/\\/g, "/");
// Git Bash would make openssl's -subj "/CN=…" a Windows path.
const env = { ...process.env, MSYS_NO_PATHCONV: "1" };
const sh = (script: string) => spawnSync(bash, ["-c", script], { encoding: "utf8", env });
const openssl = sh("openssl version").status === 0;
const mlDsa = openssl && sh("openssl list -signature-algorithms | grep -qi ml-dsa-65").status === 0;
const script = posix(join(root, "deploy/lab-ca.sh"));

// Git Bash splits PATH at the drive's colon: /c/… there.
const inPath = (dir: string) => `PATH="${dir.replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`)}:$PATH"`;

/** A fresh folder and a run of lab-ca.sh in it, with settings in front. */
function place() {
  const dir = posix(mkdtempSync(join(tmpdir(), "lab-ca-")));
  mkdirSync(`${dir}/etc`, { recursive: true });
  // A machine's own nginx refuses every nginx -t without root: one that takes any key, unless a test brings another.
  mkdirSync(`${dir}/any`);
  writeFileSync(`${dir}/any/nginx`, "#!/bin/sh\n", { mode: 0o755 });
  const run = (addr: string, vars = "") =>
    sh(
      [
        `export ACADEMY_LAB_CA_FILE="${dir}/etc/lab-ca.crt" ACADEMY_LAB_CA_DIR="${dir}/etc/lab-ca" ACADEMY_LAB_DOOR_CERT="${dir}/etc/lab-door.crt"`,
        // NTFS takes no mode from Git Bash's install.
        process.platform === "win32"
          ? `install() { local a=() d=""; while [ $# -gt 0 ]; do case $1 in -d) d=1 ;; -m) shift ;; *) a+=("$1") ;; esac; shift; done; if [ -n "$d" ]; then mkdir -p "\${a[@]}"; else cp "\${a[@]}"; fi; }; export -f install`
          : "",
        // Without ML-DSA in this openssl, the P-256 way of before.
        `${mlDsa ? "" : "LAB_CA_KEY_ALG=ec-p256"} ${inPath(`${dir}/any`)} ${vars} bash "${script}" ${addr}; echo "rc $?"`,
      ].join("\n"),
    );
  const certs = () => (readFileSync(`${dir}/etc/lab-ca.crt`, "utf8").match(/BEGIN CERTIFICATE/g) ?? []).length;
  const doorFrom = (ca: string) =>
    sh(`openssl verify -CAfile "${dir}/etc/lab-ca/${ca}.crt" "${dir}/etc/lab-ca/door.crt"`).status === 0;
  const days = (file: string) =>
    Number(
      sh(
        `echo $(( ($(date -d "$(openssl x509 -noout -enddate -in "${file}" | cut -d= -f2)" +%s) - $(date +%s)) / 86400 ))`,
      ).stdout.trim(),
    );
  const alg = (file: string) =>
    sh(`openssl x509 -noout -text -in "${file}"`).stdout.match(/Public Key Algorithm: *(\S+)/)?.[1] ?? "none";
  return { dir, run, certs, doorFrom, days, alg };
}

describe.skipIf(!openssl)("the lab CA's rotation", () => {
  it("makes a CA of a year and a door certificate of 90 days, once, anew when the address changes", () => {
    const { dir, run, certs, doorFrom, days } = place();
    let r = run("10.20.30.10");
    expect(r.stdout, r.stderr).toContain("rc 0");
    expect(r.stdout).toContain("lab CA: made");
    expect(r.stdout).toContain("lab door: certificate for 10.20.30.10");
    expect(certs()).toBe(1);
    expect(doorFrom("ca")).toBe(true);
    expect(days(`${dir}/etc/lab-ca/ca.crt`)).toBeLessThanOrEqual(365);
    expect(days(`${dir}/etc/lab-ca/door.crt`)).toBeLessThanOrEqual(90);
    // The CA's key never goes into what the nodes get; the door's public half is there for the probe's facts.
    expect(readFileSync(`${dir}/etc/lab-ca.crt`, "utf8")).not.toContain("PRIVATE KEY");
    expect(readFileSync(`${dir}/etc/lab-door.crt`, "utf8")).not.toContain("PRIVATE KEY");
    if (process.platform !== "win32") {
      expect(statSync(`${dir}/etc/lab-ca/ca.key`).mode & 0o777).toBe(0o600);
      expect(statSync(`${dir}/etc/lab-ca/door.key`).mode & 0o777).toBe(0o600);
      expect(statSync(`${dir}/etc/lab-ca`).mode & 0o777).toBe(0o700);
      expect(statSync(`${dir}/etc/lab-ca.crt`).mode & 0o777).toBe(0o644);
    }
    const door = readFileSync(`${dir}/etc/lab-ca/door.crt`, "utf8");
    r = run("10.20.30.10");
    expect(r.stdout).toBe("rc 0\n");
    expect(readFileSync(`${dir}/etc/lab-ca/door.crt`, "utf8")).toBe(door);
    r = run("10.20.30.12");
    expect(r.stdout).not.toContain("lab CA: made");
    expect(r.stdout).toContain("lab door: certificate for 10.20.30.12");
  }, 60_000);

  it("hands the nodes the next CA 120 days before the end, and the door stays with the current one", () => {
    const { run, certs, doorFrom } = place();
    expect(run("10.20.30.10", "LAB_CA_DAYS=100").stdout).toContain("lab CA: made");
    const r = run("10.20.30.10");
    expect(r.stdout, r.stderr).toContain("the next one is made");
    expect(certs()).toBe(2);
    expect(doorFrom("ca")).toBe(true);
    // Nothing more until it is time to switch.
    expect(run("10.20.30.10").stdout).toBe("rc 0\n");
  }, 60_000);

  it("switches with 45 days left: the door from the new CA, the one before still trusted", () => {
    const { dir, run, certs, doorFrom } = place();
    run("10.20.30.10", "LAB_CA_DAYS=40");
    const old = readFileSync(`${dir}/etc/lab-ca/ca.crt`, "utf8");
    const r = run("10.20.30.10");
    expect(r.stdout, r.stderr).toContain("switched to the next one");
    expect(r.stdout).toContain("lab door: certificate for 10.20.30.10");
    expect(readFileSync(`${dir}/etc/lab-ca/ca.crt`, "utf8")).not.toBe(old);
    expect(readFileSync(`${dir}/etc/lab-ca/previous.crt`, "utf8")).toBe(old);
    expect(certs()).toBe(2);
    expect(doorFrom("ca")).toBe(true);
  }, 60_000);

  it.skipIf(!mlDsa)(
    "makes a new install's CA and door ML-DSA-65 (stage 3, ADR 0624)",
    () => {
      const { dir, run, doorFrom, alg } = place();
      expect(run("10.20.30.10").stdout).toContain("lab CA: made");
      expect(alg(`${dir}/etc/lab-ca/ca.crt`)).toBe("ML-DSA-65");
      expect(alg(`${dir}/etc/lab-ca/door.crt`)).toBe("ML-DSA-65");
      expect(doorFrom("ca")).toBe(true);
    },
    60_000,
  );

  it.skipIf(!mlDsa)(
    "moves an install from before: the ML-DSA CA joins the bundle first, the P-256 door stays until the switch",
    () => {
      const { dir, run, certs, doorFrom, alg } = place();
      run("10.20.30.10", "LAB_CA_KEY_ALG=ec-p256");
      expect(alg(`${dir}/etc/lab-ca/door.crt`)).toBe("id-ecPublicKey");
      const r = run("10.20.30.10");
      expect(r.stdout, r.stderr).toContain("the next one is made (ml-dsa-65)");
      expect(alg(`${dir}/etc/lab-ca/next.crt`)).toBe("ML-DSA-65");
      // The nodes trust both; the door is still the P-256 one, from the P-256 CA.
      expect(certs()).toBe(2);
      expect(alg(`${dir}/etc/lab-ca/door.crt`)).toBe("id-ecPublicKey");
      expect(doorFrom("ca")).toBe(true);
      expect(run("10.20.30.10").stdout).toBe("rc 0\n");
    },
    60_000,
  );

  it.skipIf(!mlDsa)(
    "switches the door to an ML-DSA key from the ML-DSA CA, and keeps the P-256 CA trusted until it runs out",
    () => {
      const { dir, run, certs, doorFrom, alg } = place();
      run("10.20.30.10", "LAB_CA_KEY_ALG=ec-p256 LAB_CA_DAYS=40");
      const old = readFileSync(`${dir}/etc/lab-ca/ca.crt`, "utf8");
      const r = run("10.20.30.10");
      expect(r.stdout, r.stderr).toContain("switched to the next one");
      expect(alg(`${dir}/etc/lab-ca/ca.crt`)).toBe("ML-DSA-65");
      expect(alg(`${dir}/etc/lab-ca/door.crt`)).toBe("ML-DSA-65");
      expect(doorFrom("ca")).toBe(true);
      expect(readFileSync(`${dir}/etc/lab-ca/previous.crt`, "utf8")).toBe(old);
      expect(certs()).toBe(2);
    },
    60_000,
  );

  /** A stand-in nginx on the PATH: its -t takes a key unless `refuse` (a grep pattern on its text) matches it. */
  const fakeNginx = (dir: string, refuse: string) => {
    mkdirSync(`${dir}/bin`, { recursive: true });
    writeFileSync(
      `${dir}/bin/nginx`,
      [
        "#!/usr/bin/env bash",
        'while [ $# -gt 0 ]; do [ "$1" = -c ] && conf=$2; shift; done',
        'key=$(sed -n "s/.*ssl_certificate_key \\([^;]*\\);.*/\\1/p" "$conf")',
        `! openssl pkey -in "$key" -noout -text 2>/dev/null | grep -q '${refuse}'`,
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    return inPath(`${dir}/bin`);
  };

  it("leaves the door as it was when nginx loads no new certificate (nginx -t)", () => {
    const { dir, run } = place();
    run("10.20.30.10");
    const door = readFileSync(`${dir}/etc/lab-ca/door.crt`, "utf8");
    // An nginx that takes no key at all: the new address' certificate isn't put in place, and nothing breaks.
    const r = run("10.20.30.12", fakeNginx(dir, "."));
    expect(r.stdout, r.stderr).toContain("rc 0");
    expect(r.stdout).toContain("!! nginx doesn't load the lab door's new certificate");
    expect(readFileSync(`${dir}/etc/lab-ca/door.crt`, "utf8")).toBe(door);
  }, 60_000);

  it.skipIf(!mlDsa)(
    "gives the door a P-256 key from the ML-DSA CA when nginx can't load ML-DSA, and tries again in a week",
    () => {
      const { dir, run, doorFrom, alg } = place();
      const old = fakeNginx(dir, "ML-DSA");
      let r = run("10.20.30.10", old);
      expect(r.stdout, r.stderr).toContain("rc 0");
      expect(r.stdout).toContain("!! nginx can't load an ml-dsa-65 key");
      expect(alg(`${dir}/etc/lab-ca/ca.crt`)).toBe("ML-DSA-65");
      expect(alg(`${dir}/etc/lab-ca/door.crt`)).toBe("id-ecPublicKey");
      expect(doorFrom("ca")).toBe(true);
      // Kept, not made anew every day.
      expect(run("10.20.30.10", old).stdout).toBe("rc 0\n");
      // A week later (or at once without the mark) with an nginx that takes ML-DSA: the door turns ML-DSA.
      rmSync(`${dir}/etc/lab-ca/door.fallback`);
      r = run("10.20.30.10");
      expect(r.stdout, r.stderr).toContain("lab door: certificate for 10.20.30.10");
      expect(alg(`${dir}/etc/lab-ca/door.crt`)).toBe("ML-DSA-65");
    },
    60_000,
  );

  it("refuses an address that isn't one", () => {
    const { run } = place();
    expect(run("'10.0.0.1;rm'").stdout).toContain("!! usage");
  });
});

describe("the post-quantum guards of the lab door (ADR 0624)", () => {
  // The ML-DSA cases above skip where openssl has no ML-DSA (a workstation, GitHub's Ubuntu 24.04). The CI runs this
  // file once more in a container with OpenSSL 3.5 and TEST_NEEDS_MLDSA: there they must run, never skip.
  it.skipIf(!process.env.TEST_NEEDS_MLDSA)(
    "runs the ML-DSA cases in the CI's container: its openssl has ML-DSA-65 (3.5 or newer)",
    () => {
      expect(openssl && mlDsa, sh("openssl version").stdout).toBe(true);
    },
  );

  const ca = readFileSync(join(root, "deploy/lab-ca.sh"), "utf8");
  it("makes the lab CA and the door ML-DSA-65 where openssl can, else P-256, and keys only in new_key_args", () => {
    expect(ca).toContain("if mldsa_here; then KEY_ALG=ml-dsa-65; else KEY_ALG=ec-p256; fi");
    // AlmaLinux, Rocky and RHEL 9 have OpenSSL 3.5, but a crypto policy without ML-DSA: P-256 there.
    const dir = mkdtempSync(join(tmpdir(), "policy-")).replace(/\\/g, "/");
    const allowed = (line: string) => {
      writeFileSync(`${dir}/policy`, line);
      const fn = /^mldsa_here\(\) \{[\s\S]*?^\}/m.exec(ca)?.[0] ?? "";
      return sh(`openssl() { :; }\n${fn}\nACADEMY_CRYPTO_POLICY="${dir}/policy" mldsa_here`).status === 0;
    };
    expect(allowed("SignatureAlgorithms = ECDSA+SHA256:ed25519\n")).toBe(false);
    expect(allowed("SignatureAlgorithms = mldsa65:ECDSA+SHA256\n")).toBe(true);
    expect(allowed("")).toBe(true);
    const outside = ca.replace(/\nnew_key_args\(\) \{[\s\S]*?\n\}\n/, "\n");
    expect(outside).not.toMatch(/-newkey (ec|rsa)|ec_paramgen_curve|ecparam|genrsa|-algorithm (EC|RSA)/i);
    expect(outside).toContain('openssl req -new "${args[@]}"');
  });

  it("has no other script of the lab door make an EC or RSA key, or allow TLS 1.2", () => {
    const lab = readFileSync(join(root, "deploy/update/preview-lab.sh"), "utf8");
    expect(lab).not.toMatch(/-newkey (ec|rsa)|ec_paramgen_curve|ecparam|genrsa/i);
    const door = readFileSync(join(root, "deploy/nginx-lab-door.conf"), "utf8");
    expect(door).toMatch(/^\s*ssl_protocols TLSv1\.3;$/m);
    expect(door).not.toMatch(/TLSv1(\.[012])?\b(?!\.3)/);
  });
});
