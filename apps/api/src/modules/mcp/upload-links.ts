import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import { platformAudit } from "../../auth/platform.js";
import { limit } from "../../auth/ratelimit.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { resolveTokenHash } from "./tokens.js";
import { TOOLS, type ToolSpec } from "./tools.js";
import {
  answerBody,
  errorText,
  fileContentType,
  refusal,
  runRequest,
  textResult,
  toolRequest,
  visible,
  type McpUser,
} from "./run-tool.js";

/**
 * Upload links for large files (ADR 0504). Through MCP a file travels as Base64 and stops at about
 * 4 MB. An agent that runs commands on the person's computer (Claude Code, Codex CLI) asks for a link
 * instead: bound to the person, their token, one file tool with its arguments, and the file's exact
 * size and SHA-256. It works once, for 15 minutes. The upload runs that tool's route as the person,
 * with the roles they have at that moment, so every check of the normal upload applies;
 * finish_upload hands the route's answer to the agent and closes the link. Only the key's hash is
 * kept, and the file only on the server's disk while it is checked and passed on.
 */

export const LINK_MINUTES = 15;
/** Open (unused, unexpired) links per person. */
const MAX_OPEN = 5;
/** New links per person and hour. */
const PER_HOUR = 30;
/** Upload attempts per address and minute (the key is 256 bits; this only keeps noise down). */
const UPLOADS_PER_MINUTE = 30;
const KEY = /^upl_[A-Za-z0-9_-]{43}$/;
const MAX_RESULT = 50_000;

interface Deps {
  app: FastifyInstance;
  sql: Sql;
  redis: Redis;
  config: Config;
}

/** The file tools a link can be made for: every tool that takes a file. */
const uploadable = () => [...TOOLS.values()].filter((t) => t.fileBody).map((t) => t.name);

