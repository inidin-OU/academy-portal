/** The Git server's plumbing (ADR 0188, 0265): where repositories live and how git runs, here or in the container. */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chown, mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { PassThrough, type Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { gateSpawn } from "./gate.js";
import type { GitServerConfig, PushLimits, BundleOutcome } from "./server-types.js";
import { warnIgnored } from "../logging/ignored.js";

/** Milestone tags stay where they are once set (labs/session-git.ts sets them). */
export const PROTECTED_REFS = "refs/tags/milestone-*";
export const REPO_ID = /^[0-9a-f-]{36}$/;
export const TIMEOUT_MS = 10 * 60_000;
export const LOCAL_HOOKS = fileURLToPath(new URL("../../../../infra/git/hooks", import.meta.url));
export const CONTAINER_ROOT = "/repos";
export const CONTAINER_HOOKS = "/academy/hooks";

/** Runs git for the Git area: paths, staging repositories, the hooked push and git's processes. */
export class GitCore {
  constructor(protected readonly config: GitServerConfig) {}

  get enabled(): boolean {
    return this.config.server !== "off";
  }

  /** Where a repository lies on this machine (also in container mode: the folder is mounted). */
  path(repoId: string): string {
    if (!REPO_ID.test(repoId)) throw new Error("not a repository id");
    return join(resolve(this.config.root), `${repoId}.git`);
  }

  /** Work in a fresh staging repository that reads the repository's objects; removed afterwards. */
  protected async staged<T>(
    repoId: string,
    work: (dir: string[], env: Record<string, string>) => Promise<T>,
  ): Promise<T> {
    const incoming = join(resolve(this.config.root), ".incoming");
    await mkdir(incoming, { recursive: true });
    // The container's git runs as 10001, or as the API's own user behind the gate (ADR 0265).
    if (this.config.server === "container" && !this.config.gate)
      await chown(incoming, 10001, 10001).catch(
        warnIgnored("git.chown", "the incoming folder couldn't be handed to the Git container's user"),
      );
    const staging = join(incoming, `${randomBytes(12).toString("hex")}.git`);
    const inside =
      this.config.server === "container" ? `${CONTAINER_ROOT}/.incoming/${staging.split(/[\\/]/).pop()}` : staging;
    try {
      await this.run(["init", "-q", "--bare", inside], {}, false);
      return await work(["--git-dir", inside], { GIT_ALTERNATE_OBJECT_DIRECTORIES: `${this.inside(repoId)}/objects` });
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }

  /** Pushes refspecs from a staging repository into the repository through receive-pack with the platform's hook. */
  protected async hookedPush(
    dir: string[],
    repoId: string,
    refspecs: string[],
    env: Record<string, string>,
    limits: PushLimits,
  ): Promise<BundleOutcome> {
    const hooks = this.config.server === "container" ? CONTAINER_HOOKS : LOCAL_HOOKS;
    const push = await this.run(
      [
        ...dir,
        "push",
        "--porcelain",
        `--receive-pack=git -c 'core.hooksPath=${hooks.replace(/'/g, "")}' -c receive.fsckObjects=true -c receive.maxInputSize=${Math.max(1, limits.roomBytes)} receive-pack`,
        this.inside(repoId),
        ...refspecs,
      ],
      {
        ...env,
        ACADEMY_ROOM_BYTES: String(Math.max(0, limits.roomBytes)),
        ACADEMY_MAX_FILE_BYTES: String(limits.fileBytes),
        ACADEMY_MAX_REFS: String(limits.maxRefs),
        ACADEMY_PROTECTED_REFS: PROTECTED_REFS,
      },
      true,
    );
    const outcome: BundleOutcome = {
      updated: [],
      rejected: [],
      message: push.stderr
        .split("\n")
        .filter((l) => l.includes("academy:"))
        .map((l) => l.replace(/^remote:\s*/, ""))
        .join("\n"),
    };
    const kinds: Record<string, BundleOutcome["updated"][number]["kind"]> = {
      " ": "fast-forward",
      "+": "forced",
      "-": "deleted",
      "*": "new",
    };
    for (const line of push.stdout.split("\n")) {
      const m = /^([ +\-*=!])\t([^:]*):([^\t]*)\t(.*)$/.exec(line);
      if (!m) continue;
      if (m[1] === "!")
        outcome.rejected.push({
          ref: m[3]!,
          reason: m[4]!.replace(/^\[rejected\]\s*|^\[remote rejected\]\s*/, "").replace(/^\(|\)$/g, ""),
        });
      else if (m[1] !== "=") outcome.updated.push({ ref: m[3]!, kind: kinds[m[1]!]! });
    }
    if (push.code !== 0 && !outcome.rejected.length && !outcome.updated.length)
      throw new Error(`git push ended with ${push.code}: ${push.stderr.trim().slice(0, 300)}`);
    return outcome;
  }

  /** git's output as bytes, at most `max` of them (the rest is read and dropped). */
  protected raw(args: string[], max = Number.POSITIVE_INFINITY, env: Record<string, string> = {}): Promise<Buffer> {
    return new Promise((done, failed) => {
      const child = this.spawn(["-c", "safe.directory=*", ...args], env);
      const chunks: Buffer[] = [];
      let length = 0;
      let stderr = "";
      child.stdout.on("data", (c: Buffer) => {
        if (length < max) chunks.push(c);
        length += c.length;
      });
      child.stderr.on("data", (c: Buffer) => (stderr = (stderr + c.toString()).slice(-2000)));
      child.on("error", failed);
      child.on("close", (code) =>
        code === 0
          ? done(Buffer.concat(chunks))
          : failed(new Error(`git ${args.slice(2, 4).join(" ")} ended with ${code}: ${stderr.trim().slice(0, 300)}`)),
      );
      child.stdin.on("error", () => undefined).end();
    });
  }

  protected inside(repoId: string): string {
    return this.config.server === "container"
      ? `${CONTAINER_ROOT}/${this.path(repoId).split(/[\\/]/).pop()}`
      : this.path(repoId);
  }

  // Every caller listens for errors on the child's stdin: a git that exits before it read all of its
  // input (a refused push) fails the write with EPIPE, which unheard would end the process (ADR 0519).
  private spawn(args: string[], env: Record<string, string>): ChildProcessWithoutNullStreams {
    if (this.config.server === "off") throw new Error("the Git area is off");
    const base = {
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
      HOME: this.config.server === "container" ? "/tmp" : resolve(this.config.root),
    };
    if (this.config.server === "container" && this.config.gate)
      return gateSpawn(this.config.gate, args, { ...base, ...env });
    if (this.config.server === "container") {
      const vars = Object.entries({ ...base, ...env }).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
      return spawn(this.config.docker, ["exec", "-i", ...vars, this.config.container, "git", ...args], {
        stdio: "pipe",
      });
    }
    return spawn("git", args, {
      stdio: "pipe",
      env: { PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "", ...base, ...env },
    });
  }

  /** git with its output as a stream; input from `stdin`. Killed after ten minutes. */
  protected stream(args: string[], env: Record<string, string>, stdin: Readable | null): Readable {
    const child = this.spawn(args, env);
    const out = new PassThrough();
    const timer = setTimeout(() => child.kill("SIGKILL"), TIMEOUT_MS);
    let stderr = "";
    child.stderr.on("data", (c: Buffer) => (stderr = (stderr + c.toString()).slice(-2000)));
    child.stdout.pipe(out, { end: false });
    child.on("error", (err) => out.destroy(err));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) out.end();
      else out.destroy(new Error(`git ${args[0]} ended with ${code}: ${stderr.trim()}`));
    });
    if (stdin) {
      stdin.on("error", () => child.kill("SIGKILL"));
      stdin.pipe(child.stdin.on("error", () => undefined));
    } else child.stdin.on("error", () => undefined).end();
    return out;
  }

  /** git with its exit code, output and errors; refused unless `mayFail`. */
  protected run(
    args: string[],
    env: Record<string, string>,
    mayFail: boolean,
    stdin?: Buffer,
  ): Promise<{ code: number | null; stdout: string; stderr: string }> {
    return new Promise((done, failed) => {
      const child = this.spawn(["-c", "safe.directory=*", ...args], env);
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (c: Buffer) => (stdout += c.toString()));
      child.stderr.on("data", (c: Buffer) => (stderr = (stderr + c.toString()).slice(-20_000)));
      child.on("error", failed);
      child.on("close", (code) =>
        code === 0 || mayFail
          ? done({ code, stdout, stderr })
          : failed(new Error(`git ${args.slice(0, 3).join(" ")} ended with ${code}: ${stderr.trim().slice(0, 300)}`)),
      );
      child.stdin.on("error", () => undefined).end(stdin);
    });
  }

  protected git(args: string[], stdin: string | null): Promise<{ stdout: string }> {
    return new Promise((done, failed) => {
      const child = this.spawn(args, {});
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (c: Buffer) => (stdout += c.toString()));
      child.stderr.on("data", (c: Buffer) => (stderr += c.toString()));
      child.on("error", failed);
      child.on("close", (code) =>
        code === 0 ? done({ stdout }) : failed(new Error(`git ${args.join(" ")} ended with ${code}: ${stderr.trim()}`)),
      );
      child.stdin.on("error", () => undefined).end(stdin ?? undefined);
    });
  }
}
