import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import type { Duplex } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CreateEnvironmentRequest,
  type EnvironmentView,
  type GitRepoView,
  type LabGitSync,
  type LabMilestoneCheck,
  type LabProject,
} from "@academy/contracts";
import { loadConfig } from "../src/config.js";
import { LabAgent } from "./lab-node/agent.js";
import { NodeClient, type Transport } from "./lab-node/client.js";
import { dispatchServer } from "./lab-node/dispatch.js";
import { createEnvironment, environmentView } from "../src/labs/environments/store.js";
import { registerNode } from "../src/labs/nodes.js";
import type { Sandbox, TerminalSession } from "../src/labs/sandbox.js";
import type { ExecResult, SessionHost, SessionSpec } from "../src/labs/session-host.js";
import { GIT_IN_SCRIPT } from "./lab-node/git-in.js";
import { NODE_PROTOCOL } from "../src/labs/node-protocol.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";

/** Git in lab sessions (ADR 0195): a clone with origin, pushes back through the platform's checks, milestone tags. */

const gitRoot = mkdtempSync(join(tmpdir(), "academy-lab-git-"));
const sessionsRoot = mkdtempSync(join(tmpdir(), "academy-lab-git-sessions-"));
// The session's shell: sh, also where Git for Windows brings it.
const SH =
  process.platform === "win32"
    ? (["C:/Program Files/Git/bin/sh.exe", "C:/Program Files/Git/usr/bin/sh.exe"].find((p) => existsSync(p)) ?? "sh")
    : "sh";
const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const posix = (p: string) => p.replace(/\\/g, "/");

let ctx: TestContext;
beforeAll(async () => {
  const config = loadConfig();
  ctx = await createTestApp(
    {
      labs: { ...config.labs, workers: 0 },
      git: { ...config.git, server: "local", root: gitRoot },
    },
    { nodes: true },
  );
}, 60_000);
afterAll(async () => {
  await ctx?.close();
  rmSync(gitRoot, { recursive: true, force: true });
  rmSync(sessionsRoot, { recursive: true, force: true });
});

/** A session as a folder with a real shell: /workspace is the folder, so the platform's Git script runs as in the container. */
class ShellHost implements SessionHost {
  dirs = new Map<string, string>();
  dir = (id: string) => this.dirs.get(id)!;
  async start(spec: SessionSpec) {
    const dir = join(sessionsRoot, spec.id);
    mkdirSync(join(dir, ".home"), { recursive: true });
    this.dirs.set(spec.id, dir);
    await this.writeFiles(spec.id, spec.files, []);
  }
  async stop(id: string) {
    this.dirs.delete(id);
  }
  exec(id: string, command: string): Promise<ExecResult> {
    return this.execArgv(id, ["sh", "-c", command]);
  }
  /** As the node runs an argument array (ADR 0558): no shell in between; sh is the test's, /workspace its folder. */
  execArgv(id: string, argv: readonly string[]): Promise<ExecResult> {
    const dir = posix(this.dir(id));
    const [program = "", ...args] = argv;
    return new Promise((resolve) => {
      const child = spawn(
        program === "sh" ? SH : program,
        args.map((a) => a.replaceAll("/workspace", dir)),
        {
          cwd: this.dir(id),
          env: { ...process.env, HOME: `${dir}/.home`, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" },
        },
      );
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (c: Buffer) => (stdout += c.toString()));
      child.stderr.on("data", (c: Buffer) => (stderr += c.toString()));
      child.on("close", (code) => resolve({ exitCode: code, stdout, stderr, durationMs: 1, timedOut: false }));
    });
  }
  async shell(): Promise<TerminalSession> {
    return { input: () => {}, onData: () => {}, kill: () => {}, done: Promise.resolve(0) };
  }
  async readFiles(id: string) {
    const root = this.dir(id);
    const out: Record<string, string> = {};
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) {
          if (![".git", ".data", ".home"].includes(e.name)) walk(join(d, e.name));
        } else out[posix(relative(root, join(d, e.name)))] = readFileSync(join(d, e.name), "utf8");
      }
    };
    walk(root);
    return out;
  }
  async writeFiles(id: string, files: Record<string, string>, removed: string[]) {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(this.dir(id), name)), { recursive: true });
      writeFileSync(join(this.dir(id), name), text);
    }
    for (const name of removed) rmSync(join(this.dir(id), name), { force: true });
  }
  async list() {
    return [...this.dirs.keys()];
  }
  async tunnel(): Promise<Duplex> {
    throw new Error("no web server here");
  }
  async saveState() {
    return Buffer.from("");
  }
  async gitIn(id: string, bundle: Buffer | null, who: { name: string; email: string }) {
    mkdirSync(join(this.dir(id), ".data"), { recursive: true });
    writeFileSync(join(this.dir(id), ".data", "academy-in.bundle"), bundle ?? Buffer.alloc(0));
    return this.exec(
      id,
      `ACADEMY_GIT_NAME=${quote(who.name)} ACADEMY_GIT_EMAIL=${quote(who.email)} sh -c ${quote(GIT_IN_SCRIPT)}`,
    );
  }
  async gitOut(id: string) {
    const file = join(this.dir(id), ".data", "academy-out.bundle");
    rmSync(file, { force: true });
    await this.exec(
      id,
      `cd /workspace/.data && [ -n "$(git -C origin.git for-each-ref --count=1)" ] && git -C origin.git bundle create -q /workspace/.data/academy-out.bundle --all || true`,
    );
    return existsSync(file) && statSync(file).size ? readFileSync(file) : null;
  }
}

