/**
 * Git in the portal (ADR 0203): a repository's files, history, diffs, branches and tags read
 * directly, and commits and branches made by click. What is written goes into the repository as
 * a push under the platform's hook, the same as one from home or from a lab session.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  GIT_BRANCH,
  GIT_EDIT_MAX_BYTES,
  GIT_PATH,
  GIT_REV,
  GitBranchRequest,
  GitCommitRequest,
  GitMergePreviewRequest,
  GitMergeRequest,
  type GitMergePreview,
  type GitCommitView,
  type GitCommitsView,
  type GitFileChange,
  type GitFileView,
  type GitRefsView,
  type GitTreeView,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import type { Config } from "../../config.js";
import type { BundleOutcome, GitServer } from "../../git/server.js";
import { ownRepo, pushLimitsOf, type RepoRow } from "./routes.js";

const IdParams = z.object({ id: z.uuid() });
const ShaParams = IdParams.extend({ sha: z.string().regex(/^[0-9a-f]{40}$/) });
const RefQuery = z.object({ ref: z.string().regex(GIT_REV).optional(), path: z.string().regex(GIT_PATH).optional() });
const LogQuery = RefQuery.extend({
  all: z.enum(["1", "true"]).optional(),
  skip: z.coerce.number().int().min(0).max(100_000).default(0),
});
const BranchQuery = z.object({ name: z.string().regex(GIT_BRANCH) });
const PAGE = 100;
const DIFF_MAX = 400 * 1024;

/** A push the hook or git refused, as the person would read it after `git push`. */
function refusedUnlessUpdated(outcome: BundleOutcome): void {
  if (outcome.updated.length) return;
  const reason = outcome.rejected[0]?.reason ?? "";
  if (/fetch first|non-fast-forward|stale/.test(reason))
    throw new HttpError(
      409,
      "git_branch_moved",
      "the branch changed meanwhile; load it again and make the change on the new state",
    );
  throw new HttpError(409, "git_push_refused", outcome.message || reason || "the platform's checks refused the change");
}

/** What the parts of the browsing routes share: the services, the route options and the helpers, built once. */
type BrowseContext = {
  sql: Sql;
  git: GitServer;
  authed: { preHandler: [FastifyInstance["authenticateAccount"]] };
  mailHost: string;
} & ReturnType<typeof browseHelpers>;

/** Whether Git is on, the commit a request names, measuring after a write, and the two sides of a merge. */
function browseHelpers(sql: Sql, git: GitServer) {
  const enabled = () => {
    if (!git.enabled) throw new HttpError(503, "git_off", "this installation serves no Git yet");
  };

  /** The commit a request names: the given branch, tag or id, else the branch a clone checks out. */
  async function commitOf(repoId: string, ref: string | undefined): Promise<{ ref: string; sha: string }> {
    const name = ref ?? (await git.refs(repoId)).head;
    if (!name) throw new HttpError(409, "git_repo_empty", "the repository has no commits yet");
    const sha = await git.commitOf(repoId, name);
    if (!sha) throw notFound("branch, tag or commit");
    return { ref: name, sha };
  }

  /** After a write: the row knows the size on the disk and when something last landed. */
  const measured = async (row: RepoRow) => {
    const sizeBytes = await git.size(row.id);
    await sql`update git_repos set size_bytes = ${sizeBytes}, pushed_at = now() where id = ${row.id}`;
  };

  /** The branch's head and the commit coming in; the branch must exist. */
  async function sides(id: string, into: string, from: string) {
    const { refs } = await git.refs(id);
    const branch = refs.find((r) => r.name === `refs/heads/${into}`);
    if (!branch) throw notFound("branch");
    const theirs = await git.commitOf(id, from);
    if (!theirs) throw notFound("branch, tag or commit");
    return { ours: branch.sha, theirs };
  }
  return { enabled, commitOf, measured, sides };
}

