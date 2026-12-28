/**
 * The log shipper beside the host probe (ADR 0670): deploy/host-probe/log-ship.sh run in bash with stand-ins for
 * journalctl and curl. It turns journal entries and log lines into lines of the common format (ADR 0667), keeps the
 * warnings and errors of our services, the database, the web server, LiveKit and the kernel's out-of-memory kills,
 * leaves out the APIs' own error lines, redacts before anything leaves the server, sends in batches within the
 * console's limits, waits longer after each failure and drops the oldest past its queue's limit, counted. On demand
 * it reads a window's lines (all levels) for the update helper's order "logs" (host-update.sh), which the helper
 * checks like every other order.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { shellText } from "./shell-text.js";

const root = resolve(import.meta.dirname, "../../..");
const ship = posix(join(root, "deploy/host-probe/log-ship.sh"));
const helper = posix(join(root, "deploy/host-probe/host-update.sh"));
// Git's bash on Windows (System32's bash is WSL's); elsewhere the one in PATH.
const bash =
  process.platform === "win32" && existsSync("C:/Program Files/Git/bin/bash.exe")
    ? "C:/Program Files/Git/bin/bash.exe"
    : "bash";

/** A path with forward slashes, as bash on Windows takes it. */
function posix(p: string): string {
  return p.replace(/\\/g, "/");
}

/** One journal entry as `journalctl -o json` writes it; MESSAGE a text or, for a pino line, its JSON. */
function entry(n: number, fields: Record<string, unknown>): string {
  const message =
    typeof fields.MESSAGE === "object" && !Array.isArray(fields.MESSAGE)
      ? JSON.stringify(fields.MESSAGE)
      : fields.MESSAGE;
  return JSON.stringify({
    __CURSOR: `s=abc;i=${n}`,
    __REALTIME_TIMESTAMP: String(1765880000000000 + n * 1000),
    ...fields,
    MESSAGE: message,
  });
}

const JOURNAL = [
  entry(1, {
    _SYSTEMD_UNIT: "academy-portal-api.service",
    PRIORITY: "6",
    MESSAGE: { level: 50, component: "portal-api", msg: "recorded in-process" },
  }),
  entry(2, {
    _SYSTEMD_UNIT: "academy-portal-api.service",
    PRIORITY: "6",
    MESSAGE: {
      level: 40,
      time: "2026-12-16T10:00:00.000Z",
      component: "portal-api",
      requestId: "0123456789abcdef",
      msg: "slow for ann@example.org at /x?token=abc&y=1",
      password: "hunter2",
    },
  }),
  entry(3, { _SYSTEMD_UNIT: "academy-portal-api.service", PRIORITY: "6", MESSAGE: { level: 30, msg: "an info line" } }),
  entry(4, {
    _SYSTEMD_UNIT: "livekit.service",
    PRIORITY: "6",
    MESSAGE: "2026-12-16T10:00:00Z\tWARN\tlivekit\tclosed, Bearer abcdefghijkl",
  }),
  entry(5, { _TRANSPORT: "kernel", PRIORITY: "3", MESSAGE: "Out of memory: Killed process 123 (node)" }),
  entry(6, { _TRANSPORT: "kernel", PRIORITY: "4", MESSAGE: "TCP: noise" }),
  entry(7, {
    _SYSTEMD_UNIT: "init.scope",
    UNIT: "academy-portal-worker.service",
    PRIORITY: "4",
    MESSAGE: "academy-portal-worker.service: Failed with result 'exit-code'.",
  }),
  entry(8, { _SYSTEMD_UNIT: "cron.service", PRIORITY: "3", MESSAGE: "error: not one of ours" }),
  entry(9, {
    _SYSTEMD_UNIT: "academy-admin-api.service",
    PRIORITY: "6",
    MESSAGE: { level: 60, component: "console-api", msg: "dead", stack: "Error: dead\n    at x (/opt/src/a.ts:1:2)" },
  }),
  entry(10, { _SYSTEMD_UNIT: "postgresql@17-main.service", PRIORITY: "6", MESSAGE: [1, 2, 3] }),
  entry(11, {
    _SYSTEMD_UNIT: "academy-lab-agent.service",
    PRIORITY: "6",
    MESSAGE: { level: "error", msg: "lab failed", job: { kind: "lab", id: "j1" } },
  }),
  entry(12, { _SYSTEMD_UNIT: "academy-log-ship.service", PRIORITY: "3", MESSAGE: "its own error" }),
  // The website records these itself (site-server); systemd's line about its unit still goes.
  entry(13, { _SYSTEMD_UNIT: "academy.service", PRIORITY: "6", MESSAGE: " ⨯ Error: a page failed" }),
  entry(14, {
    _SYSTEMD_UNIT: "init.scope",
    UNIT: "academy.service",
    PRIORITY: "3",
    MESSAGE: "academy.service: Failed with result 'exit-code'.",
  }),
];

