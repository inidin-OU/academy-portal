/**
 * The package import: a teacher uploads a cmi5, xAPI or H5P archive to an external lesson. It is its own
 * Fastify scope, so the ZIP body parser stays on this one route.
 */
import { declaredAi, packageHoldsAiMedia } from "../../media/uploads.js";
import { scanPackage } from "../../security/upload-scan.js";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { unzip, ZipError } from "../../interop/zip.js";
import { author, externalContext } from "./access.js";
import { readPackage, PackageError } from "./packages.js";
import { Id, fileKey, invalid, type RuntimeDeps } from "./runtime-shared.js";
import { ignoreDeleteFailure } from "../../logging/ignored.js";

/** Registers the import scope with its archive parser and the upload route. */
export async function registerPackageImport(app: FastifyInstance, { sql, store, config }: RuntimeDeps) {
  const teachers = { preHandler: [app.authenticate, requirePermission("teach")] };
  await app.register(async (scope) => {
    scope.addContentTypeParser(
      ["application/zip", "application/octet-stream"],
      { parseAs: "buffer", bodyLimit: 300 * 1024 * 1024 },
      (_req, body, done) => done(null, body),
    );
    scope.post(
      "/v1/learning-objects/:id/external/package",
      { ...teachers, bodyLimit: 300 * 1024 * 1024 },
      async (req, reply) => {
        if (!config.scorm.contentUrl) throw new HttpError(409, "scorm_unavailable", "content server is not configured");
        const { id } = Id.parse(req.params),
          packageId = randomUUID();
        // Authorize before expanding an untrusted archive.
        await withTenant(sql, { tenantId: req.user.tid }, async (tx) =>
          externalContext(tx, await author(tx, req.user), id),
        );
        if (!Buffer.isBuffer(req.body)) throw invalid("send a ZIP or H5P archive");
        let files, manifest;
        try {
          files = unzip(req.body, { maxEntries: 10000, maxBytes: 500 * 1024 * 1024, maxEntryBytes: 200 * 1024 * 1024 });
          manifest = readPackage(files, packageId);
        } catch (e) {
          if (e instanceof ZipError || e instanceof PackageError || e instanceof z.ZodError)
            throw new HttpError(400, "standard_package", e.message);
          throw e;
        }
        // Every file in it scanned before any is kept (ADR 0407).
        await scanPackage(req.body, files, "learning package");
        // Made with AI? What the importer says, and what the media inside carry (ADR 0320).
        const check = declaredAi(req.headers)
          ? { ai: true, complete: true }
          : await packageHoldsAiMedia(config, files, req.log);
        const ai = check.ai,
          unchecked = !check.complete;
        try {
          for (const f of files) await store.put(fileKey(req.user.tid, packageId, f.name), f.data);
          await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
            await tx`select id from tenants where id=${req.user.tid} for no key update`;
            const u = await author(tx, req.user),
              ctx = await externalContext(tx, u, id);
            await tx`insert into learning_packages(id,tenant_id,learning_object_id,manifest,file_count,bytes,ai_generated) values(${packageId},${u.tid},${id},${tx.json(manifest as never)},${files.length},${files.reduce((s, f) => s + f.data.length, 0)},${ai})`;
            await tx`update learning_objects set content=${tx.json({ kind: manifest.kind, packageId, title: manifest.title, units: manifest.units.map((u) => ({ id: u.id, title: u.title })), ...(ai ? { aiGenerated: true } : {}), ...(unchecked ? { aiCheckIncomplete: true } : {}) })} where id=${id}`;
            await appendEvent(tx, u.tid, "course.updated", { courseId: ctx.courseId }, `courses/${ctx.courseId}`);
            await audit(tx, {
              tenantId: u.tid,
              actorId: u.sub,
              action: "learning_package.imported",
              target: "learning_object:" + id,
              details: { packageId, kind: manifest.kind, files: files.length },
            });
          });
        } catch (e) {
          await store.deletePrefix("learning-packages/" + req.user.tid + "/" + packageId).catch(ignoreDeleteFailure);
          throw e;
        }
        return reply
          .code(201)
          .send({ package: { id: packageId, ...manifest, ...(unchecked ? { aiCheckIncomplete: true } : {}) } });
      },
    );
  });
}