/** A repository read and changed in the portal: files and history, commits and branches by click, merging. */
export async function gitBrowseRoutes(
  app: FastifyInstance,
  { sql, config, git }: { sql: Sql; config: Config; git: GitServer },
) {
  const authed: BrowseContext["authed"] = { preHandler: [app.authenticateAccount] };
  const mailHost = new URL(config.webUrl).hostname;
  const ctx: BrowseContext = { sql, git, authed, mailHost, ...browseHelpers(sql, git) };
  registerReading(app, ctx);
  registerWriting(app, ctx);
  registerMerging(app, ctx);
}

/** Reading a repository: its refs, a folder, a file, the history, one commit, and a ZIP of a commit. */
function registerReading(app: FastifyInstance, { sql, git, authed, enabled, commitOf }: BrowseContext) {
  app.get("/v1/git-repos/:id/refs", authed, async (req): Promise<GitRefsView> => {
    const { id } = IdParams.parse(req.params);
    await ownRepo(sql, req.user, id);
    enabled();
    const { head, refs } = await git.refs(id);
    const of = (prefix: string) =>
      refs.filter((r) => r.name.startsWith(prefix)).map((r) => ({ ...r, name: r.name.slice(prefix.length) }));
    return { head, branches: of("refs/heads/"), tags: of("refs/tags/") };
  });

  app.get("/v1/git-repos/:id/tree", authed, async (req): Promise<GitTreeView> => {
    const { id } = IdParams.parse(req.params);
    const q = RefQuery.parse(req.query);
    await ownRepo(sql, req.user, id);
    enabled();
    const { ref, sha } = await commitOf(id, q.ref);
    const path = q.path ?? "";
    const entries = await git.tree(id, sha, path);
    if (!entries) throw notFound("folder");
    // Folders first, then files, each by name.
    entries.sort((a, b) => Number(b.kind === "folder") - Number(a.kind === "folder") || a.name.localeCompare(b.name));
    return { ref, sha, path, entries: entries.map((e) => ({ ...e, path: path ? `${path}/${e.name}` : e.name })) };
  });

  app.get("/v1/git-repos/:id/file", authed, async (req): Promise<GitFileView> => {
    const { id } = IdParams.parse(req.params);
    const q = RefQuery.extend({ path: z.string().regex(GIT_PATH) }).parse(req.query);
    await ownRepo(sql, req.user, id);
    enabled();
    const { ref, sha } = await commitOf(id, q.ref);
    const file = await git.file(id, sha, q.path, GIT_EDIT_MAX_BYTES);
    if (!file) throw notFound("file");
    const binary = !file.bytes || file.bytes.subarray(0, 8000).includes(0);
    return { ref, sha, path: q.path, size: file.size, binary, text: binary ? null : file.bytes!.toString("utf8") };
  });

  app.get("/v1/git-repos/:id/commits", authed, async (req): Promise<GitCommitsView> => {
    const { id } = IdParams.parse(req.params);
    const q = LogQuery.parse(req.query);
    await ownRepo(sql, req.user, id);
    enabled();
    const all = !!q.all || !q.ref;
    if (all && !(await git.refs(id)).refs.length) return { commits: [], more: false };
    const sha = all ? null : (await commitOf(id, q.ref)).sha;
    const commits = await git.log(id, { rev: sha, path: q.path ?? null, limit: PAGE + 1, skip: q.skip });
    return { commits: commits.slice(0, PAGE), more: commits.length > PAGE };
  });

  app.get("/v1/git-repos/:id/commits/:sha", authed, async (req): Promise<GitCommitView> => {
    const { id, sha } = ShaParams.parse(req.params);
    await ownRepo(sql, req.user, id);
    enabled();
    const [summary] = await git.log(id, { rev: sha, path: null, limit: 1, skip: 0 });
    const shown = summary && (await git.show(id, sha, DIFF_MAX));
    if (!summary || !shown) throw notFound("commit");
    return {
      commit: { ...summary, body: shown.body },
      files: changes(shown.numstat, shown.patch, shown.truncated),
      truncated: shown.truncated,
    };
  });

  app.get("/v1/git-repos/:id/zip", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const q = RefQuery.parse(req.query);
    const { row } = await ownRepo(sql, req.user, id);
    enabled();
    const { sha } = await commitOf(id, q.ref);
    return reply
      .header("content-type", "application/zip")
      .header("content-disposition", `attachment; filename="${row.name}-${sha.slice(0, 7)}.zip"`)
      .header("cache-control", "no-store")
      .send(git.zip(id, sha, row.name));
  });
}

