import type { LabGitSync } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import type { GitServer } from "../git/server.js";
import { pushLimitsOf } from "../modules/git/routes.js";
import type { LabSessions, SessionRow } from "./sessions.js";

/**
 * Git in lab sessions (ADR 0195). Sessions have no network, so the repository travels as bundles:
 * at the start its branches and tags become the session's origin; what is pushed there comes back
 * when the session syncs or stops and goes into the repository through the platform's checks.
 */

interface Logger {
  error(obj: unknown, msg?: string): void;
}

interface Link {
  repoId: string;
  ownerKey: string;
  name: string;
}

const LINE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** Sets the milestone's tag ($1) on the last commit when nothing is left to commit, and pushes it to origin. */
const TAG_SCRIPT = [
  "cd /workspace",
  "[ -d .git ] || { echo no-git; exit 0; }",
  "git rev-parse -q --verify HEAD >/dev/null || { echo no-commit; exit 0; }",
  '[ -z "$(git status --porcelain)" ] || { echo dirty; exit 0; }',
  'git rev-parse -q --verify "refs/tags/$1" >/dev/null && { echo exists; exit 0; }',
  'git tag "$1" && git push -q origin "$1" && echo tagged',
].join("\n");

export class SessionGit {
  constructor(
    private readonly deps: { sql: Sql; sessions: LabSessions; git: GitServer; log: Logger; mailHost: string },
  ) {}

  /** The repository a project is linked to, and who commits there. */
  private async link(projectId: string): Promise<(Link & { who: { name: string; email: string } }) | null> {
    if (!this.deps.git.enabled) return null;
    const [row] = await this.deps.sql<(Link & { personName: string | null })[]>`
      select r.id as repo_id, r.owner_key, r.name, coalesce(u.name, a.name) as person_name
      from lab_projects p join git_repos r on r.id = p.git_repo_id
      left join users u on u.id = r.owner_id left join accounts a on a.id = r.account_id
      where p.id = ${projectId} and p.trashed_at is null and r.trashed_at is null
    `;
    if (!row) return null;
    return { ...row, who: { name: row.personName || "Learner", email: `${row.ownerKey}@users.${this.deps.mailHost}` } };
  }

  private async bundleOf(repoId: string): Promise<Buffer | null> {
    const stream = await this.deps.git.bundle(repoId);
    if (!stream) return null;
    const chunks: Buffer[] = [];
    for await (const c of stream) chunks.push(c as Buffer);
    return Buffer.concat(chunks);
  }

  /** The repository into the session as origin (at the start, and when fetching again). */
  async setUp(session: SessionRow): Promise<boolean> {
    const link = await this.link(session.projectId);
    if (!link) return false;
    const r = await this.deps.sessions.gitIn(session, await this.bundleOf(link.repoId), link.who);
    if (r.exitCode !== 0)
      throw new Error(`setting up Git in the session failed: ${`${r.stderr}${r.stdout}`.trim().slice(0, 300)}`);
    return true;
  }

  /** What was pushed to the session's origin goes into the repository; refs that don't fast-forward are refused. */
  async sync(session: SessionRow): Promise<LabGitSync | null> {
    const link = await this.link(session.projectId);
    if (!link) return null;
    const bundle = await this.deps.sessions.gitOut(session);
    if (!bundle) return { updated: [], rejected: [], message: "" };
    const limits = await pushLimitsOf(this.deps.sql, link.repoId);
    if (!limits) return null;
    const outcome = await this.deps.git.receiveBundle(link.repoId, bundle, limits);
    if (outcome.updated.length) {
      const size = await this.deps.git.size(link.repoId);
      await this.deps.sql`update git_repos set size_bytes = ${size}, pushed_at = now() where id = ${link.repoId}`;
    }
    return outcome;
  }

  /**
   * A passed milestone's tag on the session's last commit, pushed to origin and the repository.
   * Only with nothing left to commit, so the tag marks what was checked; an existing tag stays.
   */
  async tagMilestone(session: SessionRow, key: string): Promise<{ tag: string | null; note: string | null } | null> {
    if (!LINE.test(key) || !(await this.link(session.projectId))) return null;
    const tag = `milestone-${key}`;
    // The tag goes in as the script's argument (ADR 0558), never into the script.
    const r = await this.deps.sessions.execArgv(session, ["sh", "-c", TAG_SCRIPT, "academy-tag", tag], 60_000);
    const said = r.stdout.trim().split("\n").pop() ?? "";
    if (said === "tagged") {
      await this.sync(session);
      return { tag, note: null };
    }
    const notes: Record<string, string> = {
      dirty: "commit your changes first: the milestone tag marks a commit",
      "no-commit": "no commit yet: commit your work to get the milestone tag",
      exists: `${tag} is set already`,
      "no-git": "Git is not set up in this session",
    };
    return {
      tag: said === "exists" ? tag : null,
      note: notes[said] ?? `the tag could not be set: ${`${r.stderr}${r.stdout}`.trim().slice(0, 200)}`,
    };
  }
}