/** git in a folder, as the learner types it in the session's command line. */
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Lea", "-c", "user.email=lea@example.test", "-c", "safe.directory=*", ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" },
  }).trim();

const transport =
  (token: string): Transport =>
  async (method, path, body) => {
    const res = await ctx.app.inject({ method, url: path, headers: bearer(token), payload: body as object });
    return { status: res.statusCode, body: res.body ? res.json() : null };
  };
const quiet = { info: () => {}, error: () => {} };
const sandbox: Sandbox = {
  languages: async () => ["php"],
  execute: async () => {
    throw new Error("not used");
  },
};

/** A platform lab environment, written the way the admin console writes it (ADR 0183). */
async function platformEnvironment(input: object): Promise<EnvironmentView> {
  const id = await createEnvironment(
    ctx.services.sql,
    { tenantId: null, ...CreateEnvironmentRequest.parse(input) },
    null,
  );
  return environmentView(ctx.services.sql, id);
}

describe("Git in lab sessions", () => {
  it("clones the linked repository into the session, takes its pushes through the checks, refuses what doesn't fast-forward, and tags milestones", async () => {
    const env = await platformEnvironment({
      key: `php-git-${randomBytes(3).toString("hex")}`,
      title: "PHP mit Git",
      spec: { base: "php-8.4", blocks: ["git"], preview: { kind: "web-http" } },
    });
    await ctx.services
      .sql`update lab_environment_images set status = 'ready' where hash = ${env.latest.resolution.hash}`;

    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = (probe.address() as AddressInfo).port;
    await new Promise((resolve) => probe.close(resolve));
    const host = new ShellHost();
    const { token } = await registerNode(ctx.services.sql, {
      name: `git-${randomBytes(3).toString("hex")}`,
      address: `http://127.0.0.1:${port}`,
    });
    const client = new NodeClient(transport(token));
    const agent = new LabAgent({
      client,
      sandbox,
      sessions: host,
      slots: 1,
      version: "test",
      log: quiet,
      claimWaitMs: 0,
    });
    await agent.heartbeat();
    await client.heartbeat({
      version: "test",
      protocol: NODE_PROTOCOL,
      languages: ["php"],
      images: [env.latest.resolution.image],
      capacity: {
        cpus: 4,
        memTotalMb: 16_000,
        memFreeMb: 16_000,
        load1: 0,
        running: 0,
        slots: 4,
        hosts: true,
        sessions: 0,
      },
    });
    const server = dispatchServer({ sandbox, sessions: host, token, node: () => agent.nodeName, log: quiet });
    await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));

    try {
      const lea = await signup(ctx.app);
      const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
        ctx.app.inject({ method, url, headers: bearer(lea.token), ...(payload ? { payload } : {}) });
      const repo = (await call("POST", "/v1/git-repos", { name: "recipes" })).json().repo as GitRepoView;
      // The repository already has a commit, pushed from home.
      const home = join(sessionsRoot, "home");
      git(sessionsRoot, "init", "-q", "-b", "main", home);
      writeFileSync(join(home, "index.php"), "<?php echo 'Suppe';\n");
      git(home, "add", ".");
      git(home, "commit", "-q", "-m", "From home");
      git(home, "push", "-q", ctx.services.git.path(repo.id), "main");

      const project = (
        await call("POST", "/v1/lab-projects", { title: "Rezepte", language: "php", environmentId: env.id })
      ).json().project as LabProject;
      expect(project.environment!.git).toBe(true);
      // Only one's own repository, and only in an environment with Git.
      const other = await signup(ctx.app);
      const theirs = (
        await ctx.app.inject({
          method: "POST",
          url: "/v1/git-repos",
          headers: bearer(other.token),
          payload: { name: "theirs" },
        })
      ).json().repo as GitRepoView;
      expect((await call("PUT", `/v1/lab-projects/${project.id}/git`, { repoId: theirs.id })).statusCode).toBe(404);
      const linked = await call("PUT", `/v1/lab-projects/${project.id}/git`, { repoId: repo.id });
      expect(linked.statusCode, linked.body).toBe(200);
      expect((linked.json().project as LabProject).git).toEqual({ repoId: repo.id, name: "recipes" });

      // The session starts with a clone: the repository's main branch, origin, the person as author.
      const session = (await call("POST", `/v1/lab-projects/${project.id}/session`)).json().session as { id: string };
      const work = host.dir(session.id);
      expect(readFileSync(join(work, "index.php"), "utf8")).toContain("Suppe");
      expect(git(work, "log", "--format=%s")).toBe("From home");
      expect(git(work, "config", "--file", join(work, ".home", ".gitconfig"), "user.email")).toMatch(
        /^u-[0-9a-f]{12}@users\./,
      );

      // Real Git in the session: a commit, pushed to origin, goes into the repository on sync.
      writeFileSync(join(work, "index.php"), "<?php echo 'Suppe und Brot';\n");
      git(work, "commit", "-qam", "Bread");
      git(work, "push", "-q", "origin", "main");
      const synced = (await call("POST", `/v1/lab-projects/${project.id}/session/git/sync`)).json().sync as LabGitSync;
      expect(synced.updated).toEqual([{ ref: "refs/heads/main", kind: "fast-forward" }]);
      expect(git(ctx.services.git.path(repo.id), "log", "-1", "--format=%s", "main")).toBe("Bread");

      // Someone pushes from home meanwhile: the session's diverging push is refused, as a push would be.
      git(home, "pull", "-q", ctx.services.git.path(repo.id), "main");
      writeFileSync(join(home, "README.md"), "Rezepte\n");
      git(home, "add", ".");
      git(home, "commit", "-q", "-m", "Readme from home");
      git(home, "push", "-q", ctx.services.git.path(repo.id), "main");
      writeFileSync(join(work, "notes.txt"), "Kuchen\n");
      git(work, "add", ".");
      git(work, "commit", "-q", "-m", "Notes");
      git(work, "push", "-q", "origin", "main");
      const refused = (await call("POST", `/v1/lab-projects/${project.id}/session/git/sync`)).json().sync as LabGitSync;
      expect(refused.rejected.map((r) => r.ref)).toEqual(["refs/heads/main"]);
      // Fetching brings the other commit into origin; after a pull the push goes through.
      expect((await call("POST", `/v1/lab-projects/${project.id}/session/git/fetch`)).statusCode).toBe(200);
      git(work, "pull", "-q", "--no-rebase", "--no-edit", "origin", "main");
      git(work, "push", "-q", "origin", "main");
      expect(
        ((await call("POST", `/v1/lab-projects/${project.id}/session/git/sync`)).json().sync as LabGitSync).updated[0]
          ?.ref,
      ).toBe("refs/heads/main");

      // A passed milestone tags the last commit, when nothing is left to commit; otherwise it says why.
      await call("PUT", `/v1/lab-projects/${project.id}/milestones`, {
        milestones: [
          {
            key: "first",
            title: "Erste Seite",
            tests: [{ key: "file", title: "index.php", adapter: "static", files: [{ path: "index.php" }], expect: {} }],
          },
          {
            key: "second",
            title: "Zweite Seite",
            tests: [{ key: "file", title: "index.php", adapter: "static", files: [{ path: "index.php" }], expect: {} }],
          },
        ],
      });
      const tagged = (await call("POST", `/v1/lab-projects/${project.id}/milestones/first/check`)).json()
        .check as LabMilestoneCheck;
      expect(tagged.git).toEqual({ tag: "milestone-first", note: null });
      expect(git(ctx.services.git.path(repo.id), "tag")).toContain("milestone-first");
      writeFileSync(join(work, "index.php"), "<?php echo 'unfertig';\n");
      const dirty = (await call("POST", `/v1/lab-projects/${project.id}/milestones/second/check`)).json()
        .check as LabMilestoneCheck;
      expect(dirty.git?.tag).toBeNull();
      expect(dirty.git?.note).toContain("commit");

      // Stopping takes what was pushed last.
      git(work, "commit", "-qam", "Unfinished");
      git(work, "push", "-q", "origin", "main");
      await call("DELETE", `/v1/lab-projects/${project.id}/session`);
      expect(git(ctx.services.git.path(repo.id), "log", "-1", "--format=%s", "main")).toBe("Unfinished");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }, 120_000);
});
