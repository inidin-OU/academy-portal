import type { FastifyInstance } from "fastify";
import type { MascotResponse } from "@academy/contracts";
import type { Sql } from "../db/client.js";
import { mascotFile, mascotView, resolveMascot } from "./mascot.js";

const TYPES = new Set(["image/webp", "image/png", "video/webm"]);

/** The person's language: `?lang=`, else the browser's first, else English. */
const languageOf = (lang: unknown, accept: string | undefined): string => {
  if (typeof lang === "string" && /^[a-z]{2}$/.test(lang)) return lang;
  const first = accept?.slice(0, 2).toLowerCase();
  return first && /^[a-z]{2}$/.test(first) ? first : "en";
};

/**
 * The mascot for signed-in people only (ADR 0365; the portal's rule that everything needs signing
 * in, ADR 0337): its view for the web app and the learning app, and its files. The sign-in page
 * shows the neutral figure that ships with the web app.
 */
export async function mascotRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  app.get("/v1/mascot", { preHandler: [app.authenticateAccount] }, async (req, reply): Promise<MascotResponse> => {
    reply.header("cache-control", "private, no-cache");
    // The operator's set, the organisation's own (ADR 0370) or none: one set, never mixed.
    const resolved = await resolveMascot(sql, req.user);
    if (!resolved) return { mascot: null };
    return {
      mascot: mascotView(
        resolved.row,
        languageOf((req.query as { lang?: unknown }).lang, req.headers["accept-language"]),
        resolved.owner,
      ),
    };
  });

  /**
   * A file of a live set; the version in its address changes with every set, so it is kept long.
   * An organisation's own set only for its members (ADR 0370).
   */
  app.get("/v1/mascot/files/:version/:name", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const { version, name } = req.params as { version: string; name: string };
    const file = await mascotFile(sql, version, name, req.mediaViewer);
    if (!file || !TYPES.has(file.type))
      return reply.status(404).header("cache-control", "no-store").send({ error: "not_found", message: "not found" });
    return reply
      .header("content-type", file.type)
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'; sandbox")
      .header("cache-control", "private, max-age=31536000, immutable")
      .send(file.bytes);
  });
}
