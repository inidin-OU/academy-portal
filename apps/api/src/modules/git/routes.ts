/**
 * The Git area (ADR 0188): private repositories of a person of an organisation or of a platform
 * account (like lab projects), managed here and cloned and pushed over Smart HTTP with a Git token.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Readable } from "node:stream";
import { z } from "zod";
import { CreateGitRepoRequest, type GitLimits, type GitRepoView, type GitReposResponse } from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import { premiumActive } from "../../auth/premium.js";
import type { Config } from "../../config.js";
import type { GitServer, PushLimits } from "../../git/server.js";
import { resolveGitToken, type GitTokenOwner } from "../mcp/tokens.js";
import { labActor, withActor, type LabActor } from "../labs/projects.js";
import { seeingTrash, trashForAccount, trashInOrganisation } from "../../trash/trash.js";

const MB = 1024 * 1024;
/** Free platform accounts; Pro and people of organisations (limits of their own per organisation are still to come). */
const FREE: GitLimits = { repos: 10, repoBytes: 50 * MB, totalBytes: 200 * MB, fileBytes: 50 * MB };
const FULL: GitLimits = { repos: 50, repoBytes: 200 * MB, totalBytes: 2048 * MB, fileBytes: 50 * MB };
const MAX_REFS = 1000;

/** A repository's row as the routes read it. */
export interface RepoRow {
  id: string;
  tenantId: string | null;
  ownerId: string | null;
  accountId: string | null;
  ownerKey: string;
  name: string;
  description: string;
  sizeBytes: string | number;
  createdAt: Date;
  pushedAt: Date | null;
}

const repoSelect = (tx: Tx) =>
  tx`select id, tenant_id, owner_id, account_id, owner_key, name, description, size_bytes, created_at, pushed_at from git_repos`;

/** The clone address's first part: who owns it, without showing the whole id. */
const ownerKeyOf = (owner: { kind: "user"; id: string } | { kind: "account"; id: string }) =>
  `${owner.kind === "user" ? "u" : "a"}-${owner.id.replace(/-/g, "").slice(0, 12)}`;

const SmartParams = z.object({
  owner: z.string().regex(/^[ua]-[0-9a-f]{12}$/),
  repo: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,62}\.git$/),
});
const IdParams = z.object({ id: z.uuid() });

/** The actor's own repositories by name (for a platform account only those outside the trash). */
const ownRepos = (tx: Tx, actor: LabActor) =>
  actor.kind === "account"
    ? tx<RepoRow[]>`${repoSelect(tx)} where account_id = ${actor.accountId} and trashed_at is null order by name`
    : tx<RepoRow[]>`${repoSelect(tx)} where owner_id = ${actor.claims.sub} order by name`;

/** How many repositories and how many bytes they hold together. */
const usageOf = (repos: RepoRow[]) => ({
  repos: repos.length,
  bytes: repos.reduce((n, r) => n + Number(r.sizeBytes), 0),
});

/** What the parts of the Git routes share: the services, the route options and the repository helpers, built once. */
interface GitContext {
  sql: Sql;
  git: GitServer;
  authed: { preHandler: [FastifyInstance["authenticateAccount"]] };
  view: (r: RepoRow) => GitRepoView;
  limitsOf: (actor: LabActor | GitTokenOwner) => Promise<GitLimits>;
  loadOwn: (claims: Claims, id: string) => Promise<{ actor: LabActor; row: RepoRow }>;
}

