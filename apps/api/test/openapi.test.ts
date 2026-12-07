import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { webhookEventTypes } from "@academy/contracts";
import { createTestApp, signedInGet, type TestContext } from "./helpers.js";
import { integrationOperations } from "../src/openapi.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

describe("OpenAPI description", () => {
  it("describes the integration routes with the bodies the API validates, and every webhook event", async () => {
    const res = await signedInGet(ctx, "/v1/openapi.json");
    expect(res.statusCode).toBe(200);
    const doc = res.json();
    expect(doc.openapi).toMatch(/^3\.1\./);
    const create = doc.paths["/v1/admin/webhooks"].post;
    expect(create.requestBody.content["application/json"].schema.properties).toHaveProperty("events");
    expect(create.responses).toHaveProperty("201");
    expect(doc.paths["/v1/teams/{id}/requirements"].post.parameters).toEqual([
      expect.objectContaining({ name: "id", in: "path" }),
    ]);
    expect(
      doc.paths["/v1/teams/{id}/requirements"].post.requestBody.content["application/json"].schema.required,
    ).toContain("courseId");
    expect(Object.keys(doc.webhooks).sort()).toEqual([...webhookEventTypes].sort());
    // Every described route exists (an unknown one would answer 404 before authentication).
    for (const { path, method } of integrationOperations) {
      expect(doc.paths[path]?.[method]).toBeDefined();
      const url = path.replace(/\{\w+\}/g, "00000000-0000-4000-8000-000000000000");
      const r = await ctx.app.inject({ method: method.toUpperCase() as "GET", url });
      expect([401, 403], `${method} ${path}`).toContain(r.statusCode);
    }
  });

  it("gives every route of the automation API (v1) its scope and a checked example, in a document of its own", async () => {
    const doc = (await signedInGet(ctx, "/v1/integration-api/openapi.json")).json() as {
      info: { description: string };
      paths: Record<
        string,
        Record<
          string,
          {
            security?: { machine?: string[] }[];
            requestBody?: { content: Record<string, { example?: unknown }> };
            responses: Record<string, { content?: Record<string, { example?: unknown }> }>;
          }
        >
      >;
    };
    expect(doc.info.description).toMatch(/only ever added/);
    const own = Object.entries(doc.paths).filter(
      ([path]) =>
        (path.startsWith("/v1/integration-api/") &&
          !["/v1/integration-api/openapi.json", "/v1/integration-api/docs"].includes(path)) ||
        path === "/v1/integration-oauth/token",
    );
    expect(own.reduce((n, [, methods]) => n + Object.keys(methods).length, 0)).toBeGreaterThanOrEqual(35);
    for (const [path, methods] of own)
      for (const [method, op] of Object.entries(methods)) {
        const answer = Object.entries(op.responses).find(([code]) => code !== "default")![1];
        expect(Object.values(answer.content ?? {})[0]?.example, `${method} ${path}`).toBeDefined();
        if (op.requestBody)
          expect(Object.values(op.requestBody.content)[0]?.example, `${method} ${path} request`).toBeDefined();
        if (path !== "/v1/integration-oauth/token")
          expect(
            op.security?.some((s) => s.machine?.length),
            `${method} ${path} scope`,
          ).toBe(true);
      }
    // Portal routes are not part of the automation contract.
    expect(doc.paths["/v1/courses/{id}"]).toBeUndefined();
    const page = await signedInGet(ctx, "/v1/integration-api/docs");
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("PUT /v1/integration-api/people");
    expect(page.body).toContain("Idempotency-Key");
  });

  it("is the reference the docs site shows (docs/integrations/openapi-v1.json; UPDATE_OPENAPI_DOC=1 writes it)", async () => {
    const doc = (await signedInGet(ctx, "/v1/integration-api/openapi.json")).json() as {
      servers: { url: string }[];
      paths: object;
      webhooks: object;
      components: { schemas: Record<string, unknown> };
    };
    // Only the shared schemas the automation API uses: the others change with the portal, not with this contract.
    const all = doc.components.schemas;
    const used = new Set<string>();
    const walk = (o: unknown): void => {
      if (!o || typeof o !== "object") return;
      for (const [k, v] of Object.entries(o)) {
        const name = k === "$ref" && typeof v === "string" ? /^#\/components\/schemas\/(.+)$/.exec(v)?.[1] : undefined;
        if (name && !used.has(name)) {
          used.add(name);
          walk(all[name]);
        } else walk(v);
      }
    };
    walk(doc.paths);
    walk(doc.webhooks);
    doc.components.schemas = Object.fromEntries(Object.entries(all).filter(([name]) => used.has(name)));
    // The test server's address becomes an example one, so the file is the same everywhere.
    const text = JSON.stringify(doc, null, 2).split(doc.servers[0]!.url).join("https://api.academy.example.com") + "\n";
    const file = fileURLToPath(new URL("../../../docs/integrations/openapi-v1.json", import.meta.url));
    if (process.env.UPDATE_OPENAPI_DOC) writeFileSync(file, text);
    expect(readFileSync(file, "utf8").replace(/\r\n/g, "\n"), "regenerate with UPDATE_OPENAPI_DOC=1").toBe(text);
  });
});
