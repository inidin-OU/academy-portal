/**
 * The preview of what the platform blocked of an organisation's set (ADR 0375): its own part, since it is read in the
 * portal session's media access rather than with the admin routes' options.
 */
import type { FastifyInstance } from "fastify";
import { withTenant } from "../../db/client.js";
import { blockedFile } from "../mascot.js";
import { globalAdmin, ownOnly } from "./common.js";
import type { OrgMascotContext } from "./context.js";

/** What a set's files may be, as stored (migration 0413). */
const PREVIEW_TYPES = new Set(["image/webp", "image/png", "video/webm"]);

export function registerBlockedFiles(app: FastifyInstance, { sql, notSingle }: OrgMascotContext): void {
  /**
   * A file the platform blocked, for the organisation's global administrators' preview only (ADR
   * 0375): in the portal session (the bearer handle or the media cookie), never with an access
   * token; read as the organisation, so another organisation's file is never found. Everyone else
   * of the organisation gets 404 for blocked files from /v1/mascot/files as before.
   */
  app.get(
    "/v1/admin/organisation/mascot/blocked-files/:version/:name",
    { preHandler: [app.signedInMedia] },
    async (req, reply) => {
      const user = req.mediaViewer!;
      const { version, name } = req.params as { version: string; name: string };
      if (user.via || user.kind === "account" || !user.tid) throw ownOnly();
      await notSingle();
      if (await app.adminPaused(user)) throw ownOnly();
      const file = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
        await globalAdmin(tx, user);
        return blockedFile(tx, user.tid, version, name);
      });
      if (!file || !PREVIEW_TYPES.has(file.type))
        return reply.status(404).header("cache-control", "no-store").send({ error: "not_found", message: "not found" });
      return reply
        .header("content-type", file.type)
        .header("x-content-type-options", "nosniff")
        .header("content-security-policy", "default-src 'none'; sandbox")
        .header("cache-control", "no-store")
        .send(file.bytes);
    },
  );
}
