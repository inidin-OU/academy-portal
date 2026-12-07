/** A team from a company directory: finding its group in Microsoft Entra or Google Workspace, and syncing it. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { EntraGroup } from "@academy/contracts";
import { withTenant, type Tx } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { directoryFailure } from "../directory-failure.js";
import { searchGroups, syncDirectoryTeam } from "../directory.js";
import type { ConnectionRow } from "../../sso/repo.js";
import { detail, IdParams, type TeamContext } from "./shared.js";

const GroupQuery = z.object({ connectionId: z.uuid(), q: z.string().max(100).default("") });

/**
 * A company sign-in of this organisation that can read its directory: Microsoft Entra (its app
 * registration) or Google Workspace with a service account.
 */
export async function directoryConnection(tx: Tx, id: string): Promise<ConnectionRow> {
  const [c] = await tx<ConnectionRow[]>`select * from sso_connections where id = ${id}`;
  if (!c || !(c.provider === "microsoft" || (c.provider === "google" && c.directoryKey))) {
    throw new HttpError(
      400,
      "not_microsoft",
      "choose a Microsoft Entra sign-in, or a Google sign-in that can read the directory",
    );
  }
  return c;
}

/** The groups of a directory to pick a team's from, and a directory team's sync. */
export function registerDirectoryGroups(app: FastifyInstance, { deps, sql, admins }: TeamContext) {
  app.get("/v1/teams/entra-groups", admins, async (req): Promise<{ groups: EntraGroup[] }> => {
    const { connectionId, q } = GroupQuery.parse(req.query);
    const c = await withTenant(sql, { tenantId: req.user.tid }, (tx) => directoryConnection(tx, connectionId));
    try {
      return { groups: await searchGroups(deps, c, q) };
    } catch (err) {
      throw new HttpError(502, "graph_failed", directoryFailure(req.log, c, err));
    }
  });

  app.post("/v1/teams/:id/sync", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, (tx) => detail(tx, id));
    await syncDirectoryTeam({ ...deps, log: req.log }, user.tid, id);
    return { team: await withTenant(sql, { tenantId: user.tid }, (tx) => detail(tx, id)) };
  });
}