const CreateUploadLink = z.object({
  tool: z
    .string()
    .min(1)
    .max(100)
    .describe("The file tool the file is for, e.g. upload_video_source, upload_scorm_package or upload_course_file"),
  arguments: z
    .record(z.string(), z.unknown())
    .default({})
    .describe("That tool's arguments as its inputSchema says, without its file field (the file goes up with the link)"),
  size: z.number().int().positive().describe("The file's exact size in bytes"),
  sha256: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "64 hex characters")
    .describe("The file's SHA-256 in hex (sha256sum FILE, shasum -a 256 FILE, or Get-FileHash FILE in PowerShell)"),
  path: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .regex(/^[^"`$\r\n]+$/, "a plain path without quotes, $ or line breaks")
    .optional()
    .describe("The file's path on this computer, only to write the curl command into the answer; it is not kept"),
});
const FinishUpload = z.object({ linkId: z.uuid().describe("The linkId create_upload_link answered") });

const annotations = (title: string) => ({
  title,
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
});

/** Listed next to search_tools and call_tool for every token that may write. */
export const UPLOAD_LINK_TOOLS = [
  {
    name: "create_upload_link",
    title: "Upload a large file with a link",
    description: `For a file over about 4 MB (videos, recordings, SCORM and content packages, big handouts and documents), when you can run commands on the person's computer (Claude Code, Codex CLI). Name the file tool, its arguments without the file, the file's exact size and its SHA-256. Answers a one-time HTTPS address with its key, valid ${LINK_MINUTES} minutes, and a ready curl command: run it, then call finish_upload. The upload runs that tool as the person, with all its checks; the address takes only this file and works once. File tools: ${uploadable().join(", ")}.`,
    inputSchema: z.toJSONSchema(CreateUploadLink, { io: "input" }),
    annotations: annotations("Upload a large file with a link"),
  },
  {
    name: "finish_upload",
    title: "Finish an upload",
    description:
      "After the curl command of create_upload_link ran: the answer of the file tool (what it made, or why it refused the file), and the link is closed. Before the upload it says that nothing arrived yet and until when the link works.",
    inputSchema: z.toJSONSchema(FinishUpload, { io: "input" }),
    annotations: annotations("Finish an upload"),
  },
];

/**
 * A link's audit entry: in the organisation's log, or, for a platform account (a free learner, who
 * has no organisation), in the platform's own log, so every upload link leaves a trace.
 */
async function record(
  sql: Sql,
  {
    tenantId,
    actorId,
    action,
    linkId,
    details,
  }: { tenantId: string | null; actorId: string; action: string; linkId: string; details: Record<string, unknown> },
) {
  const target = `mcp-upload-links/${linkId}`;
  if (tenantId) await withTenant(sql, { tenantId }, (tx) => audit(tx, { tenantId, actorId, action, target, details }));
  else await platformAudit(sql, { actorId, action, target, details });
}

const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");
const invalid = (issues: z.core.$ZodIssue[]) =>
  textResult(
    `Invalid arguments: ${issues.map((i) => `${i.path.join(".") || "(input)"}: ${i.message}`).join("; ")}`,
    true,
  );

/** Runs create_upload_link or finish_upload; null for any other name. */
export async function uploadLinkTool(deps: Deps, user: McpUser, tokenHash: string, name: string, args: unknown) {
  if (name !== "create_upload_link" && name !== "finish_upload") return null;
  if (user.ro) return textResult("This access token may only read; uploading changes data.", true);
  try {
    if (name === "finish_upload") {
      const parsed = FinishUpload.safeParse(args ?? {});
      return parsed.success ? await finishUpload(deps.sql, user, parsed.data.linkId) : invalid(parsed.error.issues);
    }
    const parsed = CreateUploadLink.safeParse(args ?? {});
    return parsed.success ? await createUploadLink(deps, user, tokenHash, parsed.data) : invalid(parsed.error.issues);
  } catch (err) {
    if (err instanceof HttpError)
      return textResult(errorText(err.statusCode, { error: err.code, message: err.message }, err.message), true);
    throw err;
  }
}

/** The file tool and its arguments (without the file), checked as the tool itself would. */
function checkTarget(user: McpUser, input: z.infer<typeof CreateUploadLink>) {
  const tool = TOOLS.get(input.tool);
  const refused = tool && refusal(tool, user);
  if (refused) return { error: textResult(refused, true) };
  if (!tool?.fileBody || !visible(tool, user))
    return {
      error: textResult(`"${input.tool}" is no file tool you may use. File tools: ${uploadable().join(", ")}.`, true),
    };
  const withoutFile = tool.input.omit({ [tool.fileBody.field]: true } as Record<string, true>);
  const parsed = withoutFile.safeParse(input.arguments);
  if (!parsed.success) return { error: invalid(parsed.error.issues) };
  return { tool, args: parsed.data as Record<string, unknown> };
}

async function createUploadLink(
  { sql, redis, config }: Deps,
  user: McpUser,
  tokenHash: string,
  input: z.infer<typeof CreateUploadLink>,
) {
  const target = checkTarget(user, input);
  if ("error" in target) return target.error;
  const { tool, args } = target;
  if (input.size > config.maxUploadBytes)
    return textResult(`The file is larger than this server takes (${config.maxUploadBytes} bytes).`, true);
  await limit(redis, `mcp-upload-link:${user.sub}`, PER_HOUR, 3600);

  const key = `upl_${randomBytes(32).toString("base64url")}`;
  const tenantId = user.kind === "account" || !user.tid ? null : user.tid;
  // Upload links are keys like access tokens: no tenant is known when one is used, so the owner
  // connection reads them by their hash (no row-level security, as for access_tokens).
  const link = await sql.begin(async (tx) => {
    await tx`delete from mcp_upload_links where expires_at < now() - interval '1 day'`;
    const [open] = await tx<{ n: number }[]>`
      select count(*)::int as n from mcp_upload_links where subject_id = ${user.sub} and used_at is null and expires_at > now()
    `;
    if (open!.n >= MAX_OPEN)
      throw new HttpError(
        429,
        "too_many_upload_links",
        `at most ${MAX_OPEN} upload links may be open at once; finish or let one expire`,
      );
    const [row] = await tx<{ id: string; expiresAt: Date }[]>`
      insert into mcp_upload_links (tenant_id, subject_id, token_hash, access_token_id, account_token_id, key_hash, tool, args,
        content_type, size_bytes, sha256, expires_at)
      values (${tenantId}, ${user.sub}, ${tokenHash},
        (select id from access_tokens where token_hash = ${tokenHash}),
        (select id from account_access_tokens where token_hash = ${tokenHash}),
        ${hashKey(key)}, ${tool.name}, ${tx.json(args as never)},
        ${fileContentType(tool, args)}, ${input.size}, ${input.sha256.toLowerCase()}, now() + make_interval(mins => ${LINK_MINUTES}))
      returning id, expires_at
    `;
    return row!;
  });
  await record(sql, {
    tenantId,
    actorId: user.sub,
    action: "mcp.upload_link.created",
    linkId: link.id,
    details: { tool: tool.name, sizeBytes: input.size },
  });
  const url = `${config.cell.apiUrl.replace(/\/+$/, "")}/v1/mcp/uploads/${link.id}`;
  const file = input.path ?? "FILE";
  return textResult({
    linkId: link.id,
    method: "PUT",
    url,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/octet-stream" },
    expiresAt: link.expiresAt.toISOString(),
    sizeBytes: input.size,
    curl: `curl --fail-with-body -T "${file}" -H "Authorization: Bearer ${key}" -H "Content-Type: application/octet-stream" "${url}"`,
    next: `Run the curl command on this computer${input.path ? "" : " with FILE replaced by the file's path"} (in Windows PowerShell write curl.exe), then call finish_upload with the linkId. The address takes only this file, works once and expires at ${link.expiresAt.toISOString()}; keep the key out of chat messages.`,
  });
}

interface LinkRow {
  id: string;
  tenantId: string | null;
  subjectId: string;
  tokenHash: string;
  tool: string;
  args: Record<string, unknown>;
  sizeBytes: string;
  sha256: string;
  expiresAt: Date;
  usedAt: Date | null;
  finishedAt: Date | null;
  status: number | null;
  result: unknown;
}

async function finishUpload(sql: Sql, user: McpUser, linkId: string) {
  const [link] = await sql<LinkRow[]>`select * from mcp_upload_links where id = ${linkId} and subject_id = ${user.sub}`;
  if (!link) return textResult("No upload link of yours has this id (a finished one is gone).", true);
  if (!link.usedAt) {
    if (link.expiresAt.getTime() > Date.now())
      return textResult(
        `Nothing was uploaded yet. Run the curl command; the link works until ${link.expiresAt.toISOString()}.`,
        true,
      );
    await sql`delete from mcp_upload_links where id = ${link.id}`;
    return textResult("The link expired unused. Ask for a new one with create_upload_link.", true);
  }
  if (!link.finishedAt)
    return textResult("The upload is still arriving or being checked; try again in a moment.", true);
  await sql`delete from mcp_upload_links where id = ${link.id}`;
  const status = link.status ?? 500;
  if (status >= 400) return textResult(errorText(status, link.result, JSON.stringify(link.result)), true);
  return textResult(link.result ?? { ok: true });
}

class TooLarge extends Error {}

/** Writes the body to a file, counting and hashing it; stops as soon as it is longer than `max`. */
async function saveAndHash(body: Readable, file: string, max: number) {
  const hash = createHash("sha256");
  let bytes = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      if (bytes > max) return done(new TooLarge());
      hash.update(chunk);
      done(null, chunk);
    },
  });
  await pipeline(body, counter, createWriteStream(file));
  return { bytes, sha256: hash.digest("hex") };
}

