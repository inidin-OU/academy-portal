import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { shellText, uiSource } from "./shell-text.js";

/**
 * PREVIEW_CERTIFICATES=wildcard-auto (ADR 0186 addendum): the deploy's own function, run in bash
 * against a stand-in certbot. It asks certbot for the wildcard through the DNS plugin named in the
 * settings, with the credentials file the admin put on the server, so certbot's timer can renew it.
 */

const update = shellText(new URL("../../../", import.meta.url), "deploy/update.sh");
const fn = (name: string) => {
  const m = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, "m").exec(update);
  if (!m) throw new Error(`${name} not in update.sh`);
  return m[0];
};
const settingLine = /^setting\(\) \{.*\}$/m.exec(update)![0];
// Git's bash on Windows (System32's bash is WSL's); elsewhere the one in PATH.
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const posix = (p: string) => p.replace(/\\/g, "/");
/** For PATH, whose ":" would split "C:/…": Git's bash takes /c/…. */
const pathEntry = (p: string) => p.replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);

function setUp() {
  const dir = posix(mkdtempSync(join(tmpdir(), "preview-wildcard-")));
  mkdirSync(`${dir}/bin`);
  mkdirSync(`${dir}/le/renewal`, { recursive: true });
  writeFileSync(`${dir}/certbot-mode`, "ok");
  writeFileSync(
    `${dir}/bin/certbot`,
    `#!/usr/bin/env bash
if [ "$1" = plugins ]; then printf '* dns-cloudflare\\nDescription: Obtain certificates using a DNS TXT record (if you are using Cloudflare for DNS).\\n* webroot\\n'; exit 0; fi
printf '%s\\n' "$@" > "${dir}/certbot-args"
[ "$(cat "${dir}/certbot-mode")" = ok ]
`,
  );
  chmodSync(`${dir}/bin/certbot`, 0o755);
  const creds = `${dir}/cloudflare.ini`;
  writeFileSync(creds, "dns_cloudflare_api_token = test\n");
  chmodSync(creds, 0o600);
  const run = (settings: Record<string, string>) => {
    writeFileSync(
      `${dir}/api.env`,
      Object.entries(settings)
        .map(([k, v]) => `${k}=${v}\n`)
        .join(""),
    );
    rmSync(`${dir}/certbot-args`, { force: true });
    const script = `${uiSource(new URL("../../../", import.meta.url))}\n${settingLine}\n${fn("preview_wildcard_auto")}\nenv_file=${dir}/api.env\nLETSENCRYPT_DIR=${dir}/le\nPATH=${pathEntry(dir)}/bin:$PATH\npreview_wildcard_auto preview.example.test\necho "rc=$?"\n`;
    const r = spawnSync(bash, ["-c", script], { encoding: "utf8" });
    const args = existsSync(`${dir}/certbot-args`)
      ? readFileSync(`${dir}/certbot-args`, "utf8").trim().split("\n")
      : null;
    return { out: `${r.stdout}${r.stderr}`, rc: /rc=(\d+)/.exec(r.stdout)?.[1], args };
  };
  return { dir, creds, run, mode: (m: string) => writeFileSync(`${dir}/certbot-mode`, m) };
}

describe("the preview's wildcard through a certbot DNS plugin (deploy/update.sh)", () => {
  it("asks certbot for *.<preview domain> with the plugin and its credentials, so its timer renews it", () => {
    const { creds, run } = setUp();
    const r = run({
      PREVIEW_CERTIFICATES: "wildcard-auto",
      PREVIEW_DNS_AUTHENTICATOR: "dns-cloudflare",
      PREVIEW_DNS_CREDENTIALS: creds,
      PREVIEW_DNS_PROPAGATION_SECONDS: "30",
    });
    expect(r.rc, r.out).toBe("0");
    expect(r.args).toEqual([
      "certonly",
      "--authenticator",
      "dns-cloudflare",
      "--dns-cloudflare-credentials",
      creds,
      "--dns-cloudflare-propagation-seconds",
      "30",
      "--cert-name",
      "preview.example.test",
      "-d",
      "*.preview.example.test",
      "--non-interactive",
      "--agree-tos",
      "--keep-until-expiring",
      "--deploy-hook",
      "systemctl reload nginx",
    ]);
    expect(r.out).toContain(
      "preview: certificate for *.preview.example.test through dns-cloudflare; certbot's timer renews it",
    );
  }, 30_000);

  it("makes a certificate got by hand once more with the plugin, so the timer can renew it", () => {
    const { dir, creds, run } = setUp();
    writeFileSync(`${dir}/le/renewal/preview.example.test.conf`, "[renewalparams]\nauthenticator = manual\n");
    const r = run({ PREVIEW_DNS_AUTHENTICATOR: "dns-cloudflare", PREVIEW_DNS_CREDENTIALS: creds });
    expect(r.rc, r.out).toBe("0");
    expect(r.args).toContain("--force-renewal");
    expect(r.args).not.toContain("--dns-cloudflare-propagation-seconds");
    writeFileSync(`${dir}/le/renewal/preview.example.test.conf`, "[renewalparams]\nauthenticator = dns-cloudflare\n");
    expect(run({ PREVIEW_DNS_AUTHENTICATOR: "dns-cloudflare", PREVIEW_DNS_CREDENTIALS: creds }).args).not.toContain(
      "--force-renewal",
    );
  }, 30_000);

  it("says what is missing and asks certbot nothing: the plugin's name, its credentials file, the plugin itself", () => {
    const { dir, creds, run } = setUp();
    let r = run({});
    expect(r).toMatchObject({ rc: "1", args: null });
    expect(r.out).toContain("needs PREVIEW_DNS_AUTHENTICATOR");
    r = run({ PREVIEW_DNS_AUTHENTICATOR: "dns-cloudflare; rm -rf x" });
    expect(r).toMatchObject({ rc: "1", args: null });
    r = run({ PREVIEW_DNS_AUTHENTICATOR: "dns-cloudflare", PREVIEW_DNS_CREDENTIALS: `${dir}/missing.ini` });
    expect(r).toMatchObject({ rc: "1", args: null });
    expect(r.out).toContain("is not on this server: the admin puts it there");
    r = run({ PREVIEW_DNS_AUTHENTICATOR: "dns-ovh", PREVIEW_DNS_CREDENTIALS: creds });
    expect(r).toMatchObject({ rc: "1", args: null });
    expect(r.out).toContain("certbot has no plugin dns-ovh");
  }, 30_000);

  it("tells when certbot couldn't get it, and the deploy goes on", () => {
    const { creds, run, mode } = setUp();
    mode("fail");
    const r = run({ PREVIEW_DNS_AUTHENTICATOR: "dns-cloudflare", PREVIEW_DNS_CREDENTIALS: creds });
    expect(r.rc).toBe("1");
    expect(r.out).toContain("!! certbot could not get *.preview.example.test through dns-cloudflare");
  }, 30_000);

  it.skipIf(process.platform === "win32")(
    "keeps the credentials file readable by its owner only",
    () => {
      const { creds, run } = setUp();
      chmodSync(creds, 0o644);
      const r = run({ PREVIEW_DNS_AUTHENTICATOR: "dns-cloudflare", PREVIEW_DNS_CREDENTIALS: creds });
      expect(r.out).toContain("made readable by root only");
      expect(spawnSync("stat", ["-c", "%a", creds], { encoding: "utf8" }).stdout.trim()).toBe("600");
    },
    30_000,
  );
});