/** The Git area: the person's repositories in the portal, then Smart HTTP for clones and pushes. */
export async function gitRoutes(
  app: FastifyInstance,
  { sql, config, git }: { sql: Sql; config: Config; git: GitServer },
) {
  const authed: GitContext["authed"] = { preHandler: [app.authenticateAccount] };
  const view = (r: RepoRow): GitRepoView => ({
    id: r.id,
    name: r.name,
    description: r.description,
    cloneUrl: `${config.git.publicUrl}/${r.ownerKey}/${r.name}.git`,
    sizeBytes: Number(r.sizeBytes),
    createdAt: r.createdAt.toISOString(),
    pushedAt: r.pushedAt?.toISOString() ?? null,
  });

  async function limitsOf(actor: LabActor | GitTokenOwner): Promise<GitLimits> {
    if (actor.kind === "user") return FULL;
    return (await premiumActive(sql, actor.accountId)) ? FULL : FREE;
  }

  const loadOwn = (claims: Claims, id: string) => ownRepo(sql, claims, id);

  const ctx: GitContext = { sql, git, authed, view, limitsOf, loadOwn };
  registerRepos(app, ctx);
  registerRepoActions(app, ctx);
  await registerSmartHttp(app, ctx);
}

/** The person's repositories: the list with usage and limits, and a new one. */
function registerRepos(app: FastifyInstance, { sql, git, authed, view, limitsOf }: GitContext) {
  app.get("/v1/git-repos", authed, async (req) => {
    const actor = await labActor(sql, req.user);
    const repos = await withActor(sql, actor, (tx) => ownRepos(tx, actor));
    const response: GitReposResponse = {
      repos: repos.map(view),
      usage: usageOf(repos),
      limits: await limitsOf(actor),
      enabled: git.enabled,
    };
    return response;
  });

  app.post("/v1/git-repos", authed, async (req, reply) => {
    const body = parseBody(CreateGitRepoRequest, req.body);
    if (!git.enabled) throw new HttpError(503, "git_off", "this installation serves no Git yet");
    const actor = await labActor(sql, req.user);
    const limits = await limitsOf(actor);
    const row = await withActor(sql, actor, async (tx) => {
      const repos = await ownRepos(tx, actor);
      if (repos.length >= limits.repos)
        throw new HttpError(409, "git_repo_limit", `at most ${limits.repos} repositories; delete one first`);
      if (repos.some((r) => r.name === body.name))
        throw new HttpError(409, "git_repo_exists", "you already have a repository of that name");
      // One in the trash keeps its name (and its address) until it is deleted for good (ADR 0326).
      const key =
        actor.kind === "account"
          ? ownerKeyOf({ kind: "account", id: actor.accountId })
          : ownerKeyOf({ kind: "user", id: actor.claims.sub });
      const [trashed] = await seeingTrash(
        tx,
        () => tx`select 1 from git_repos where owner_key = ${key} and name = ${body.name} and trashed_at is not null`,
      );
      if (trashed)
        throw new HttpError(
          409,
          "git_repo_in_trash",
          "a repository of that name is in your trash: restore it, or delete it there for good",
        );
      const [created] =
        actor.kind === "account"
          ? await tx<RepoRow[]>`
              insert into git_repos (account_id, owner_key, name, description)
              values (${actor.accountId}, ${ownerKeyOf({ kind: "account", id: actor.accountId })}, ${body.name}, ${body.description})
              returning id, tenant_id, owner_id, account_id, owner_key, name, description, size_bytes, created_at, pushed_at
            `
          : await tx<RepoRow[]>`
              insert into git_repos (tenant_id, owner_id, owner_key, name, description)
              values (${actor.claims.tid}, ${actor.claims.sub}, ${ownerKeyOf({ kind: "user", id: actor.claims.sub })}, ${body.name}, ${body.description})
              returning id, tenant_id, owner_id, account_id, owner_key, name, description, size_bytes, created_at, pushed_at
            `;
      // The bare repository comes with the row: if git fails, neither stays.
      await git.create(created!.id);
      return created!;
    });
    const sizeBytes = await git.size(row.id);
    await withActor(sql, actor, (tx) => tx`update git_repos set size_bytes = ${sizeBytes} where id = ${row.id}`);
    return reply.status(201).send({ repo: view({ ...row, sizeBytes }) });
  });
}

