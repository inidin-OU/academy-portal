/**
 * The connector API's answers to what the portal asked over the channel: a fetched original and the list of
 * people. Each is taken only from the connector asked, and only while someone waits for it.
 */
import type { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { PeopleUpload, connectorPaths } from "@academy/contracts";
import { HttpError } from "../../../errors.js";
import { MAX_FETCH_BYTES, fetchKeys, peopleKeys, type ConnectorApiContext } from "./context.js";

async function readBody(body: Readable, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += (chunk as Buffer).length;
    if (size > max) throw new HttpError(413, "too_large", `the file is larger than ${Math.round(max / 1048576)} MB`);
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Registers the answer to `fetch` on the file scope, where its body arrives as a stream. */
export function registerFetchResult(files: FastifyInstance, ctx: ConnectorApiContext) {
  const { redis, connectorOf, guarded } = ctx;

  files.put(
    connectorPaths.fetchResult(":requestId"),
    { ...guarded, bodyLimit: MAX_FETCH_BYTES + 1024 },
    async (req) => {
      const c = connectorOf(req);
      const { requestId } = req.params as { requestId: string };
      const keys = fetchKeys(requestId);
      // Only the connector that was asked may answer, and only while someone waits.
      if ((await redis.get(keys.wait)) !== c.id) throw new HttpError(404, "not_found", "nobody waits for this");
      const body = await readBody(req.body as Readable, MAX_FETCH_BYTES);
      await redis.set(keys.data, body, "EX", 120);
      await redis.set(keys.type, String(req.headers["content-type"] ?? "application/octet-stream"), "EX", 120);
      return { ok: true };
    },
  );
}

/** Registers the answer to `people` for the HR connection. */
export function registerPeopleResult(app: FastifyInstance, ctx: ConnectorApiContext) {
  const { redis, connectorOf, guarded } = ctx;

  /** People for the HR connection, in answer to `people`; only from the connector asked, while the run waits. */
  app.put(connectorPaths.peopleResult(":requestId"), { ...guarded, bodyLimit: 20 * 1024 * 1024 }, async (req) => {
    const c = connectorOf(req);
    const { requestId } = req.params as { requestId: string };
    const keys = peopleKeys(requestId);
    if ((await redis.get(keys.wait)) !== c.id) throw new HttpError(404, "not_found", "nobody waits for this");
    const upload = PeopleUpload.safeParse(req.body);
    if (!upload.success)
      throw new HttpError(
        400,
        "people_invalid",
        `the list of people doesn't fit the protocol: ${upload.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join(", ")}`,
      );
    await redis.set(keys.data, JSON.stringify(upload.data), "EX", 300);
    return { ok: true, count: upload.data.people.length };
  });
}