/** A folder with the shipper's state, a stand-in journal and a stand-in curl that answers with the status in `status`. */
function setUp(journal: string[] = JOURNAL) {
  const dir = posix(mkdtempSync(join(tmpdir(), "log-ship-")));
  mkdirSync(`${dir}/state`);
  mkdirSync(`${dir}/logs`);
  writeFileSync(`${dir}/journal.json`, journal.join("\n") + "\n");
  writeFileSync(`${dir}/status`, "200");
  const run = (body: string) => {
    const lines = [
      `. '${ship}'`,
      `STATE='${dir}/state' JOURNALCTL='${dir}/journalctl' FILES='nginx:${dir}/logs/*error*.log postgresql:${dir}/logs/postgresql-*.log'`,
      // What ship() reads from the helper's settings: the console's pin and address.
      `PIN=test BASE=https://10.0.0.1:9101/host-update`,
      // curl: records each batch's size and answers with the status the test set.
      `curl() { local a; while [ $# -gt 0 ]; do case $1 in --data-binary) a=\${2#@}; wc -l < "$a" | tr -d ' ' >> '${dir}/posted'; shift 2 ;; *) shift ;; esac; done; cat '${dir}/status'; }`,
      body,
    ];
    const r = spawnSync(bash, ["-c", lines.join("\n")], { encoding: "utf8" });
    return { out: r.stdout, err: r.stderr, status: r.status };
  };
  writeFileSync(
    `${dir}/journalctl`,
    `#!/usr/bin/env bash\necho "$*" >> '${dir}/journal-args'\ncat '${dir}/journal.json'\n`,
    { mode: 0o755 },
  );
  const read = (f: string) => (existsSync(`${dir}/${f}`) ? readFileSync(`${dir}/${f}`, "utf8") : null);
  const parsed = (text: string) =>
    text
      .split("\n")
      .filter((l) => l.startsWith("{"))
      .map((l) => JSON.parse(l) as Record<string, unknown>);
  return { dir, run, read, parsed };
}