type Outcome = { status: number; body: unknown };
const fail = (status: number, error: string, message: string): Outcome => ({ status, body: { error, message } });

/** The answer kept for finish_upload: the route's JSON, shortened when it is very long. */
function keptAnswer(body: unknown) {
  const text = JSON.stringify(body ?? { ok: true });
  return text.length > MAX_RESULT ? { ok: true, note: "the answer was too long to keep" } : body;
}

/** Checks the uploaded file against the link and runs the link's tool as the person, as they are now. */
async function useLink({ app, sql, config }: Deps, link: LinkRow, body: Readable, declared: number): Promise<Outcome> {
  const size = Number(link.sizeBytes);
  if (declared !== size)
    return fail(400, "upload_mismatch", `the link is for a file of ${size} bytes; ${declared} were announced`);
  const dir = await mkdtemp(join(tmpdir(), "academy-mcp-upload-"));
  try {
    const file = join(dir, "file");
    let got: { bytes: number; sha256: string };
    try {
      got = await saveAndHash(body, file, size);
    } catch (err) {
      if (err instanceof TooLarge) return fail(413, "upload_mismatch", `the link is for a file of ${size} bytes`);
      throw err;
    }
    if (got.bytes !== size || got.sha256 !== link.sha256)
      return fail(400, "upload_mismatch", "the file is not the one the link was made for (size or SHA-256)");
    // The token that asked for the link must still work, with the person's roles as they are now.
    const user = await resolveTokenHash(sql, link.tokenHash, config.cell.id);
    if (!user || user.sub !== link.subjectId)
      return fail(401, "token_revoked", "the access token that asked for this link no longer works");
    const tool = TOOLS.get(link.tool) as ToolSpec | undefined;
    const refused = tool && refusal(tool, user);
    if (!tool?.fileBody || refused || !visible(tool, user))
      return fail(403, "forbidden", refused ?? "you may no longer use this tool");
    const request = toolRequest(tool, link.args, { body: createReadStream(file), size });
    const res = await runRequest(app, user, tool, request);
    await record(sql, {
      tenantId: link.tenantId,
      actorId: user.sub,
      action: "mcp.upload_link.used",
      linkId: link.id,
      details: { tool: tool.name, sizeBytes: size, status: res.statusCode },
    });
    const type = String(res.headers["content-type"] ?? "");
    return { status: res.statusCode, body: type.includes("json") ? answerBody(res) : { ok: res.statusCode < 400 } };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const Params = z.object({ id: z.uuid() });
const isStream = (body: unknown): body is Readable => Boolean(body) && typeof (body as Readable).pipe === "function";

/** PUT /v1/mcp/uploads/:id: the upload itself, with the link's key as its only credential. */
async function receive(deps: Deps, req: FastifyRequest) {
  const { sql, redis } = deps;
  await limit(redis, `mcp-upload:${req.ip}`, UPLOADS_PER_MINUTE, 60);
  const key = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1];
  if (!key || !KEY.test(key))
    throw new HttpError(
      401,
      "unauthenticated",
      "send the upload link's key as a Bearer token (see create_upload_link)",
    );
  const id = Params.safeParse(req.params);
  // One use: the first request that brings the key takes the link, whatever happens afterwards.
  const [link] = id.success
    ? await sql<LinkRow[]>`
        update mcp_upload_links set used_at = now()
        where id = ${id.data.id} and key_hash = ${hashKey(key)} and used_at is null and expires_at > now()
        returning *
      `
    : [];
  if (!link)
    throw new HttpError(404, "upload_link_invalid", "this upload link is unknown, used or expired; ask for a new one");
  let outcome: Outcome;
  try {
    const declared = Number(req.headers["content-length"] ?? link.sizeBytes);
    outcome = await useLink(deps, link, isStream(req.body) ? req.body : req.raw, declared);
  } catch (err) {
    await sql`update mcp_upload_links set finished_at = now(), status = 500, result = ${sql.json({ error: "internal", message: "the upload failed on the server" })} where id = ${link.id}`;
    throw err;
  }
  await sql`
    update mcp_upload_links set finished_at = now(), status = ${outcome.status}, result = ${sql.json(keptAnswer(outcome.body) as never)}
    where id = ${link.id}
  `;
  return outcome;
}

export async function uploadRoutes(app: FastifyInstance, deps: Omit<Deps, "app">) {
  await app.register(async (scope) => {
    // The body is the file itself, whatever type it says it is; it is read as a stream.
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser("*", (_req, payload, done) => done(null, payload));
    scope.put("/v1/mcp/uploads/:id", { bodyLimit: deps.config.maxUploadBytes }, async (req, reply) => {
      const outcome = await receive({ ...deps, app }, req);
      return reply.status(outcome.status).send(outcome.body);
    });
  });
}