/** Changing a repository by click: a commit of edited files, and a new branch. */
function registerWriting(
  app: FastifyInstance,
  { sql, git, authed, mailHost, enabled, commitOf, measured }: BrowseContext,
) {
  app.post("/v1/git-repos/:id/commits", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(GitCommitRequest, req.body);
    const { actor, row } = await ownRepo(sql, req.user, id);
    enabled();
    if (new Set(body.changes.map((c) => c.path)).size !== body.changes.length)
      throw new HttpError(400, "git_change_twice", "each file once per commit");
    const limits = (await pushLimitsOf(sql, id))!;
    const [person] =
      actor.kind === "account"
        ? await sql<{ name: string }[]>`select name from accounts where id = ${actor.accountId}`
        : await sql<{ name: string }[]>`select name from users where id = ${actor.claims.sub}`;
    const { sha, outcome } = await git.commit(
      id,
      {
        branch: body.branch,
        parent: body.parent,
        message: body.message,
        author: { name: person?.name || "Learner", email: `${row.ownerKey}@users.${mailHost}` },
        files: body.changes.map((c) => ({
          path: c.path,
          content: c.content === null ? null : Buffer.from(c.content, "utf8"),
        })),
      },
      limits,
    );
    if (!sha) throw new HttpError(409, "git_nothing_to_commit", "the files are as they were; nothing to commit");
    refusedUnlessUpdated(outcome);
    await measured(row);
    return reply.status(201).send({ sha, branch: body.branch });
  });

  app.post("/v1/git-repos/:id/branches", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(GitBranchRequest, req.body);
    const { row } = await ownRepo(sql, req.user, id);
    enabled();
    const { refs } = await git.refs(id);
    if (refs.some((r) => r.name === `refs/heads/${body.name}`))
      throw new HttpError(409, "git_branch_exists", "there is a branch of that name already");
    const { sha } = await commitOf(id, body.from);
    refusedUnlessUpdated(await git.setBranch(id, body.name, sha, (await pushLimitsOf(sql, id))!));
    await measured(row);
    return reply.status(201).send({ name: body.name, sha });
  });
}

// ── Merging (ADR 0206) ──

