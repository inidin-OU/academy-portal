import type { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { can, type Claims } from "../../auth/plugin.js";
import type { ToolSpec } from "./tools.js";
import { routeKey } from "./coverage.js";
import { scopeOfTool, scopesAllow } from "./scopes.js";
import { accountRoutes } from "./route-registry.js";

/**
 * Running a tool as its REST route (ADR 0175): the request a tool's input stands for, the short
 * session it runs with, and what the route's answer becomes. The MCP endpoint and the upload links
 * for large files (ADR 0504) both run tools this way, so the same route checks apply to both.
 */

/** The token's owner. */
export type McpUser = Claims;

export const reads = (tool: ToolSpec) => tool.method === "GET" || Boolean(tool.local);

/**
 * May this person use the tool at all: their roles allow it (a platform account: its route takes
 * sessions without an organisation), a read-only token only reads, and an agent allowed only some
 * scopes (ADR 0341) sees only their tools.
 */
export const visible = (tool: ToolSpec, user: McpUser) =>
  (!user.ro || reads(tool)) &&
  scopesAllow(user.scp, scopeOfTool(tool)) &&
  (user.kind === "account"
    ? Boolean(tool.local) || accountRoutes.has(routeKey(tool.method, tool.path))
    : (typeof tool.permission === "string" ? [tool.permission] : tool.permission).some((permission) =>
        can(user, permission),
      ));

/** Why a token may not run the tool although it exists: read-only, or a scope not allowed. */
export function refusal(tool: ToolSpec, user: McpUser): string | null {
  if (user.ro && !reads(tool))
    return "This connection may only read (a read-only token, or the organisation allows agents only to read); this tool changes data.";
  if (!scopesAllow(user.scp, scopeOfTool(tool)))
    return `This connection wasn't allowed "${scopeOfTool(tool)}", which this tool needs. Connect the agent again and allow it.`;
  return null;
}

const MAX_TEXT = 200_000;

export const textResult = (value: unknown, isError = false) => {
  let text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  if (text.length > MAX_TEXT)
    text = `${text.slice(0, MAX_TEXT)}\n… (truncated: the result was ${text.length} characters)`;
  return {
    content: [{ type: "text", text }],
    ...(!isError && value && typeof value === "object" && !Array.isArray(value) ? { structuredContent: value } : {}),
    ...(isError ? { isError: true } : {}),
  };
};

/** Files up to this size come back inside the tool result; larger ones are downloaded in the portal. */
export const MAX_FILE = 4 * 1024 * 1024;

/** A file the route answered with, as an embedded MCP resource: text as text, anything else as Base64. */
function fileResult(url: string, type: string, bytes: Buffer) {
  const mimeType = type.split(";")[0]!.trim() || "application/octet-stream";
  if (bytes.length > MAX_FILE) {
    return textResult(
      `The file is ${Math.ceil(bytes.length / 1024 / 1024)} MB; files over ${MAX_FILE / 1024 / 1024} MB are downloaded in the portal.`,
      true,
    );
  }
  const text = /^text\/|\/(csv|calendar|xml|markdown)$/.test(mimeType);
  return {
    content: [
      {
        type: "resource",
        resource: {
          uri: `academy:${url}`,
          mimeType,
          ...(text ? { text: bytes.toString("utf8") } : { blob: bytes.toString("base64") }),
        },
      },
    ],
  };
}

export interface ToolRequest {
  url: string;
  headers: Record<string, string>;
  payload?: string | Buffer | Readable;
  contentType?: string;
}

/** The file of a file tool when it comes as a stream (an upload link) instead of Base64 in the input. */
export interface StreamedFile {
  body: Readable;
  size: number;
}

/** The content type a file tool sends its file with: fixed by the tool, or one of its input fields. */
export const fileContentType = (tool: ToolSpec, input: Record<string, unknown>) =>
  tool.fileBody?.contentType ??
  String(input[tool.fileBody?.contentTypeField ?? "contentType"] ?? "application/octet-stream");

/** The REST request a tool's validated input stands for. */
export function toolRequest(tool: ToolSpec, data: Record<string, unknown>, file?: StreamedFile): ToolRequest {
  const input = { ...data };
  delete input.confirm;
  const path = tool.path.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = input[key];
    delete input[key];
    return encodeURIComponent(String(value));
  });
  const query = new URLSearchParams();
  for (const key of tool.query ?? []) {
    if (input[key] !== undefined) query.set(key, String(input[key]));
    delete input[key];
  }
  const url = query.size ? `${path}?${query}` : path;

  const headers: Record<string, string> = {};
  for (const [header, key] of Object.entries(tool.headers ?? {})) {
    if (input[key] !== undefined) headers[header] = String(input[key]);
    delete input[key];
  }
  if (tool.fileBody) {
    const contentType = fileContentType(tool, input);
    if (file) {
      // A streamed file says its length, as a browser's upload does: routes reject a declared oversize body early.
      headers["content-length"] = String(file.size);
      if (tool.fileBody.sizeHeader) headers[tool.fileBody.sizeHeader] = String(file.size);
      return { url, headers, payload: file.body, contentType };
    }
    // A file travels as Base64 in the tool's input and reaches the route as its raw bytes.
    const payload = Buffer.from(String(input[tool.fileBody.field]), "base64");
    if (tool.fileBody.sizeHeader) headers[tool.fileBody.sizeHeader] = String(payload.length);
    return { url, headers, payload, contentType };
  }
  if (tool.rawBody)
    return { url, headers, payload: String(input[tool.rawBody.field]), contentType: tool.rawBody.contentType };
  if (tool.method !== "GET") {
    const body = { ...input, ...tool.fixedBody };
    if (tool.method !== "DELETE" || Object.keys(body).length)
      return { url, headers, payload: JSON.stringify(body), contentType: "application/json" };
  }
  return { url, headers };
}