describe("the log shipper reads (deploy/host-probe/log-ship.sh, ADR 0670)", { timeout: 120_000 }, () => {
  it("starts at the journal's end on its first run, then sends what came since", () => {
    const s = setUp();
    expect(s.run("journal_new").out).toBe("");
    // The stand-in ignores -n 1: the last entry it prints is the journal's end.
    expect(s.read("state/cursor")).toBe("s=abc;i=14\n");
    expect(s.read("journal-args")).toContain("-n 1 -o json");
  });

  it("keeps warnings and errors of our services in the common format and leaves out the APIs' own error lines", () => {
    const s = setUp();
    writeFileSync(`${s.dir}/state/cursor`, "s=abc;i=0");
    const lines = s.parsed(s.run("journal_new | redact").out);
    expect(s.read("journal-args")).toContain("--after-cursor s=abc;i=0");
    expect(s.read("state/cursor")).toBe("s=abc;i=14\n");
    // The API's error is recorded in-process; its info line stays on the server; noise, others' and its own go.
    expect(lines.map((l) => [l.component, l.level])).toEqual([
      ["portal-api", 40],
      ["livekit", "warn"],
      ["kernel", "error"],
      ["academy-portal-worker", "warn"],
      ["console-api", 60],
      ["academy-lab-agent", "error"],
      ["academy", "error"],
    ]);
    // A line's own fields stay; its time too, else the journal's in milliseconds.
    expect(lines[0]).toMatchObject({ requestId: "0123456789abcdef", time: "2026-12-16T10:00:00.000Z" });
    expect(lines[2]?.time).toBe(1765880000005);
    expect(lines[4]?.stack).toBe("Error: dead\n    at x (/opt/src/a.ts:1:2)");
    expect(lines[5]?.job).toEqual({ kind: "lab", id: "j1" });
  });

  it("redacts before anything leaves the server: secrets, query strings, email addresses, credentials", () => {
    const s = setUp();
    writeFileSync(`${s.dir}/state/cursor`, "s=abc;i=0");
    const out = s.run("journal_new | redact").out;
    for (const secret of ["hunter2", "ann@example.org", "token=abc", "abcdefghijkl"]) expect(out).not.toContain(secret);
    const lines = s.parsed(out);
    expect(lines[0]?.msg).toBe("slow for [email] at /x?[query]");
    expect(lines[0]?.password).toBe("[redacted]");
    expect(lines[1]?.msg).toContain("Bearer [redacted]");
    const more = s.run(
      `printf '%s\\n' '{"msg":"key api_key=sk-12345678 and eyJhbGciOi.eyJzdWIiOiJ4In0.c2lnbmF0dXJl","token":"t1","content":"a \\"quoted\\" text"}' | redact`,
    ).out;
    expect(JSON.parse(more)).toEqual({
      msg: "key api_key=[redacted] and [token]",
      token: "[redacted]",
      content: "[redacted]",
    });
  });

  it("reads the log files from where it stopped: whole lines only, a new file from its start, a first one from its end", () => {
    const s = setUp();
    writeFileSync(`${s.dir}/logs/error.log`, "2026/12/16 10:00:00 [error] 1#1: old\n");
    expect(s.run("files_new").out).toBe("");
    appendFileSync(
      `${s.dir}/logs/error.log`,
      "2026/12/16 10:00:01 [notice] 1#1: start\n2026/12/16 10:00:02 [warn] 1#1: half",
    );
    writeFileSync(`${s.dir}/logs/postgresql-17-main.log`, "x\n");
    expect(s.run("files_new").out).toBe("");
    appendFileSync(`${s.dir}/logs/error.log`, " a line\n");
    appendFileSync(
      `${s.dir}/logs/postgresql-17-main.log`,
      "2026-12-16 10:00:00 UTC [12] app@academy ERROR:  duplicate key\n2026-12-16 10:00:00 UTC [12] app@academy DETAIL:  Key (email)=(x@y.org)\n",
    );
    expect(s.parsed(s.run("files_new | redact").out)).toEqual([
      { level: "warn", component: "nginx", msg: "2026/12/16 10:00:02 [warn] 1#1: half a line" },
      {
        level: "error",
        component: "postgresql",
        msg: "2026-12-16 10:00:00 UTC [12] app@academy ERROR:  duplicate key",
      },
    ]);
    // Rotated: a new file under the same name is read from its start.
    writeFileSync(`${s.dir}/logs/error.log.new`, "2026/12/16 11:00:00 [crit] 1#1: new file\n");
    s.run(`mv -f '${s.dir}/logs/error.log.new' '${s.dir}/logs/error.log'`);
    expect(s.parsed(s.run("files_new").out).map((l) => l.msg)).toEqual(["2026/12/16 11:00:00 [crit] 1#1: new file"]);
  });
});