/** Merging one branch into another after a preview, and deleting a branch. */
function registerMerging(
  app: FastifyInstance,
  { sql, git, authed, mailHost, enabled, measured, sides }: BrowseContext,
) {
  app.post("/v1/git-repos/:id/merge/preview", authed, async (req): Promise<GitMergePreview> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(GitMergePreviewRequest, req.body);
    await ownRepo(sql, req.user, id);
    enabled();
    const { ours, theirs } = await sides(id, body.into, body.from);
    const preview = await git.mergePreview(id, ours, theirs);
    return { kind: preview.kind, ours, theirs, conflicts: preview.conflicts };
  });

  app.post("/v1/git-repos/:id/merge", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(GitMergeRequest, req.body);
    const { actor, row } = await ownRepo(sql, req.user, id);
    enabled();
    const now = await sides(id, body.into, body.theirs);
    if (now.ours !== body.ours)
      throw new HttpError(409, "git_branch_moved", "the branch changed since the preview; look at the merge again");
    // A file still holding all of git's markers isn't resolved yet.
    const marked = body.resolutions.find(
      (r) => r.content !== null && /^<{7} /m.test(r.content) && /^={7}$/m.test(r.content) && /^>{7} /m.test(r.content),
    );
    if (marked)
      throw new HttpError(
        400,
        "git_conflict_markers",
        `${marked.path} still has conflict markers; choose a side or edit them away`,
      );
    const [person] =
      actor.kind === "account"
        ? await sql<{ name: string }[]>`select name from accounts where id = ${actor.accountId}`
        : await sql<{ name: string }[]>`select name from users where id = ${actor.claims.sub}`;
    const result = await git.merge(
      id,
      {
        branch: body.into,
        ours: body.ours,
        theirs: body.theirs,
        noFastForward: body.noFastForward,
        message: body.message ?? `Merge ${body.from} into ${body.into}`,
        author: { name: person?.name || "Learner", email: `${row.ownerKey}@users.${mailHost}` },
        resolutions: new Map(
          body.resolutions.map((r) => [r.path, r.content === null ? null : Buffer.from(r.content, "utf8")]),
        ),
      },
      (await pushLimitsOf(sql, id))!,
    );
    if (result.kind === "up-to-date")
      throw new HttpError(409, "git_merge_up_to_date", `${body.into} has every commit of ${body.from} already`);
    if (result.unresolved.length)
      throw new HttpError(409, "git_merge_conflicts", `resolve these files first: ${result.unresolved.join(", ")}`);
    refusedUnlessUpdated(result.outcome!);
    await measured(row);
    return reply.status(201).send({ sha: result.sha, kind: result.kind, branch: body.into });
  });

  app.delete("/v1/git-repos/:id/branches", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { name } = BranchQuery.parse(req.query);
    const { row } = await ownRepo(sql, req.user, id);
    enabled();
    const { head, refs } = await git.refs(id);
    if (!refs.some((r) => r.name === `refs/heads/${name}`)) throw notFound("branch");
    if (name === head) throw new HttpError(409, "git_branch_default", "the branch a clone checks out stays");
    refusedUnlessUpdated(await git.setBranch(id, name, null, (await pushLimitsOf(sql, id))!));
    await measured(row);
    return { ok: true };
  });
}

/** `git diff-tree --numstat -z` and the patch, as one entry per file. */
function changes(numstat: string, patch: string, truncated: boolean): GitFileChange[] {
  const files = numstatFiles(numstat);
  attachPatches(files, patch, truncated);
  return files;
}

/** One entry per file of `git diff-tree --numstat -z`, without its patch yet. */
function numstatFiles(numstat: string): GitFileChange[] {
  const parts = numstat.split("\0");
  const files: GitFileChange[] = [];
  for (let i = 0; i < parts.length; i++) {
    const head = parts[i];
    if (!head) continue;
    const [added = "", deleted = "", path = ""] = head.split("\t");
    // A rename: the path field is empty, the old and new paths follow.
    const renamed = path === "";
    const oldPath = renamed ? (parts[++i] ?? null) : null;
    const newPath = renamed ? (parts[++i] ?? "") : path;
    const binary = added === "-";
    files.push({
      path: newPath,
      oldPath,
      status: renamed ? "renamed" : "modified",
      additions: binary ? null : Number(added),
      deletions: binary ? null : Number(deleted),
      binary,
      patch: null,
    });
  }
  return files;
}

/** Gives each file its part of the patch and its added or deleted status; changes the entries in place. */
function attachPatches(files: GitFileChange[], patch: string, truncated: boolean): void {
  // Each file's part of the patch starts with "diff --git".
  const pieces = patch.split(/^(?=diff --git )/m).filter((p) => p.startsWith("diff --git "));
  for (const piece of pieces) {
    const file = files.find(
      (f) =>
        piece.includes(`\n+++ b/${f.path}\n`) || piece.startsWith(`diff --git a/${f.oldPath ?? f.path} b/${f.path}\n`),
    );
    if (!file) continue;
    if (/^new file mode /m.test(piece)) file.status = "added";
    else if (/^deleted file mode /m.test(piece)) file.status = "deleted";
    if (!file.binary) file.patch = piece;
  }
  // The last file's patch may be cut; it is shown without it then.
  if (truncated && pieces.length) {
    const last = files.find((f) => f.patch === pieces[pieces.length - 1]);
    if (last) last.patch = null;
  }
}
