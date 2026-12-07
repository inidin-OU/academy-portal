import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { ModelCatalogKeysResponse, ModelCatalogResponse } from "@academy/contracts";
import type { PlatformKms } from "../crypto/kms.js";
import type { Sql } from "../db/client.js";
import type { ObjectStore } from "../storage/store.js";
import { countOnPersonDay } from "../time/person.js";
import { zonesOfUsers } from "../time/person-zone.js";
import { platformTimeZone } from "../time/platform-zone.js";
import { zoneOfPerson } from "../time/zones.js";
import { catalogKeys, openModelFile, parseRange, servableModel, signedCatalog } from "./models.js";

/** What one person may download in a day: a few models, and again after a broken download. */
export const MODEL_BYTES_PER_DAY = 16 * 1024 ** 3;

const notFound = { error: "not_found", message: "not found" };

/**
 * The learning app's model catalog and files (ADR 0378). The catalog and the files for signed-in
 * people only (the app's device token, ADR 0363); the public keys are public, like any JWKS.
 */
export async function companionModelRoutes(
  app: FastifyInstance,
  { sql, redis, kms, store, apiUrl }: { sql: Sql; redis: Redis; kms: PlatformKms; store: ObjectStore; apiUrl: string },
) {
  app.get("/v1/companion/models/catalog-keys", async (_req, reply): Promise<ModelCatalogKeysResponse> => {
    reply.header("cache-control", "public, max-age=300");
    return catalogKeys(sql, kms);
  });

  app.get(
    "/v1/companion/models/catalog",
    { preHandler: [app.authenticateAccount] },
    async (_req, reply): Promise<ModelCatalogResponse> => {
      reply.header("cache-control", "private, no-store");
      return { catalog: await signedCatalog(sql, kms, apiUrl) };
    },
  );

  app.get("/v1/companion/models/:id/files/:name", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const { id, name } = req.params as { id: string; name: string };
    const model = await servableModel(sql, id, name);
    if (!model) return reply.status(404).header("cache-control", "no-store").send(notFound);
    const size = Number(model.sizeBytes);
    const range = parseRange(req.headers.range, size);
    if (range === "bad") {
      return reply
        .status(416)
        .header("content-range", `bytes */${size}`)
        .header("cache-control", "no-store")
        .send({ error: "range_not_satisfiable", message: "the range is outside the file" });
    }
    const length = range ? range[1] - range[0] + 1 : size;
    const stream = await openModelFile(store, model, req.method === "HEAD" ? [0, 0] : range);
    if (!stream) return reply.status(404).header("cache-control", "no-store").send(notFound);
    if (req.method === "GET") {
      // Counted before sending: a broken download costs what it asked for.
      // Per person (ADR 0378 §4): the account behind every membership, session and token.
      const { acc, sub } = req.mediaViewer!;
      const viewer = acc ?? sub;
      // On the person's day in their zone, which never runs backwards (ADR 0535, stage 2).
      const zone = acc
        ? await zoneOfPerson(sql, acc)
        : ((await zonesOfUsers(sql, [sub])).get(sub) ?? platformTimeZone());
      const counter = `companion-model-bytes:${viewer}`;
      const day = await countOnPersonDay(redis, `a:${viewer}`, zone, { key: counter, by: length });
      if (day.total > MODEL_BYTES_PER_DAY) {
        await redis.incrbyfloat(`${counter}:${day.key}`, -length);
        stream.destroy();
        return reply.status(429).header("retry-after", "3600").header("cache-control", "no-store").send({
          error: "download_limit",
          message: "the daily download limit for models is reached; try again tomorrow",
        });
      }
    }
    reply
      .header("content-type", "application/octet-stream")
      .header("content-length", String(length))
      .header("accept-ranges", "bytes")
      .header("content-disposition", `attachment; filename="${model.fileName}"`)
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "private, no-store")
      // Streamed straight through: a model is gigabytes, nginx must not keep a copy.
      .header("x-accel-buffering", "no")
      .header("etag", `"${model.sha256}"`);
    if (range) reply.status(206).header("content-range", `bytes ${range[0]}-${range[1]}/${size}`);
    if (req.method === "HEAD") {
      stream.destroy();
      return reply.send();
    }
    return reply.send(stream);
  });
}