/** Runs the request as the person, with a short-lived session carrying their current roles. */
export async function runRequest(app: FastifyInstance, user: McpUser, tool: ToolSpec, request: ToolRequest) {
  const jwt = app.jwt.sign(
    {
      sub: user.sub,
      tid: user.tid,
      roles: user.roles,
      name: user.name,
      email: user.email,
      cid: user.cid,
      via: "access_token",
      ...(user.kind ? { kind: user.kind } : {}),
      ...(user.acc ? { acc: user.acc } : {}),
      ...(user.ro ? { ro: true } : {}),
      ...(user.scp ? { scp: user.scp } : {}),
      ...(user.oc ? { oc: user.oc } : {}),
      ...(user.dev ? { dev: user.dev } : {}),
    },
    { expiresIn: "5m" },
  );
  return app.inject({
    method: tool.method,
    url: request.url,
    headers: {
      ...request.headers,
      authorization: `Bearer ${jwt}`,
      ...(request.contentType ? { "content-type": request.contentType } : {}),
    },
    ...(request.payload !== undefined ? { payload: request.payload } : {}),
  });
}

type Answer = Awaited<ReturnType<typeof runRequest>>;

/** The route's answer as parsed JSON (or its text), and whether it is an error. */
export function answerBody(res: Answer): unknown {
  if (!res.body) return { ok: true };
  try {
    return JSON.parse(res.body) as unknown;
  } catch {
    return res.body;
  }
}

/** The error text a tool call shows for a route's refusal. */
export function errorText(statusCode: number, body: unknown, raw: string) {
  const err = body as { error?: string; message?: string } | null;
  return `Error ${statusCode}${err?.error ? ` (${err.error})` : ""}: ${err?.message ?? raw}`;
}

/** The route's answer as a tool result: a file as an embedded resource, JSON as text and structured content. */
export function toolResult(url: string, res: Answer) {
  const type = String(res.headers["content-type"] ?? "");
  if (res.statusCode < 400 && res.rawPayload.length && !type.includes("json"))
    return fileResult(url, type, res.rawPayload);
  const body = answerBody(res);
  if (res.statusCode >= 400) return textResult(errorText(res.statusCode, body, res.body), true);
  return textResult(body ?? { ok: true });
}