/** One repository: into the trash, or its whole history as a bundle. */
function registerRepoActions(app: FastifyInstance, { sql, git, authed, loadOwn }: GitContext) {
  app.delete("/v1/git-repos/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { actor, row } = await loadOwn(req.user, id);
    // To the trash (ADR 0326): the person's own, for 30 days. The repository stays on disk, out of
    // reach of clones and pushes, until it is deleted for good; its folder then follows within the hour (GitServer.sweep).
    await withActor(sql, actor, (tx) =>
      actor.kind === "account"
        ? trashForAccount(tx, { accountId: actor.accountId, kind: "git_repo", itemId: id, title: row.name })
        : trashInOrganisation(tx, {
            tenantId: actor.claims.tid,
            kind: "git_repo",
            itemId: id,
            title: row.name,
            ownerUserId: actor.claims.sub,
            deletedBy: actor.claims.sub,
            scope: "personal",
          }),
    );
    return { ok: true };
  });

  /** The whole history as a git bundle (`git clone repo.bundle`): for taking it along and the data export. */
  app.get("/v1/git-repos/:id/bundle", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { row } = await loadOwn(req.user, id);
    if (!git.enabled) throw new HttpError(503, "git_off", "this installation serves no Git yet");
    const bundle = await git.bundle(id);
    if (!bundle) throw new HttpError(409, "git_repo_empty", "the repository has no commits yet");
    return reply
      .header("content-type", "application/x-git-bundle")
      .header("content-disposition", `attachment; filename="${row.name}.bundle"`)
      .header("cache-control", "no-store")
      .send(bundle);
  });
}

/** Smart HTTP in its own scope, so its content-type parsers stay there. */
async function registerSmartHttp(app: FastifyInstance, { sql, git }: GitContext) {
  // ── Smart HTTP (git clone, fetch, push) with a Git token ──

  await app.register(async (smart) => {
    // Git's requests are streamed to git http-backend as they come.
    smart.addContentTypeParser(
      ["application/x-git-upload-pack-request", "application/x-git-receive-pack-request"],
      (_req, payload, done) => done(null, payload),
    );

    const unauthorised = (reply: FastifyReply) =>
      reply
        .status(401)
        .header("www-authenticate", 'Basic realm="Academy Git", charset="UTF-8"')
        .header("content-type", "text/plain; charset=utf-8")
        .send("A Git token is needed: create one under Lab → Git.\n");

    async function serve(
      req: FastifyRequest,
      reply: FastifyReply,
      service: "info/refs" | "git-upload-pack" | "git-receive-pack",
    ) {
      if (!git.enabled)
        return reply
          .status(503)
          .header("content-type", "text/plain; charset=utf-8")
          .send("Git is off on this installation.\n");
      const params = SmartParams.safeParse(req.params);
      if (!params.success) return reply.status(404).send("not found\n");
      const token = gitTokenOf(req.headers.authorization);
      const owner = token ? await resolveGitToken(sql, token) : null;
      if (!owner) return unauthorised(reply);
      const name = params.data.repo.slice(0, -4);
      // Owner connection: the token named its owner, and only the owner's own repository matches.
      const [row] =
        owner.kind === "account"
          ? await sql<
              RepoRow[]
            >`${repoSelect(sql as unknown as Tx)} where owner_key = ${params.data.owner} and name = ${name} and account_id = ${owner.accountId} and trashed_at is null`
          : await sql<
              RepoRow[]
            >`${repoSelect(sql as unknown as Tx)} where owner_key = ${params.data.owner} and name = ${name} and owner_id = ${owner.userId} and trashed_at is null`;
      // Someone else's repository looks like none at all.
      if (!row)
        return reply.status(404).header("content-type", "text/plain; charset=utf-8").send("Repository not found.\n");
      const query = req.url.includes("?") ? req.url.slice(req.url.indexOf("?") + 1) : "";
      const pushing = service === "git-receive-pack" || /(^|&)service=git-receive-pack(&|$)/.test(query);
      if (pushing && owner.readOnly)
        return reply
          .status(403)
          .header("content-type", "text/plain; charset=utf-8")
          .send("This Git token only reads.\n");

      const limits = (await pushLimitsOf(sql, row.id))!;
      const answer = await git.smartHttp({
        repoId: row.id,
        service,
        method: req.method === "POST" ? "POST" : "GET",
        query,
        contentType: req.headers["content-type"],
        contentEncoding: req.headers["content-encoding"],
        protocol: typeof req.headers["git-protocol"] === "string" ? req.headers["git-protocol"] : undefined,
        body: req.method === "POST" ? (req.body as Readable) : null,
        pusher: pushing ? owner.name || "academy" : null,
        limits,
      });
      if (service === "git-receive-pack") {
        // Once the push is through, the row knows what the disk holds now.
        answer.body.on("end", () => {
          void git.size(row.id).then(
            (sizeBytes) => sql`update git_repos set size_bytes = ${sizeBytes}, pushed_at = now() where id = ${row.id}`,
            (err: unknown) => req.log.error({ err, repo: row.id }, "measuring a repository failed"),
          );
        });
      }
      return reply
        .status(answer.status)
        .headers({ ...answer.headers, "cache-control": "no-cache, max-age=0, must-revalidate" })
        .send(answer.body);
    }

    smart.get("/git/:owner/:repo/info/refs", (req, reply) => serve(req, reply, "info/refs"));
    smart.post("/git/:owner/:repo/git-upload-pack", (req, reply) => serve(req, reply, "git-upload-pack"));
    smart.post("/git/:owner/:repo/git-receive-pack", (req, reply) => serve(req, reply, "git-receive-pack"));
  });
}

