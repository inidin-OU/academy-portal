import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { shellText, uiSource } from "./shell-text.js";

/**
 * No dump the deploy scripts take reaches the disk unsealed (post-quantum plan H3, ADR 0448): every pg_dump in
 * deploy/ is a place listed here with how it is sealed, and a new one fails until it is. The backup before a
 * migration of an installation that runs from its checkout (deploy/update/deploy.sh sealed_dump) pipes pg_dump into
 * dump-seal-cli.js; run here in bash with stand-ins for pg_dump and the CLI.
 */

const root = fileURLToPath(new URL("../../../", import.meta.url));
const posix = (p: string) => p.replace(/\\/g, "/");
const sh = (p: string) => posix(p).replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`);
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";

/** A line that runs pg_dump (by name, through a folder, or as $PG_DUMP), not one that only asks its version. */
const PG_DUMP_RUN = /(?:^|[\s'"/}])pg_dump"?\s+-(?!-version)|\$\{?PG_DUMP\}?\s+-/;

/** The shell scripts under deploy/: *.sh and the commands without an extension that start with a bash line. */
function deployScripts(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".sh") || (!name.includes(".") && /^#!.*bash/.test(readFileSync(path, "utf8")))) {
        out.push(posix(relative(root, path)));
      }
    }
  };
  walk(join(root, "deploy"));
  return out.sort();
}

/** Every place that runs pg_dump: "<file> <function>", one per line that does. */
function dumpPlaces(): string[] {
  const places: string[] = [];
  for (const file of deployScripts()) {
    let fn = "(top)";
    for (const line of readFileSync(join(root, file), "utf8").split(/\r?\n/)) {
      fn = /^([a-z_][a-z0-9_]*)\(\) \{/.exec(line)?.[1] ?? fn;
      if (!line.trimStart().startsWith("#") && PG_DUMP_RUN.test(line)) places.push(`${file} ${fn}`);
    }
  }
  return places;
}

/** A function of deploy/update.sh (its parts inlined) or another script, up to its own closing brace. */
const fn = (file: string, name: string) => {
  const m = new RegExp(`^${name}\\(\\) \\{.*\\n[\\s\\S]*?\\n\\}\\n`, "m").exec(shellText(root, file));
  if (!m) throw new Error(`${name} not in ${file}`);
  return m[0];
};

describe("every pg_dump of the deploy scripts is sealed", () => {
  it("knows each place that runs pg_dump, and how it is sealed", () => {
    // A new place fails here: seal it (a pipe into dump-seal-cli.js, or a file sealed right after), then add it.
    expect(dumpPlaces()).toEqual([
      "deploy/app-update.sh app_dump_schema",
      "deploy/update/deploy.sh db_dump",
      "deploy/update/deploy.sh db_dump",
    ]);
  });

  it("dumps to stdout only, into the sealer, and only where nothing is sealed (exit 3) as it is", () => {
    const dump = fn("deploy/update.sh", "db_dump");
    for (const line of dump.split("\n").filter((l) => PG_DUMP_RUN.test(l))) expect(line).not.toMatch(/ -f |> ?"/);
    const text = shellText(root, "deploy/update.sh");
    const calls = text.split("\n").filter((l) => /^\s*[^#\n]*\bdb_dump "/.test(l));
    const sealed = fn("deploy/update.sh", "sealed_dump");
    // Two calls, both in sealed_dump: the pipe into the CLI, and the unsealed one in the exit-3 branch only.
    expect(calls).toHaveLength(2);
    for (const call of calls) expect(sealed).toContain(call);
    expect(calls[0]).toMatch(
      /\| \(cd apps\/api && api_node dist\/storage\/dump-seal-cli\.js seal "\$\(dirname "\$out"\)" "\$\(basename "\$out"\)" - >\/dev\/null\)$/,
    );
    expect(sealed).toMatch(
      /if \[ "\$rc" = 3 \]; then\n[^\n]*\n[^\n]*db_dump [^\n]*> "\$out"[^\n]*\n[^\n]*unsealed_dump_notice "\$out"/,
    );
    expect(fn("deploy/update.sh", "backup_before_migrate")).toMatch(
      /if ! sealed_dump "\$container" "\$db" "\$url" "\$out" \$tables; then/,
    );
  });

  it("seals each dump of the release update right after it is taken (app-update.sh), and stops when it can't", () => {
    expect(fn("deploy/app-update.sh", "app_dump")).toMatch(
      /app_dump_schema [^\n]*\n(?:[^\n]*\n)*?\s*if ! app_seal_dump "\$file" [^\n]*; then\n(?:[^\n]*\n){2}\s*return 1/,
    );
    // Only exit 3 (no seal key yet) keeps a dump as it is, and with the loud notice (ADR 0623).
    const seal = fn("deploy/app-update.sh", "app_seal_dump");
    expect(seal).toMatch(/if \[ "\$rc" = 3 \]; then\n[^\n]*\n\s*unsealed_dump_notice "\$out" >&2\n\s*return 0/);
    expect(seal.match(/return 0/g)).toHaveLength(2);
    expect(seal).toMatch(/rm -f "\$out" "\$out\.plain"\n[^\n]*\n\s*return 1\n\}/);
  });
});

describe("the backup before a migration from a checkout (deploy/update/deploy.sh sealed_dump)", () => {
  const work = mkdtempSync(join(tmpdir(), "academy-sealed-dump-"));
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  /** sealed_dump in bash: pg_dump prints its tables and exits `dumpExit`; the CLI seals (ok), fails, or exits 3. */
  function run(name: string, mode: "ok" | "fail" | "three", dumpExit = 0) {
    const dir = join(work, name);
    const bin = join(dir, "bin");
    const cli = join(dir, "checkout/apps/api/dist/storage");
    mkdirSync(bin, { recursive: true });
    mkdirSync(cli, { recursive: true });
    mkdirSync(join(dir, "backups"));
    writeFileSync(join(bin, "pg_dump"), `#!/bin/sh\nprintf 'PGDMP %s' "$*"\nexit ${dumpExit}\n`, { mode: 0o755 });
    writeFileSync(
      join(cli, "dump-seal-cli.js"),
      `const fs = require("node:fs"); const [c, dir, name, file] = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(join(dir, "cli.log"))}, [c, file].join(" "));
if (${JSON.stringify(mode)} === "fail") process.exit(1);
if (${JSON.stringify(mode)} === "three") process.exit(3);
const parts = []; process.stdin.on("data", (d) => parts.push(d));
process.stdin.on("end", () => fs.writeFileSync(dir + "/" + name, Buffer.concat([Buffer.from("AEF1"), ...parts])));
`,
    );
    const out = `${sh(join(dir, "backups"))}/0600_x-20261210T000000Z.dump`;
    const script = `${uiSource(new URL("../../../", import.meta.url))}
${fn("deploy/update.sh", "sealed_dump")}${fn("deploy/update.sh", "db_dump")}${fn("deploy/dump-notice.sh", "unsealed_dump_notice")}
api_node() { node "$@"; }
cd ${sh(join(dir, "checkout"))}
sealed_dump "" academy "postgres://academy_portal:pw@db:5432/academy" ${out} kits kit_jobs; echo "rc=$?"`;
    const r = spawnSync(bash, ["-c", `PATH="${sh(bin)}:${sh(dirname(process.execPath))}:$PATH"; ${script}`], {
      encoding: "utf8",
    });
    const files = readdirSync(join(dir, "backups"));
    return {
      out: `${r.stdout}${r.stderr}`,
      rc: /rc=(\d+)/.exec(r.stdout)?.[1],
      files,
      body: files.length ? readFileSync(join(dir, "backups", files[0]!), "utf8") : "",
      cli: existsSync(join(dir, "cli.log")) ? readFileSync(join(dir, "cli.log"), "utf8") : "",
    };
  }

  it("pipes pg_dump's output into the CLI, which seals it into the backup folder", () => {
    const r = run("ok", "ok");
    expect(r.rc, r.out).toBe("0");
    expect(r.cli).toBe("seal -");
    expect(r.files).toEqual(["0600_x-20261210T000000Z.dump"]);
    expect(r.body).toBe(
      "AEF1PGDMP -Fc --strict-names -t public.kits -t public.kit_jobs postgres://academy_portal:pw@db:5432/academy",
    );
    expect(r.out).toContain("sealed (ADR 0448)");
  });

  it("leaves no file and fails when the seal fails", () => {
    const r = run("fail", "fail");
    expect(r.rc).toBe("1");
    expect(r.files).toEqual([]);
  });

  it("leaves no file and fails when pg_dump fails, even with the seal done", () => {
    const r = run("dump-fails", "ok", 1);
    expect(r.rc).toBe("1");
    expect(r.files).toEqual([]);
  });

  it("writes the dump as it is only where nothing is sealed (exit 3), and says so", () => {
    const r = run("three", "three");
    expect(r.rc, r.out).toBe("0");
    expect(r.out).toContain("!! UNSEALED BACKUP:");
    expect(r.out).toContain("What to do: set up the seal key");
    expect(r.body).toMatch(/^PGDMP /);
  });
});
