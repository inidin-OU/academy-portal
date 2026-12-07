/**
 * The media library routes: uploads, reading and editing recordings, the Studio library, playback through
 * signed media links and transcript search. The routes live in parts under routes/, sharing one context.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Readable } from "node:stream";
import type { Sql } from "../../db/client.js";
import type { Config } from "../../config.js";
import type { ObjectStore } from "../../storage/store.js";
import { mediaContext } from "./routes/context.js";
import { registerCaptionsAndReprocess, registerUploads } from "./routes/uploads.js";
import { registerVideoReads } from "./routes/reads.js";
import { registerLibrary } from "./routes/library.js";
import { registerInsert, registerRender } from "./routes/editing.js";
import { registerPlayback } from "./routes/playback.js";
import { registerSearch } from "./routes/search.js";

/**
 * Registers the media routes in their own plugin scope: the streaming body parsers first, then uploads,
 * reading, the Studio library and editing, and last playback and transcript search.
 */
export async function mediaRoutes(
  app: FastifyInstance,
  { sql, store, config }: { sql: Sql; store: ObjectStore; config: Config },
) {
  // Upload bodies are streamed straight to storage, never buffered.
  for (const type of [
    /^video\//,
    /^audio\//,
    "application/octet-stream",
    "text/vtt",
    "application/x-subrip",
    "text/plain",
  ]) {
    app.addContentTypeParser(
      type,
      (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
    );
  }

  const ctx = mediaContext(app, { sql, store, config });

  registerUploads(app, ctx);
  registerCaptionsAndReprocess(app, ctx);
  registerVideoReads(app, ctx);
  registerLibrary(app, ctx);
  registerRender(app, ctx);
  registerInsert(app, ctx);
  registerPlayback(app, ctx);
  registerSearch(app, ctx);
}