describe("the log shipper sends", { timeout: 120_000 }, () => {
  /** n queued lines of the common format. */
  const queue = (n: number) =>
    Array.from({ length: n }, (_, i) => JSON.stringify({ level: "warn", component: "nginx", msg: `line ${i}` })).join(
      "\n",
    ) + "\n";

  it("sends in batches of at most 400 lines and takes off what the console took", () => {
    const s = setUp();
    writeFileSync(`${s.dir}/state/queue`, queue(900));
    s.run("send_all");
    expect(s.read("posted")).toBe("400\n400\n100\n");
    expect(s.read("state/queue")).toBe("");
    expect(s.read("state/shipped")).toMatch(/^\d{10}\n$/);
  });

  it("waits longer after each failure and keeps the queue; sends again once the wait is over", () => {
    const s = setUp();
    writeFileSync(`${s.dir}/state/queue`, queue(10));
    writeFileSync(`${s.dir}/status`, "000");
    s.run("send_all");
    expect(s.read("state/queue")?.split("\n").length).toBe(11);
    const [until, delay] = (s.read("state/backoff") ?? "").trim().split(" ").map(Number);
    expect(delay).toBe(20);
    expect(until).toBeGreaterThan(Date.now() / 1000);
    // Within the wait nothing is tried.
    s.run("send_all");
    expect(s.read("posted")).toBe("10\n");
    s.run("backoff_set");
    expect(s.read("state/backoff")?.trim().split(" ")[1]).toBe("40");
    writeFileSync(`${s.dir}/state/backoff`, "1000000000 600\n");
    writeFileSync(`${s.dir}/status`, "200");
    s.run("send_all");
    expect(s.read("state/queue")).toBe("");
    expect(s.read("state/backoff")).toBeNull();
  });

  it("says it is alive every five minutes when there is nothing to send", () => {
    const s = setUp();
    writeFileSync(`${s.dir}/state/shipped`, `${Math.floor(Date.now() / 1000) - 10}\n`);
    s.run("send_all");
    expect(s.read("posted")).toBeNull();
    writeFileSync(`${s.dir}/state/shipped`, `${Math.floor(Date.now() / 1000) - 400}\n`);
    s.run("send_all");
    expect(s.read("posted")).toBe("0\n");
  });

  it("never fills the disk: past the queue's limit the oldest lines go, counted, and the count goes along", () => {
    const s = setUp();
    writeFileSync(`${s.dir}/state/queue`, queue(1000));
    writeFileSync(`${s.dir}/state/dropped`, "5\n");
    s.run("QUEUE_LINES=400; queue_cap");
    const left = (s.read("state/queue") ?? "").trim().split("\n");
    expect(left).toHaveLength(300);
    expect(JSON.parse(left[0] ?? "{}").msg).toBe("line 700");
    expect(s.read("state/dropped")).toBe("705\n");
    // A batch the console refuses as too large is dropped and counted too, never sent again.
    writeFileSync(`${s.dir}/status`, "413");
    s.run("send_all");
    expect(s.read("state/queue")).toBe("");
    expect(s.read("state/dropped")).toBe("1005\n");
  });

  it("is renewed with each portal deploy and installed by the host probe's install.sh, after the update helper", () => {
    const update = shellText(root, "deploy/update.sh");
    expect(update).toMatch(/ {2}log_retention \|\| warn[^\n]*\n {2}log_shipper\n/);
    expect(update).toContain('bash "$ship" --install');
    const probe = readFileSync(join(root, "deploy/host-probe/install.sh"), "utf8");
    expect(probe.indexOf('bash "$here/log-ship.sh" --install')).toBeGreaterThan(
      probe.indexOf('bash "$here/host-update.sh" --install'),
    );
    const unit = readFileSync(join(root, "deploy/host-probe/log-ship.sh"), "utf8");
    expect(unit).toContain("SupplementaryGroups=systemd-journal adm");
    expect(unit).toContain("ReadWritePaths=$STATE");
  });
});

