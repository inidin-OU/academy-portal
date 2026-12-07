import { z } from "zod";

/** The Git area (ADR 0188): private repositories, cloned and pushed with a Git token. */

/** A repository's name in its clone address: lower case, digits, `.`, `_` and `-`, not ending in `.git`. */
export const GIT_REPO_NAME = /^[a-z0-9][a-z0-9._-]{0,62}$/;

export const CreateGitRepoRequest = z.object({
  name: z
    .string()
    .trim()
    .regex(GIT_REPO_NAME, "lower case letters, digits, '.', '_' and '-'")
    .refine((n) => !n.endsWith(".git"), "without .git at the end"),
  description: z.string().trim().max(300).default(""),
});
export type CreateGitRepoRequest = z.input<typeof CreateGitRepoRequest>;

export interface GitRepoView {
  id: string;
  name: string;
  description: string;
  /** `https://git.<host>/<owner>/<name>.git`. */
  cloneUrl: string;
  sizeBytes: number;
  createdAt: string;
  pushedAt: string | null;
}

/** What a person may keep: free platform accounts less than Pro and people of organisations. */
export interface GitLimits {
  repos: number;
  repoBytes: number;
  totalBytes: number;
  /** No single file larger than this (no LFS). */
  fileBytes: number;
}

export interface GitReposResponse {
  repos: GitRepoView[];
  usage: { repos: number; bytes: number };
  limits: GitLimits;
  /** False while the platform serves no Git (no isolated Git server on this installation). */
  enabled: boolean;
}

// ── Git in the portal (ADR 0203): reading a repository, and committing and branching by click ──

/** A branch or tag name, or a commit id: no leading `-`, no `..`, nothing git would read as an option. */
export const GIT_REV = /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]{1,200}$/;
/** A path in a repository: relative, without `.`/`..` steps or a `.git` folder. */
export const GIT_PATH = /^(?![/\\])(?!.*(^|\/)\.{1,2}(\/|$))(?!(.*\/)?\.git(\/|$))[^\0\r\n\\]{1,400}$/;
/** A new branch's name, as git allows it (simplified). */
export const GIT_BRANCH = /^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*(\.lock|\/)$)[A-Za-z0-9._/-]{1,100}$/;
/** The most a file edited in the portal may hold. */
export const GIT_EDIT_MAX_BYTES = 1024 * 1024;

export interface GitRefView {
  name: string;
  /** The commit it points at (a tag's commit, also for annotated tags). */
  sha: string;
  date: string;
  subject: string;
}

export interface GitRefsView {
  /** The branch a clone checks out first; null while the repository is empty. */
  head: string | null;
  branches: GitRefView[];
  tags: GitRefView[];
}

export interface GitTreeEntry {
  name: string;
  path: string;
  kind: "file" | "folder" | "link" | "submodule";
  size: number | null;
}

export interface GitTreeView {
  ref: string;
  sha: string;
  path: string;
  entries: GitTreeEntry[];
}

export interface GitFileView {
  ref: string;
  sha: string;
  path: string;
  size: number;
  /** Binary files and files over 1 MB come without their text; download them with a clone, ZIP or bundle. */
  binary: boolean;
  text: string | null;
}

export interface GitCommitSummary {
  sha: string;
  parents: string[];
  author: string;
  date: string;
  subject: string;
  /** Branches and tags pointing here. */
  refs: string[];
}

export interface GitCommitsView {
  commits: GitCommitSummary[];
  more: boolean;
}

export interface GitFileChange {
  path: string;
  /** The path before a rename. */
  oldPath: string | null;
  status: "added" | "modified" | "deleted" | "renamed";
  additions: number | null;
  deletions: number | null;
  binary: boolean;
  /** The unified diff of this file; null for binary files or when the whole diff was cut. */
  patch: string | null;
}

export interface GitCommitView {
  commit: GitCommitSummary & { body: string };
  files: GitFileChange[];
  /** The diff was longer than shown. */
  truncated: boolean;
}

export const GitCommitRequest = z.object({
  /** The branch to commit to; a new name makes the branch, from `parent`. */
  branch: z.string().regex(GIT_BRANCH),
  /** The commit the change was made on: the branch's head when it is committed, else it is refused as stale. Null for the first commit. */
  parent: z
    .string()
    .regex(/^[0-9a-f]{40}$/)
    .nullable(),
  message: z.string().trim().min(1).max(2000),
  /** Up to 50 files: new text, or null to delete the file. */
  changes: z
    .array(z.object({ path: z.string().regex(GIT_PATH), content: z.string().max(GIT_EDIT_MAX_BYTES).nullable() }))
    .min(1)
    .max(50),
});
export type GitCommitRequest = z.input<typeof GitCommitRequest>;

export const GitBranchRequest = z.object({ name: z.string().regex(GIT_BRANCH), from: z.string().regex(GIT_REV) });
export type GitBranchRequest = z.input<typeof GitBranchRequest>;

// ── Merging in the portal (ADR 0206) ──

export const GitMergePreviewRequest = z.object({
  /** The branch that takes the changes. */
  into: z.string().regex(GIT_BRANCH),
  /** The branch, tag or commit whose changes come in. */
  from: z.string().regex(GIT_REV),
});
export type GitMergePreviewRequest = z.input<typeof GitMergePreviewRequest>;

export interface GitMergeConflict {
  path: string;
  /** The file as it was where both sides parted; null when it didn't exist. */
  base: string | null;
  /** The file on the branch that takes the changes, and on the one that brings them; null when deleted there. */
  ours: string | null;
  theirs: string | null;
  /** git's merged text with conflict markers; null when a side deleted the file. */
  merged: string | null;
}

export interface GitMergePreview {
  kind: "up-to-date" | "fast-forward" | "clean" | "conflicts";
  /** The commits merged: the branch's head as read, and what comes in. */
  ours: string;
  theirs: string;
  conflicts: GitMergeConflict[];
}

export const GitMergeRequest = GitMergePreviewRequest.extend({
  /** The heads the preview showed; a branch that moved since refuses the merge. */
  ours: z.string().regex(/^[0-9a-f]{40}$/),
  theirs: z.string().regex(/^[0-9a-f]{40}$/),
  message: z.string().trim().min(1).max(2000).optional(),
  /** A merge commit even where a fast-forward would do. */
  noFastForward: z.boolean().default(false),
  /** Each conflicted file's result: its text, or null to delete it. */
  resolutions: z
    .array(z.object({ path: z.string().regex(GIT_PATH), content: z.string().max(GIT_EDIT_MAX_BYTES).nullable() }))
    .max(200)
    .default([]),
});
export type GitMergeRequest = z.input<typeof GitMergeRequest>;
