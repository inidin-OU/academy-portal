/**
 * The OpenAPI 3.1 documents of the API: every route as the onRoute hook sees it (each operation built in
 * openapi-operation.ts), the automation API (v1) alone, and their readable reference pages, signed in only.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteOptions } from "fastify";
import { z } from "zod";
import { integrationScopes, webhookEventTypes } from "@academy/contracts";
import { exampleOrganisation } from "./examples.js";
import { describeOperation, schemaRegistry, type Contract, type SchemaOf } from "./openapi-operation.js";

declare module "fastify" {
  interface FastifyContextConfig {
    integrationContract?: Contract;
  }
}
/** Route options that give a route its versioned integration contract in the OpenAPI document. */
export function documented(summary: string, contract: Omit<Contract, "summary"> = {}) {
  return { config: { integrationContract: { summary, ...contract } } };
}
const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** The promise for v1: written here once, shown in the document and on the reference page. */
const VERSIONING =
  "Version 1 of the automation API stays compatible: routes, fields, scopes and webhook event types are only ever added. A field is never removed or renamed, and never changes its meaning or type; an error code stays what it is. A change that would break this comes as a new version (/v2) beside v1, announced at least 12 months before v1 ends. Clients must ignore fields and event types they do not know.";
const ErrorSchema = {
  type: "object",
  properties: {
    error: { type: "string", description: "Stable code, e.g. insufficient_scope, not_found, validation_failed" },
    message: { type: "string" },
  },
  required: ["error"],
};
const WebhookEvent = z.object({
  specversion: z.literal("1.0"),
  id: z.uuid(),
  type: z.enum([...webhookEventTypes, "webhook.test"]),
  source: z.literal("academy"),
  subject: z.string(),
  time: z.iso.datetime(),
  datacontenttype: z.literal("application/json"),
  organisationid: z.uuid(),
  data: z.record(z.string(), z.unknown()),
});

/** The operations by path and method, as the routes are registered. */
type Paths = Record<string, Record<string, unknown>>;

/** Adds every concrete route (not wildcards, not HEAD or OPTIONS) to `paths` as it is registered. */
function describeRoutes(app: FastifyInstance, schema: SchemaOf, paths: Paths) {
  app.addHook("onRoute", (route: RouteOptions) => {
    if (route.url === "*" || route.url.includes("*")) return;
    const path = route.url.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
    for (const m of Array.isArray(route.method) ? route.method : [route.method]) {
      const method = m.toLowerCase();
      if (method === "head" || method === "options") continue;
      const operation = describeOperation(schema, route, path, m);
      (paths[path] ??= {})[method] = operation;
    }
  });
}

/** The documents' builders: both read the operations and schemas registered so far, each time they are asked. */
function documentsOf(apiUrl: string, { schema, schemas }: ReturnType<typeof schemaRegistry>, paths: Paths) {
  const webhookExample = (type: string) => ({
    specversion: "1.0",
    id: "5d1c2a10-0000-4000-8000-000000000999",
    type,
    source: "academy",
    subject: "people/6f1c2a10-0000-4000-8000-0000000000a1",
    time: "2026-11-03T08:00:00.000Z",
    datacontenttype: "application/json",
    organisationid: exampleOrganisation,
    data: { personId: "6f1c2a10-0000-4000-8000-0000000000a1" },
  });
  const webhooks = () =>
    Object.fromEntries(
      webhookEventTypes.map((type) => [
        type,
        {
          post: {
            summary: type,
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/WebhookEventV1" },
                  example: webhookExample(type),
                },
              },
            },
            responses: { "2XX": { description: "Received" } },
          },
        },
      ]),
    );
  const components = () => ({
    schemas: { WebhookEventV1: schema(WebhookEvent), ErrorV1: ErrorSchema, ...schemas },
    securitySchemes: {
      session: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      personalToken: {
        type: "http",
        scheme: "bearer",
        description: "Personal token of a current organisation administrator on integration routes.",
      },
      machine: {
        type: "oauth2",
        flows: {
          clientCredentials: {
            tokenUrl: apiUrl + "/v1/integration-oauth/token",
            scopes: Object.fromEntries(integrationScopes.map((s) => [s, s])),
          },
        },
      },
    },
  });
  /** The versioned automation contract alone: the routes a machine client may call, with examples. */
  const integrationDocument = () => ({
    openapi: "3.1.1",
    info: { title: "Academy automation API", version: "1.0.0", description: VERSIONING },
    servers: [{ url: apiUrl }],
    paths: Object.fromEntries(
      Object.entries(paths).flatMap(([path, methods]) => {
        const kept = Object.fromEntries(
          Object.entries(methods).filter(([, op]) => (op as { tags: string[] }).tags.includes("Integrations")),
        );
        return Object.keys(kept).length ? [[path, kept]] : [];
      }),
    ),
    webhooks: webhooks(),
    components: components(),
  });
  const document = () => ({
    openapi: "3.1.1",
    info: {
      title: "Academy API",
      version: "1.0.0",
      description:
        "Integration contracts and the HTTP API route inventory (excluding wildcard content routes). Machine credentials are restricted to explicitly scoped integration routes; existing portal routes keep their session permissions.",
    },
    servers: [{ url: apiUrl }],
    paths,
    webhooks: webhooks(),
    components: components(),
  });
  return { integrationDocument, document };
}

