import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { shellText } from "./shell-text.js";

/**
 * The site templates in deploy/ (nginx, LiveKit, Caddy) and the patterns the deploy and the media
 * server's installer replace their placeholder host with: every template names only
 * *.academy.example.com, and a rendered file is the template with exactly that host replaced, so a
 * server gets the same file for its own host whatever the placeholder is.
 */

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, root)), "utf8").replace(/\r\n/g, "\n");
const update = shellText(root, "deploy/update.sh");
const rtcNode = read("deploy/install-rtc-node.sh");
// Git's bash on Windows (System32's bash is WSL's); elsewhere the one in PATH.
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";
const host = "learn.example.test";

/** Every template with the sed pattern that replaces its placeholder, as the scripts pass them. */
function pairs() {
  const found: { template: string; pattern: string; from: string }[] = [];
  for (const m of update.matchAll(/template=(nginx-[a-z-]+\.conf) placeholder='([^']+)'/g))
    found.push({ template: m[1]!, pattern: m[2]!, from: "web_sites" });
  for (const m of update.matchAll(/"\$dir\/deploy\/(nginx-[a-z-]+\.conf)" '([^']+)'/g))
    found.push({ template: m[1]!, pattern: m[2]!, from: "nginx_site" });
  const fallback = /template=\$\{3:-\$1\/deploy\/(nginx-[a-z-]+\.conf)\} placeholder=\$\{4:-([^}]+)\}/.exec(update)!;
  found.push({ template: fallback[1]!, pattern: fallback[2]!, from: "nginx_site's default" });
  const livekit = /-e "s\|([^|]+)\|\$domain\|g" "\$dir\/deploy\/livekit\.yaml"/.exec(update)!;
  found.push({ template: "livekit.yaml", pattern: livekit[1]!, from: "setup_media_server" });
  for (const m of rtcNode.matchAll(/s[|/](rtc[^|/]+)[|/]\$RTC_HOST[|/]g" "\$here\/([a-z.-]+)"/g))
    found.push({ template: m[2]!, pattern: m[1]!, from: "install-rtc-node.sh" });
  return found;
}

const sed = (script: string, file: string) => {
  const r = spawnSync(bash, ["-c", `sed "${script}" "$1"`, "sed", file], { encoding: "utf8" });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.replace(/\r\n/g, "\n");
};

describe("the site templates in deploy/ and their placeholders", () => {
  const all = pairs();

  it("finds every template the deploy and the media server's installer fill in", () => {
    expect(new Set(all.map((p) => p.template))).toEqual(
      new Set([
        "nginx-portal.conf",
        "nginx-api.conf",
        "nginx-relay.conf",
        "nginx-content.conf",
        "nginx-docs.conf",
        "nginx-git.conf",
        "nginx-rtc.conf",
        "livekit.yaml",
      ]),
    );
  });

  it("replaces a placeholder host of academy.example.com, and only that host", () => {
    for (const { template, pattern, from } of all) {
      const literal = pattern.replace(/\\\./g, ".");
      expect(literal, `${template} (${from})`).toMatch(/^[a-z]+\.academy\.example\.com$/);
      const source = read(`deploy/${template}`);
      expect(source, template).toContain(literal);
      const rendered = sed(`s/${pattern}/${host}/g`, fileURLToPath(new URL(`deploy/${template}`, root)));
      expect(rendered, `${template} (${from})`).toBe(source.split(literal).join(host));
      expect(rendered, template).not.toMatch(/academy\.example\.com/);
      for (const name of rendered.matchAll(/server_name ([^;]+);/g)) expect(name[1], template).toBe(host);
    }
  });

  it("renders the preview's sites with the domain as it is and, in single's map, as a regular expression", () => {
    const fn = /^preview_site\(\) \{\n[\s\S]*?\n\}\n/m.exec(update)![0];
    // The function goes to bash as a file: Windows' command line would eat its backslashes.
    const dir = mkdtempSync(join(tmpdir(), "site-templates-"));
    const script = join(dir, "preview.sh");
    writeFileSync(script, `${fn}\npreview_site "$1" "$2"\n`);
    for (const template of ["nginx-preview.conf", "nginx-preview-single.conf"]) {
      const file = fileURLToPath(new URL(`deploy/${template}`, root));
      const r = spawnSync(bash, [script, file, `preview.${host}`], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const source = read(`deploy/${template}`);
      const expected = source
        .split("preview\\.academy\\.example\\.com")
        .join(`preview\\.${host.replace(/\./g, "\\.")}`)
        .split("preview.academy.example.com")
        .join(`preview.${host}`);
      expect(r.stdout.replace(/\r\n/g, "\n"), template).toBe(expected);
      expect(r.stdout, template).not.toMatch(/academy\\?\.example/);
    }
  });

  it("takes the media server's block from the Caddyfile by its placeholder, with the server's name", () => {
    const fn = /^caddy_site\(\) \{\n[\s\S]*?\n\}\n/m.exec(update)![0];
    const line = fn.split("\n").find((l) => l.includes("deploy/Caddyfile"))!;
    const pipeline = /\{ printf '\\n'; (.+); \} >> "\$file"/.exec(line)![1]!;
    const caddyfile = fileURLToPath(new URL("deploy/Caddyfile", root)).replace(/\\/g, "/");
    const r = spawnSync(bash, ["-c", pipeline.replace(/"\$dir\/deploy\/Caddyfile"/, `"${caddyfile}"`)], {
      encoding: "utf8",
      env: { ...process.env, domain: `rtc.${host}` },
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.replace(/\r\n/g, "\n")).toMatch(
      new RegExp(`^rtc\\.${host.replace(/\./g, "\\.")} \\{\\n[\\s\\S]*\\n\\}\\n$`),
    );
    expect(r.stdout).toContain("reverse_proxy 127.0.0.1:7880");
  });

});
