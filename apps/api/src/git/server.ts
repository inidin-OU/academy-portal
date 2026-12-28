// The Git area's server: repositories, bundles, commits, merges, the sweep and Smart HTTP.
import { randomBytes } from "node:crypto";
import { chown, mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { PassThrough, type Readable } from "node:stream";
import type { PushLimits, SmartHttpRequest, BundleOutcome, SmartHttpResponse } from "./server-types.js";
import { PROTECTED_REFS, REPO_ID, LOCAL_HOOKS, CONTAINER_ROOT, CONTAINER_HOOKS } from "./server-core.js";
import { GitReads } from "./server-reads.js";
import { debugIgnored, warnIgnored } from "../logging/ignored.js";

/**
 * Git for the Git area (ADR 0188): bare repositories under one folder, named by the repository's
 * id, and git run on them for Smart HTTP, new repositories and bundles. In production git runs in
 * the gVisor container GIT_CONTAINER (no network, only the repositories, `docker exec` per call,
 * through the Git gate since the API has no docker rights, ADR 0265), because it reads what people
 * push; in development and tests it runs here.
 */

export type {
  GitServerConfig,
  PushLimits,
  SmartHttpRequest,
  BundleOutcome,
  SmartHttpResponse,
} from "./server-types.js";
export { PROTECTED_REFS } from "./server-core.js";

/** The Git area's server: new repositories, bundles, commits and merges, the sweep and Smart HTTP; reads and plumbing come from GitReads and GitCore. */
export class GitServer extends GitReads {
  async create(repoId: string): Promise<void> {
    if (this.config.server === "local") await mkdir(resolve(this.config.root), { recursive: true });
    await this.git(["init", "--quiet", "--bare", "--initial-branch=main", this.inside(repoId)], null);
  }

  async remove(repoId: string): Promise<void> {
    await rm(this.path(repoId), { recursive: true, force: true });
  }

  /** What the repository takes on the disk. */
  async size(repoId: string): Promise<number> {
    return folderSize(this.path(repoId));
  }

  /** The whole history as one file (`git bundle`), for downloads and the data export; null when the repository is empty. */
  async bundle(repoId: string): Promise<Readable | null> {
    const refs = await this.git(
      ["--git-dir", this.inside(repoId), "for-each-ref", "--count=1", "--format=%(refname)"],
      null,
    );
    if (!refs.stdout.trim()) return null;
    return this.stream(["--git-dir", this.inside(repoId), "bundle", "create", "--quiet", "-", "--all"], {}, null);
  }

  /**
   * Takes a session's pushes into the repository (ADR 0195): the bundle's branches and tags are
   * pushed as a git client would, so the platform's hook checks them as any push. Refs that don't
   * fast-forward are refused, like a push after someone else's.
   */
  async receiveBundle(repoId: string, bundle: Buffer, limits: PushLimits): Promise<BundleOutcome> {
    const incoming = join(resolve(this.config.root), ".incoming");
    await mkdir(incoming, { recursive: true });
    const name = randomBytes(12).toString("hex");
    const file = join(incoming, `${name}.bundle`);
    await writeFile(file, bundle, { mode: 0o644 });
    // The Git container's user reads the bundle and writes the folder beside it.
    // The container's git runs as 10001, or as the API's own user behind the gate (ADR 0265).
    if (this.config.server === "container" && !this.config.gate)
      await chown(incoming, 10001, 10001).catch(
        warnIgnored("git.chown", "the incoming folder couldn't be handed to the Git container's user"),
      );
    const inside = (host: string) =>
      this.config.server === "container" ? `${CONTAINER_ROOT}/.incoming/${host.split(/[\\/]/).pop()}` : host;
    const staging = join(incoming, `${name}.git`);
    const hooks = this.config.server === "container" ? CONTAINER_HOOKS : LOCAL_HOOKS;
    const env = {
      ACADEMY_ROOM_BYTES: String(Math.max(0, limits.roomBytes)),
      ACADEMY_MAX_FILE_BYTES: String(limits.fileBytes),
      ACADEMY_MAX_REFS: String(limits.maxRefs),
      ACADEMY_PROTECTED_REFS: PROTECTED_REFS,
    };
    try {
      await this.run(["init", "-q", "--bare", inside(staging)], {}, false);
      await this.run(
        ["-C", inside(staging), "fetch", "-q", inside(file), "+refs/heads/*:refs/heads/*", "+refs/tags/*:refs/tags/*"],
        {},
        false,
      );
      const push = await this.run(
        [
          "-C",
          inside(staging),
          "push",
          "--porcelain",
          `--receive-pack=git -c 'core.hooksPath=${hooks.replace(/'/g, "")}' -c receive.fsckObjects=true -c receive.maxInputSize=${Math.max(1, limits.roomBytes)} receive-pack`,
          this.inside(repoId),
          "refs/heads/*:refs/heads/*",
          "refs/tags/*:refs/tags/*",
        ],
        env,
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
    } finally {
      await rm(staging, { recursive: true, force: true });
      await rm(file, { force: true });
    }
  }

  // ── Reading a repository in the portal (ADR 0203); revisions and paths are checked by the caller ──

  /**
   * Commits changed files onto a branch: a staging repository that borrows the repository's
   * objects builds the commit on `parent`, then pushes it as a git client would. A branch that
   * moved since `parent` refuses it as not fast-forward; the hook checks sizes and refs.
   */
  async commit(
    repoId: string,
    change: {
      branch: string;
      parent: string | null;
      message: string;
      author: { name: string; email: string };
      files: { path: string; content: Buffer | null }[];
    },
    limits: PushLimits,
  ): Promise<{ sha: string | null; outcome: BundleOutcome }> {
    return this.staged(repoId, async (dir, env) => {
      const index = { ...env, GIT_INDEX_FILE: `${dir[1]}/academy-index` };
      await this.run(
        change.parent ? [...dir, "read-tree", change.parent] : [...dir, "read-tree", "--empty"],
        index,
        false,
      );
      // One index line per file (NUL-separated, no work tree needed): its new blob, or mode 0 to remove it.
      const lines: string[] = [];
      for (const f of change.files) {
        if (f.content === null) {
          lines.push(`0 ${"0".repeat(40)}\t${f.path}`);
          continue;
        }
        const blob = (await this.run([...dir, "hash-object", "-w", "--stdin"], index, false, f.content)).stdout.trim();
        // A file keeps its mode (an executable script stays one).
        const had = change.parent
          ? (await this.run([...dir, "ls-tree", change.parent, "--", f.path], index, true)).stdout
          : "";
        lines.push(`${had.startsWith("100755 ") ? "100755" : "100644"} ${blob}\t${f.path}`);
      }
      await this.run(
        [...dir, "update-index", "-z", "--index-info"],
        index,
        false,
        Buffer.from(lines.map((l) => `${l}\0`).join(""), "utf8"),
      );
      const tree = (await this.run([...dir, "write-tree"], index, false)).stdout.trim();
      if (change.parent) {
        const before = (await this.run([...dir, "rev-parse", `${change.parent}^{tree}`], env, false)).stdout.trim();
        if (before === tree) return { sha: null, outcome: { updated: [], rejected: [], message: "nothing changed" } };
      }
      const who = {
        GIT_AUTHOR_NAME: change.author.name,
        GIT_AUTHOR_EMAIL: change.author.email,
        GIT_COMMITTER_NAME: change.author.name,
        GIT_COMMITTER_EMAIL: change.author.email,
      };
      const sha = (
        await this.run(
          [...dir, "commit-tree", tree, ...(change.parent ? ["-p", change.parent] : []), "-F", "-"],
          { ...env, ...who },
          false,
          Buffer.from(change.message, "utf8"),
        )
      ).stdout.trim();
      return { sha, outcome: await this.hookedPush(dir, repoId, [`${sha}:refs/heads/${change.branch}`], env, limits) };
    });
  }

  // ── Merging in the portal (ADR 0206) ──

  /**
   * What merging `theirs` into `ours` gives (`git merge-tree --write-tree`, nothing is changed):
   * already in, a fast-forward, a clean merge, or conflicts with each file's three sides (stages
   * 1 to 3: base, ours, theirs) and the merged text with git's conflict markers.
   */
  async mergePreview(
    repoId: string,
    ours: string,
    theirs: string,
  ): Promise<{
    kind: "up-to-date" | "fast-forward" | "clean" | "conflicts";
    tree: string | null;
    conflicts: {
      path: string;
      base: string | null;
      ours: string | null;
      theirs: string | null;
      merged: string | null;
    }[];
  }> {
    return this.staged(repoId, async (dir, env) => {
      const ancestor = async (a: string, b: string) =>
        (await this.run([...dir, "merge-base", "--is-ancestor", a, b], env, true)).code === 0;
      if (await ancestor(theirs, ours)) return { kind: "up-to-date", tree: null, conflicts: [] };
      if (await ancestor(ours, theirs)) return { kind: "fast-forward", tree: null, conflicts: [] };
      const out = await this.run(
        [...dir, "merge-tree", "--write-tree", "-z", "--no-messages", ours, theirs],
        env,
        true,
      );
      if (out.code !== 0 && out.code !== 1)
        throw new Error(`git merge-tree ended with ${out.code}: ${out.stderr.trim().slice(0, 300)}`);
      const [tree = "", ...entries] = out.stdout.split("\0");
      const sides = new Map<string, { base: string | null; ours: string | null; theirs: string | null }>();
      for (const entry of entries) {
        const m = /^(\d+) ([0-9a-f]{40}) ([123])\t(.+)$/.exec(entry);
        if (!m) continue;
        const s = sides.get(m[4]!) ?? { base: null, ours: null, theirs: null };
        s[(["base", "ours", "theirs"] as const)[Number(m[3]) - 1]!] = m[2]!;
        sides.set(m[4]!, s);
      }
      if (out.code === 0) return { kind: "clean", tree, conflicts: [] };
      const text = async (object: string | null) =>
        object
          ? (await this.raw([...dir, "cat-file", "blob", object], Number.POSITIVE_INFINITY, env)).toString("utf8")
          : null;
      const conflicts = [];
      for (const [path, s] of sides) {
        // The merged tree holds the file with conflict markers, or nothing when a side deleted it.
        const merged = await this.run([...dir, "cat-file", "blob", `${tree}:${path}`], env, true);
        conflicts.push({
          path,
          base: await text(s.base),
          ours: await text(s.ours),
          theirs: await text(s.theirs),
          merged: merged.code === 0 ? merged.stdout : null,
        });
      }
      return { kind: "conflicts", tree, conflicts };
    });
  }

  /**
   * Merges `theirs` into the branch at `ours`: a fast-forward when it is one (unless a merge
   * commit is asked for), else a merge commit of git's merged tree with the person's resolution of
   * each conflicted file (its text, or null to delete it). Pushed under the hook; a branch that
   * moved since `ours` refuses it.
   */
  async merge(
    repoId: string,
    m: {
      branch: string;
      ours: string;
      theirs: string;
      message: string;
      author: { name: string; email: string };
      noFastForward: boolean;
      resolutions: Map<string, Buffer | null>;
    },
    limits: PushLimits,
  ): Promise<{
    sha: string | null;
    kind: "up-to-date" | "fast-forward" | "merge";
    unresolved: string[];
    outcome: BundleOutcome | null;
  }> {
    const preview = await this.mergePreview(repoId, m.ours, m.theirs);
    if (preview.kind === "up-to-date") return { sha: null, kind: "up-to-date", unresolved: [], outcome: null };
    const unresolved = preview.conflicts.map((c) => c.path).filter((p) => !m.resolutions.has(p));
    if (unresolved.length) return { sha: null, kind: "merge", unresolved, outcome: null };
    return this.staged(repoId, async (dir, env) => {
      if (preview.kind === "fast-forward" && !m.noFastForward)
        return {
          sha: m.theirs,
          kind: "fast-forward" as const,
          unresolved: [],
          outcome: await this.hookedPush(dir, repoId, [`${m.theirs}:refs/heads/${m.branch}`], env, limits),
        };
      // The tree again, here, so its objects are in this staging repository.
      const out = await this.run(
        [...dir, "merge-tree", "--write-tree", "-z", "--no-messages", m.ours, m.theirs],
        env,
        true,
      );
      let tree = out.stdout.split("\0")[0]!;
      if (m.resolutions.size) {
        const index = { ...env, GIT_INDEX_FILE: `${dir[1]}/academy-index` };
        await this.run([...dir, "read-tree", tree], index, false);
        const lines: string[] = [];
        for (const [path, content] of m.resolutions) {
          if (content === null) lines.push(`0 ${"0".repeat(40)}\t${path}`);
          else
            lines.push(
              `100644 ${(await this.run([...dir, "hash-object", "-w", "--stdin"], index, false, content)).stdout.trim()}\t${path}`,
            );
        }
        await this.run(
          [...dir, "update-index", "-z", "--index-info"],
          index,
          false,
          Buffer.from(lines.map((l) => `${l}\0`).join(""), "utf8"),
        );
        tree = (await this.run([...dir, "write-tree"], index, false)).stdout.trim();
      }
      const who = {
        GIT_AUTHOR_NAME: m.author.name,
        GIT_AUTHOR_EMAIL: m.author.email,
        GIT_COMMITTER_NAME: m.author.name,
        GIT_COMMITTER_EMAIL: m.author.email,
      };
      const sha = (
        await this.run(
          [...dir, "commit-tree", tree, "-p", m.ours, "-p", m.theirs, "-F", "-"],
          { ...env, ...who },
          false,
          Buffer.from(m.message, "utf8"),
        )
      ).stdout.trim();
      return {
        sha,
        kind: "merge" as const,
        unresolved: [],
        outcome: await this.hookedPush(dir, repoId, [`${sha}:refs/heads/${m.branch}`], env, limits),
      };
    });
  }

  /** A new branch at a commit, or a branch removed (`sha` null); pushed under the hook like any push. */
  async setBranch(repoId: string, name: string, sha: string | null, limits: PushLimits): Promise<BundleOutcome> {
    return this.staged(repoId, (dir, env) =>
      this.hookedPush(dir, repoId, [sha ? `${sha}:refs/heads/${name}` : `:refs/heads/${name}`], env, limits),
    );
  }

  /** Removes repositories whose row is gone (a deleted person, account or organisation), an hour after the fact. */
  async sweep(known: Set<string>): Promise<number> {
    const root = resolve(this.config.root);
    let entries: string[];
    try {
      entries = await readdir(root);
    } catch {
      return 0;
    }
    let removed = 0;
    for (const entry of entries) {
      const id = entry.endsWith(".git") ? entry.slice(0, -4) : "";
      if (!REPO_ID.test(id) || known.has(id)) continue;
      const info = await stat(join(root, entry)).catch(
        debugIgnored("git.sweep-stat", "a repository that is gone meanwhile is not swept", null),
      );
      if (!info || Date.now() - info.mtimeMs < 3_600_000) continue;
      await rm(join(root, entry), { recursive: true, force: true });
      removed++;
    }
    return removed;
  }

  /** One Smart HTTP request, answered by git http-backend. */
  async smartHttp(req: SmartHttpRequest): Promise<SmartHttpResponse> {
    const push =
      req.service === "git-receive-pack" ||
      (req.service === "info/refs" && /(^|&)service=git-receive-pack(&|$)/.test(req.query));
    const config: [string, string][] = [
      ["core.hooksPath", this.config.server === "container" ? CONTAINER_HOOKS : LOCAL_HOOKS],
      // Pushes only for the owner's token with writing allowed; then git checks every object.
      ["http.receivepack", push && req.pusher ? "true" : "false"],
      ["http.uploadpack", "true"],
      ["receive.fsckObjects", "true"],
      ["receive.maxInputSize", String(Math.max(1, req.limits.roomBytes))],
      ["uploadpack.allowFilter", "true"],
      ["safe.directory", "*"],
    ];
    const env: Record<string, string> = {
      GIT_PROJECT_ROOT: this.config.server === "container" ? CONTAINER_ROOT : resolve(this.config.root),
      GIT_HTTP_EXPORT_ALL: "1",
      PATH_INFO: `/${req.repoId}.git/${req.service}`,
      REQUEST_METHOD: req.method,
      QUERY_STRING: req.query,
      ...(req.contentType ? { CONTENT_TYPE: req.contentType } : {}),
      ...(req.contentEncoding ? { HTTP_CONTENT_ENCODING: req.contentEncoding } : {}),
      ...(req.protocol ? { GIT_PROTOCOL: req.protocol } : {}),
      ...(req.pusher ? { REMOTE_USER: req.pusher.replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 80) || "academy" } : {}),
      ACADEMY_ROOM_BYTES: String(Math.max(0, req.limits.roomBytes)),
      ACADEMY_MAX_FILE_BYTES: String(req.limits.fileBytes),
      ACADEMY_MAX_REFS: String(req.limits.maxRefs),
      ACADEMY_PROTECTED_REFS: PROTECTED_REFS,
      ...gitConfigEnv(config),
    };
    const out = this.stream(["http-backend"], env, req.body);
    return parseCgi(out);
  }
}

/** git reads settings from the environment (GIT_CONFIG_COUNT, git 2.31 and later): nothing is written into a repository. */
function gitConfigEnv(pairs: [string, string][]): Record<string, string> {
  const env: Record<string, string> = { GIT_CONFIG_COUNT: String(pairs.length) };
  pairs.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${i}`] = key;
    env[`GIT_CONFIG_VALUE_${i}`] = value;
  });
  return env;
}

/** A CGI answer: headers up to the first empty line ("Status: 404 Not Found" sets the status), then the body. */
function parseCgi(out: Readable): Promise<SmartHttpResponse> {
  return new Promise((done, failed) => {
    let head = Buffer.alloc(0);
    const onData = (chunk: Buffer) => {
      head = Buffer.concat([head, chunk]);
      const text = head.toString("latin1");
      const end = text.search(/\r?\n\r?\n/);
      if (end < 0) {
        if (head.length > 16_384) failed(new Error("git http-backend sent no headers"));
        return;
      }
      out.off("data", onData);
      out.off("error", failed);
      out.pause();
      const sep = /\r?\n\r?\n/.exec(text)!;
      const headers: Record<string, string> = {};
      let status = 200;
      for (const line of text.slice(0, end).split(/\r?\n/)) {
        const i = line.indexOf(":");
        if (i < 0) continue;
        const name = line.slice(0, i).trim().toLowerCase();
        const value = line.slice(i + 1).trim();
        if (name === "status") status = Number.parseInt(value, 10) || 500;
        else headers[name] = value;
      }
      const body = new PassThrough();
      body.write(head.subarray(Buffer.byteLength(text.slice(0, end + sep[0].length), "latin1")));
      out.pipe(body);
      out.on("error", (err) => body.destroy(err));
      out.resume();
      done({ status, headers, body });
    };
    out.on("data", onData);
    out.on("error", failed);
    out.on("end", () => {
      if (!head.length) failed(new Error("git http-backend answered nothing"));
    });
  });
}

async function folderSize(path: string): Promise<number> {
  let total = 0;
  let entries;
  try {
    entries = await readdir(path, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const p = join(path, e.name);
    if (e.isDirectory()) total += await folderSize(p);
    else if (e.isFile()) total += (await stat(p)).size;
  }
  return total;
}
