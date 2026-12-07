import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { TrashList } from "@academy/contracts";
import { accountIdOf } from "../../auth/accounts.js";
import { can } from "../../auth/plugin.js";
import type { Sql } from "../../db/client.js";
import { forbidden, HttpError } from "../../errors.js";
import type { ObjectStore } from "../../storage/store.js";
import { deleteNow, listTrash, restoreItem, type TrashViewer } from "../../trash/trash.js";

const Id = z.object({ id: z.uuid() });

/**
 * The trash (ADR 0325): a person's own (My content → Trash) and the organisation's for its
 * administrators (Manage → Trash), with restoring and deleting for good. Signed in only; restoring
 * and deleting are the person's own decisions in the portal, so access tokens are refused (and the
 * routes have no MCP tools: what is in the trash reaches no assistant).
 */
export async function trashRoutes(app: FastifyInstance, { sql, store }: { sql: Sql; store: ObjectStore }) {
  const signedIn = { preHandler: [app.authenticateAccount] };
  const noTokens = (req: FastifyRequest) => {
    // The person's own app decides about their own items too (ADR 0379); an agent never does.
    if (req.user.via && !req.user.app)
      throw new HttpError(
        403,
        "forbidden",
        "the trash is used in the portal or the learning app, not with an agent's token",
      );
  };
  const viewer = async (req: FastifyRequest): Promise<TrashViewer> => {
    const inOrganisation = req.user.kind !== "account" && !!req.user.tid;
    // The app is a learner's: an administrator's organisation trash stays in the portal.
    const admin = inOrganisation && !req.user.app && can(req.user, "manageOrg") && !(await app.adminPaused(req.user));
    return {
      tenantId: inOrganisation ? req.user.tid : null,
      userId: inOrganisation ? req.user.sub : null,
      accountId: await accountIdOf(sql, req.user),
      admin,
      teach: inOrganisation && can(req.user, "teach"),
    };
  };

  app.get("/v1/me/trash", signedIn, async (req): Promise<TrashList> => {
    noTokens(req);
    return { items: await listTrash(sql, await viewer(req), "mine") };
  });

  app.get("/v1/admin/trash", signedIn, async (req): Promise<TrashList> => {
    noTokens(req);
    const v = await viewer(req);
    if (!v.admin) throw forbidden();
    return { items: await listTrash(sql, v, "organisation") };
  });

  app.post("/v1/trash/:id/restore", signedIn, async (req) => {
    noTokens(req);
    const { id } = Id.parse(req.params);
    await restoreItem(sql, await viewer(req), id);
    return { ok: true as const };
  });

  /** Deletes an item of the trash for good, at once: its files and its copies at providers too. */
  app.delete("/v1/trash/:id", signedIn, async (req) => {
    noTokens(req);
    const { id } = Id.parse(req.params);
    await deleteNow({ sql, store }, await viewer(req), id);
    return { ok: true as const };
  });
}