/** One of the person's own repositories; someone else's looks like none at all. */
export async function ownRepo(sql: Sql, claims: Claims, id: string): Promise<{ actor: LabActor; row: RepoRow }> {
  const actor = await labActor(sql, claims);
  const [row] = await withActor(sql, actor, (tx) =>
    actor.kind === "account"
      ? tx<RepoRow[]>`${repoSelect(tx)} where id = ${id} and account_id = ${actor.accountId} and trashed_at is null`
      : tx<RepoRow[]>`${repoSelect(tx)} where id = ${id} and owner_id = ${actor.claims.sub}`,
  );
  if (!row) throw notFound("repository");
  return { actor, row };
}

/** The token from `Authorization: Basic …` (any user name, the token as password) or `Bearer …`. */
function gitTokenOf(header: string | undefined): string | null {
  if (!header) return null;
  const [kind, value] = header.split(" ", 2);
  if (!value) return null;
  if (kind?.toLowerCase() === "bearer") return value.trim();
  if (kind?.toLowerCase() !== "basic") return null;
  const decoded = Buffer.from(value, "base64").toString("utf8");
  const i = decoded.indexOf(":");
  return i >= 0 ? decoded.slice(i + 1) : null;
}

/**
 * What a push into a repository may bring (ADR 0188): the room left of the repository's and its
 * owner's limit, the largest file, the most refs. For Smart HTTP and for a session's pushes (ADR 0195).
 */
export async function pushLimitsOf(sql: Sql, repoId: string): Promise<PushLimits | null> {
  const [repo] = await sql<
    { ownerId: string | null; accountId: string | null; sizeBytes: string }[]
  >`select owner_id, account_id, size_bytes from git_repos where id = ${repoId}`;
  if (!repo) return null;
  const limits = repo.ownerId ? FULL : (await premiumActive(sql, repo.accountId)) ? FULL : FREE;
  const [{ total }] = (repo.accountId
    ? await sql`select coalesce(sum(size_bytes), 0)::bigint as total from git_repos where account_id = ${repo.accountId}`
    : await sql`select coalesce(sum(size_bytes), 0)::bigint as total from git_repos where owner_id = ${repo.ownerId}`) as unknown as [
    { total: string },
  ];
  return {
    roomBytes: Math.min(limits.repoBytes - Number(repo.sizeBytes), limits.totalBytes - Number(total)),
    fileBytes: limits.fileBytes,
    maxRefs: MAX_REFS,
  };
}
