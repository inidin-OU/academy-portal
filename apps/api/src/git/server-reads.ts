/** Reading a repository: branches and tags, trees, files, the log, a commit and a folder as a zip. */
import { type Readable } from "node:stream";
import { GitCore } from "./server-core.js";

/** What the Git area reads from a repository. */
export class GitReads extends GitCore {
  /** Branches and tags with the commit each points at, and the branch a clone checks out. */
  async refs(
    repoId: string,
  ): Promise<{ head: string | null; refs: { name: string; sha: string; date: string; subject: string }[] }> {
    const dir = ["--git-dir", this.inside(repoId)];
    const out = await this.run(
      [
        ...dir,
        "for-each-ref",
        "--format=%(refname)%09%(objectname)%09%(*objectname)%09%(creatordate:iso-strict)%09%(contents:subject)",
        "refs/heads",
        "refs/tags",
      ],
      {},
      false,
    );
    const head = await this.run([...dir, "symbolic-ref", "-q", "HEAD"], {}, true);
    const refs = out.stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [name = "", sha = "", peeled = "", date = "", ...subject] = line.split("\t");
        return { name, sha: peeled || sha, date, subject: subject.join("\t") };
      });
    const headRef = head.stdout.trim();
    return { head: refs.some((r) => r.name === headRef) ? headRef.replace(/^refs\/heads\//, "") : null, refs };
  }

  /** The commit a branch, tag or commit id names; null when there is none. */
  async commitOf(repoId: string, rev: string): Promise<string | null> {
    const out = await this.run(
      ["--git-dir", this.inside(repoId), "rev-parse", "--verify", "--quiet", `${rev}^{commit}`],
      {},
      true,
    );
    return out.code === 0 ? out.stdout.trim() : null;
  }

  /** A folder of a commit: its entries with their kind and size. Null when the path is no folder there. */
  async tree(
    repoId: string,
    sha: string,
    path: string,
  ): Promise<{ name: string; kind: "file" | "folder" | "link" | "submodule"; size: number | null }[] | null> {
    const out = await this.run(
      ["--git-dir", this.inside(repoId), "ls-tree", "-l", "-z", path ? `${sha}:${path}` : `${sha}^{tree}`],
      {},
      true,
    );
    if (out.code !== 0) return null;
    return out.stdout
      .split("\0")
      .filter(Boolean)
      .map((entry) => {
        const tab = entry.indexOf("\t");
        const [mode = "", type = "", , size = "-"] = entry.slice(0, tab).split(/\s+/);
        const kind = type === "tree" ? "folder" : type === "commit" ? "submodule" : mode === "120000" ? "link" : "file";
        return { name: entry.slice(tab + 1), kind, size: size === "-" ? null : Number(size) };
      });
  }

  /** A file of a commit: its size, and its bytes up to `max`. Null when the path is no file there. */
  async file(
    repoId: string,
    sha: string,
    path: string,
    max: number,
  ): Promise<{ size: number; bytes: Buffer | null } | null> {
    const dir = ["--git-dir", this.inside(repoId)];
    const type = await this.run([...dir, "cat-file", "-t", `${sha}:${path}`], {}, true);
    if (type.code !== 0 || type.stdout.trim() !== "blob") return null;
    const size = Number((await this.run([...dir, "cat-file", "-s", `${sha}:${path}`], {}, false)).stdout.trim());
    if (size > max) return { size, bytes: null };
    const bytes = await this.raw([...dir, "cat-file", "blob", `${sha}:${path}`]);
    return { size, bytes };
  }

  /** Commits newest first, in an order a graph can be drawn from: one branch, or all of them. */
  async log(
    repoId: string,
    opts: { rev: string | null; path: string | null; limit: number; skip: number },
  ): Promise<{ sha: string; parents: string[]; author: string; date: string; subject: string; refs: string[] }[]> {
    const args = [
      "--git-dir",
      this.inside(repoId),
      "log",
      "--topo-order",
      "--decorate=full",
      `--format=%H%x1f%P%x1f%an%x1f%aI%x1f%s%x1f%D%x1e`,
      `--max-count=${opts.limit}`,
      `--skip=${opts.skip}`,
      opts.rev ?? "--all",
    ];
    if (opts.path) args.push("--", opts.path);
    const out = await this.run(args, {}, true);
    if (out.code !== 0) return [];
    return out.stdout
      .split("\x1e")
      .map((r) => r.trim())
      .filter(Boolean)
      .map((record) => {
        const [sha = "", parents = "", author = "", date = "", subject = "", deco = ""] = record.split("\x1f");
        const refs = deco
          .split(", ")
          .map((d) => d.replace(/^HEAD -> /, "").replace(/^tag: /, ""))
          .filter((d) => d.startsWith("refs/heads/") || d.startsWith("refs/tags/"));
        return { sha, parents: parents ? parents.split(" ") : [], author, date, subject, refs };
      });
  }

  /** A commit's message and what it changed against its first parent, the diff cut at `maxBytes`. */
  async show(
    repoId: string,
    sha: string,
    maxBytes: number,
  ): Promise<{ body: string; numstat: string; patch: string; truncated: boolean } | null> {
    const dir = ["--git-dir", this.inside(repoId)];
    const meta = await this.run([...dir, "show", "-s", "--format=%P%x1f%B", sha], {}, true);
    if (meta.code !== 0) return null;
    const [parents = "", body = ""] = meta.stdout.split("\x1f");
    const parent = parents.trim().split(" ")[0];
    const range = parent ? [parent, sha] : ["--root", sha];
    const numstat = await this.run(
      [...dir, "diff-tree", "-r", "-M", "--no-commit-id", "--numstat", "-z", ...range],
      {},
      false,
    );
    // Paths stay as they are in the patch's headers (no octal quoting of umlauts), so files match their part.
    const patch = await this.raw(
      [
        "-c",
        "core.quotePath=false",
        ...dir,
        "diff-tree",
        "-r",
        "-M",
        "--no-commit-id",
        "-p",
        "--no-color",
        "--no-ext-diff",
        ...range,
      ],
      maxBytes + 1,
    );
    return {
      body: body.trim(),
      numstat: numstat.stdout,
      patch: patch.subarray(0, maxBytes).toString("utf8"),
      truncated: patch.length > maxBytes,
    };
  }

  /** A commit's files as a ZIP, in a folder named after the repository. */
  zip(repoId: string, sha: string, folder: string): Readable {
    return this.stream(
      ["--git-dir", this.inside(repoId), "archive", "--format=zip", `--prefix=${folder}/`, sha],
      {},
      null,
    );
  }

  // ── Writing by click (ADR 0203): a commit or a branch is pushed like any push, under the platform's hook ──
}