/** The readable reference of the automation API (v1): each route with its scope and examples. */
function integrationPage(doc: ReturnType<ReturnType<typeof documentsOf>["integrationDocument"]>, reply: FastifyReply) {
  const block = (title: string, value: unknown) =>
    value === undefined
      ? ""
      : "<p><b>" + escape(title) + "</b></p><pre>" + escape(JSON.stringify(value, null, 2)) + "</pre>";
  const rows = Object.entries(doc.paths)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, raw]) => {
        const op = raw as {
          summary: string;
          security?: { machine?: string[] }[];
          requestBody?: { content: Record<string, { example?: unknown }> };
          responses: Record<string, { content?: Record<string, { example?: unknown }> }>;
        };
        const scopes = (op.security ?? []).flatMap((s) => s.machine ?? []);
        const ok = Object.entries(op.responses).find(([code]) => code !== "default");
        return (
          "<section><h3><code>" +
          escape(method.toUpperCase()) +
          " " +
          escape(path) +
          "</code></h3><p>" +
          escape(op.summary) +
          (scopes.length ? " &middot; scope <code>" + escape(scopes.join(" ")) + "</code>" : "") +
          "</p>" +
          block("Request", Object.values(op.requestBody?.content ?? {})[0]?.example) +
          block("Answer " + (ok?.[0] ?? ""), Object.values(ok?.[1].content ?? {})[0]?.example) +
          "</section>"
        );
      }),
    )
    .join("");
  return reply
    .type("text/html; charset=utf-8")
    .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'")
    .send(
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Academy automation API</title><style>body{font:16px system-ui;max-width:1000px;margin:2rem auto;padding:1rem;line-height:1.5}section{border-bottom:1px solid #ddd;padding:.5rem 0}pre{background:#f6f6f6;padding:.6rem;white-space:pre-wrap;overflow-wrap:anywhere}h3{font-size:1rem}</style>' +
        '<h1>Academy automation API v1</h1><p><a href="/v1/integration-api/openapi.json">OpenAPI 3.1 JSON</a> &middot; <a href="/v1/api-docs">All API routes</a></p><h2>Versioning</h2><p>' +
        escape(VERSIONING) +
        "</p>" +
        "<h2>Retries</h2><p>Send an <code>Idempotency-Key</code> header (1 to 255 visible characters) with every write. A retry with the same key and request returns the first answer with <code>idempotent-replayed: true</code>; keys are kept for 24 hours.</p>" +
        "<h2>Errors</h2><p>Every error answers JSON with <code>error</code> (a stable code) and <code>message</code> (for people).</p><h2>Routes</h2>" +
        rows +
        "</html>",
    );
}

/** The readable reference of every route: each operation as JSON. */
function apiDocsPage(paths: Paths, reply: FastifyReply) {
  const rows = Object.entries(paths)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([path, methods]) =>
      Object.entries(methods).map(
        ([method, operation]) =>
          "<details><summary><b>" +
          escape(method.toUpperCase()) +
          "</b> " +
          escape(path) +
          "</summary><pre>" +
          escape(JSON.stringify(operation, null, 2)) +
          "</pre></details>",
      ),
    )
    .join("");
  return reply
    .type("text/html; charset=utf-8")
    .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'")
    .send(
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Academy API</title><style>body{font:16px system-ui;max-width:1100px;margin:2rem auto;padding:1rem}details{padding:.6rem;border-bottom:1px solid #ddd}pre{white-space:pre-wrap;overflow-wrap:anywhere}summary{cursor:pointer}</style><h1>Academy API</h1><p><a href="/v1/openapi.json">OpenAPI 3.1 JSON</a></p><h2>Machine access</h2><p>Create a client in Administration → Integrations. POST grant_type=client_credentials to /v1/integration-oauth/token with HTTP Basic client credentials. Tokens expire after 15 minutes; revocation takes effect immediately. Grant only the scopes needed. Machine tokens work only on documented integration routes.</p><h2>Webhooks v1</h2><p>Verify webhook-signature using HMAC-SHA256 over webhook-id + &quot;.&quot; + webhook-timestamp + &quot;.&quot; + the unchanged UTF-8 body. Decode the base64 secret after removing whsec_. The signature is v1, followed by base64. Check the timestamp (five-minute tolerance), compare in constant time, and deduplicate by event id. Retries and manual replay keep the event id and body. A test sends webhook.test. HTTPS only; no redirects. History is retained for 35 days.</p><h2>Routes</h2>' +
        rows +
        "</html>",
    );
}

/** Installed before registration: every concrete HTTP API route appears, even routes without a
 * typed public contract. Existing MCP contracts supply known request schemas. Portal
 * routes retain their existing session/role rules; a machine token never gains them.
 */
export function installOpenApi(app: FastifyInstance, apiUrl: string) {
  const registry = schemaRegistry();
  const paths: Paths = {};
  describeRoutes(app, registry.schema, paths);
  const { integrationDocument, document } = documentsOf(apiUrl, registry, paths);
  // Signed in only, like every portal route (ADR 0337); the public reference is the docs site's.
  // Looked up per request: the sign-in is installed after this.
  const signedIn = (req: FastifyRequest, reply: FastifyReply) => app.authenticateAccount(req, reply);
  app.get(
    "/v1/openapi.json",
    { ...documented("OpenAPI 3.1 document", { security: [{ session: [] }] }), preHandler: [signedIn] },
    async () => document(),
  );
  app.get(
    "/v1/integration-api/openapi.json",
    {
      ...documented("OpenAPI 3.1 document of the automation API (v1) alone", { security: [{ session: [] }] }),
      preHandler: [signedIn],
    },
    async () => integrationDocument(),
  );
  app.get(
    "/v1/integration-api/docs",
    {
      ...documented("Readable reference of the automation API (v1)", { security: [{ session: [] }] }),
      preHandler: [signedIn],
    },
    async (_req, reply) => integrationPage(integrationDocument(), reply),
  );
  app.get(
    "/v1/api-docs",
    { ...documented("Readable API reference", { security: [{ session: [] }] }), preHandler: [signedIn] },
    async (_req, reply) => apiDocsPage(paths, reply),
  );
  return document;
}