describe("info lines on demand (the update helper's order logs)", { timeout: 120_000 }, () => {
  it("reads a window's lines of every level, or only those of one request, the newest within 45 KB", () => {
    const s = setUp();
    const all = s.run("lines --from 1765880000 --to 1765890000").out.split("\n");
    expect(all[0]).toBe("# 11 lines, the newest 11 shown");
    expect(s.read("journal-args")).toContain("--since @1765880000 --until @1765890000");
    expect(all.join("\n")).toContain("an info line");
    expect(all.join("\n")).not.toContain("hunter2");
    const one = s.run("lines --from 1765880000 --to 1765890000 --request 0123456789abcdef").out.split("\n");
    expect(one[0]).toBe("# 1 lines, the newest 1 shown");
    expect(JSON.parse(one[1] ?? "{}").requestId).toBe("0123456789abcdef");
    s.run("lines --from 1765880000 --to 1765890000 --unit nginx.service");
    expect(s.read("journal-args")).toContain("-u nginx.service");
    for (const bad of [
      "--from 1 --to 2",
      "--from 1765890000 --to 1765880000",
      "--from 1765880000 --to 1765890000 --unit sshd.socket",
      "--from 1765880000 --to 1765890000 --request 'a b'",
    ])
      expect(s.run(`lines ${bad}`).status, bad).not.toBe(0);
    const big = setUp(
      Array.from({ length: 400 }, (_, i) =>
        entry(i, { _SYSTEMD_UNIT: "nginx.service", PRIORITY: "6", MESSAGE: `line ${i} ${"word ".repeat(40)}` }),
      ),
    );
    const cut = big.run("lines --from 1765880000 --to 1765890000").out;
    expect(cut.length).toBeLessThan(46_000);
    expect(cut.split("\n")[0]).toMatch(/^# 400 lines, the newest \d+ shown$/);
    expect(cut).toContain("line 399 ");
  });

  it("is an order the helper checks: a window of at most 31 days, our units only, a well-formed request id", () => {
    const parse = (lines: string[]) => {
      const dir = posix(mkdtempSync(join(tmpdir(), "host-update-")));
      writeFileSync(
        `${dir}/order`,
        ["academy-host-update 1", "id 0f8c1d2e-3a4b-4c5d-8e6f-001122334455", "expires 1999999999", ...lines].join(
          "\n",
        ) + "\n",
      );
      const r = spawnSync(
        bash,
        ["-c", `. '${helper}'\nparse '${dir}/order' && echo "ok $ACTION $FROM $TO $REQUEST \${UNITS[*]}"`],
        { encoding: "utf8" },
      );
      return r.stdout.trim();
    };
    expect(parse(["action logs", "from 1765880000", "to 1765890000", "unit nginx.service"])).toBe(
      "ok logs 1765880000 1765890000  nginx.service",
    );
    expect(parse(["action logs", "from 1765880000", "to 1765890000", "request 0123456789abcdef"])).toBe(
      "ok logs 1765880000 1765890000 0123456789abcdef",
    );
    const refused = [
      ["action logs", "from 1765880000"],
      ["action logs", "from 1765890000", "to 1765880000"],
      ["action logs", "from 1765880000", "to 1769880000"],
      ["action logs", "from 1765880000", "to 1765890000", "request a;b"],
      ["action logs", "from 1765880000", "to 1765890000", "unit cron.service"],
      ["action logs", "from 1765880000", "to 1765890000", "pkg openssl=3.5.4-1"],
      ["action reboot", "from 1765880000", "to 1765890000"],
    ];
    for (const r of refused) expect(parse(r), r.join(" | ")).toBe("");
  });

  it("is answered by the shipper beside the helper, refused where there is none", () => {
    const dir = posix(mkdtempSync(join(tmpdir(), "host-update-")));
    const script = [
      `. '${helper}'`,
      // Sourced, the helper's set -e would end the script at the refusal.
      `set +e`,
      `LIB='${dir}' FROM=1765880000 TO=1765890000 REQUEST="" UNITS=(nginx.service) STATUS=done REASON="" OUTPUT=""`,
      `logs; echo "rc=$? reason=$REASON"`,
      `printf '#!/usr/bin/env bash\\necho "$*" > ${dir}/args\\nprintf "# 2 lines, the newest 2 shown\\\\n{}\\\\n{}\\\\n"\\n' > '${dir}/log-ship'; chmod +x '${dir}/log-ship'`,
      `logs; echo "rc=$? reason=$REASON"`,
    ].join("\n");
    const out = spawnSync(bash, ["-c", script], { encoding: "utf8" }).stdout;
    expect(out).toContain("rc=1 reason=no log shipper here");
    expect(out).toContain("rc=0 reason=2 lines, the newest 2 shown");
    expect(readFileSync(`${dir}/args`, "utf8").trim()).toBe(
      "lines --from 1765880000 --to 1765890000 --unit nginx.service",
    );
  });
});
