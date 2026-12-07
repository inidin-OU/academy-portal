/**
 * The learning-package runtime routes (cmi5, xAPI, H5P): the hooks and preflight answers of the module, the
 * completion check, and the parts registered in order: import, launch, LRS statements, LRS state, package content.
 */
import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import { CMI5_CATEGORY, SESSION_EXT } from "../../interop/cmi5.js";
import type { ObjectStore } from "../../storage/store.js";
import { complete } from "../learning/routes.js";
import { packageContentRoutes } from "./content.js";
import { registerPackageImport } from "./runtime-import.js";
import { registerLaunch } from "./runtime-launch.js";
import { actorOf, satisfied, type CompletionInput, type RuntimeDeps } from "./runtime-shared.js";
import { registerStateRoutes } from "./runtime-state.js";
import { registerStatementRoutes } from "./runtime-xapi.js";

export { activity, fileKey } from "./runtime-shared.js";

/**
 * Records cmi5 "satisfied" for every block and the course a registration now meets, then completes the registration
 * and the lesson once every unit is satisfied.
 */
async function checkCompletion(config: Config, { tx, tenantId, r, p, user, ctx, session }: CompletionInput) {
  if (p.manifest.kind === "cmi5") {
    for (const group of [
      ...(p.manifest.blocks ?? []),
      { id: p.manifest.courseId, unitIds: p.manifest.units.map((u) => u.id) },
    ]) {
      if (
        !group.unitIds.every((id) =>
          satisfied(
            p.manifest.units.find((u) => u.id === id)!,
            r.progress[id],
          ),
        )
      )
        continue;
      const objectId = "urn:academy:group:" + p.id + ":" + createHash("sha256").update(group.id).digest("hex");
      const [prior] = await tx`select ps.id from package_statements ps join package_sessions s on s.id=ps.session_id
      where s.registration_id=${r.id} and ps.statement->'object'->>'id'=${objectId} and ps.statement->'verb'->>'id'='https://w3id.org/xapi/adl/verbs/satisfied' limit 1`;
      if (prior) continue;
      const record = {
        id: randomUUID(),
        actor: actorOf(config, tenantId, r.userId, p.id),
        verb: { id: "https://w3id.org/xapi/adl/verbs/satisfied" },
        object: { objectType: "Activity", id: objectId },
        context: {
          registration: r.id,
          extensions: { [SESSION_EXT]: session.id },
          contextActivities: { category: [{ id: CMI5_CATEGORY }], grouping: [{ id: group.id }] },
        },
        timestamp: new Date().toISOString(),
      };
      await tx`insert into package_statements(id,tenant_id,session_id,statement) values(${record.id},${tenantId},${session.id},${tx.json(record as never)})`;
    }
  }
  if (!r.completedAt && p.manifest.units.every((u) => satisfied(u, r.progress[u.id]))) {
    await tx`update package_registrations set completed_at=now() where id=${r.id}`;
    r.completedAt = new Date();
    await complete(tx, user, ctx);
    await audit(tx, {
      tenantId,
      actorId: user.sub,
      action: "learning_package.completed",
      target: "learning_object:" + p.learningObjectId,
      details: { packageId: p.id, registrationId: r.id },
    });
  }
}

/**
 * Registers the package runtime. The hooks come first so they cover every route here; the import and state routes
 * are their own scopes for their body parsers, and the parts register in this order.
 */
export async function learningPackageRoutes(
  app: FastifyInstance,
  { sql, redis, store, config }: { sql: Sql; redis: Redis; store: ObjectStore; config: Config },
) {
  const base = config.cell.apiUrl + "/v1/learning-standards",
    endpoint = base + "/xapi/";
  const deps: RuntimeDeps = {
    sql,
    redis,
    store,
    config,
    base,
    endpoint,
    checkCompletion: (input) => checkCompletion(config, input),
  };
  app.addHook("onRoute", (route) => {
    if (route.url.includes("/fetch/") || route.url.startsWith("/scorm/standards/")) route.logLevel = "silent";
  });
  app.addHook("onRequest", async (_req, reply) => {
    reply.header("cache-control", "no-store");
  });
  // Credentials are scoped capabilities, never portal cookies. Opaque sandbox origins need CORS.
  app.addHook("onSend", async (req, reply, payload) => {
    if (req.url.startsWith("/v1/learning-standards/xapi/") || req.url.startsWith("/v1/learning-standards/fetch/")) {
      reply.header("access-control-allow-origin", "*");
      reply.removeHeader("access-control-allow-credentials");
      reply.header(
        "access-control-expose-headers",
        "ETag, Last-Modified, X-Experience-API-Version, X-Experience-API-Consistent-Through",
      );
      reply.header("x-experience-api-version", "1.0.3");
    }
    return payload;
  });
  for (const path of ["/v1/learning-standards/xapi/*", "/v1/learning-standards/fetch/:ticket"]) {
    app.options(path, async (_req, reply) =>
      reply
        .headers({
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
          "access-control-allow-headers": "Authorization,Content-Type,X-Experience-API-Version,If-Match,If-None-Match",
        })
        .code(204)
        .send(),
    );
  }
  await registerPackageImport(app, deps);
  registerLaunch(app, deps);
  registerStatementRoutes(app, deps);
  await registerStateRoutes(app, deps);
  await app.register(packageContentRoutes, { sql, store, config, redis });
}
