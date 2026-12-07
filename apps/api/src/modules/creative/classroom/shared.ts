/**
 * What every part of the class room's routes shares: the context built once per registration (database,
 * route options, the sealing of postal addresses), the path parameters, and the look-up of a room's project.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { PostalAddress } from "@academy/contracts";
import { requirePermission } from "../../../auth/plugin.js";
import type { PlatformKms } from "../../../crypto/kms.js";
import type { Sql, Tx } from "../../../db/client.js";
import { notFound } from "../../../errors.js";
import { requireCreativeMember } from "../access.js";

export const SpaceId = z.object({ id: z.uuid() });
export const ProjectId = SpaceId.extend({ projectId: z.uuid() });
export const DateId = SpaceId.extend({ dateId: z.uuid() });
export const PackageId = ProjectId.extend({ memberId: z.uuid() });
export const KitId = z.object({ id: z.uuid() });

/** Built once by the registrar; every route group gets the same options objects and sealing. */
export function classroomContext(app: FastifyInstance, { sql, kms }: { sql: Sql; kms: PlatformKms }) {
  const authed = {
    preHandler: [
      app.authenticateAccount,
      async (_req: FastifyRequest, reply: FastifyReply) => {
        reply.header("Cache-Control", "private, no-store");
      },
    ],
  };
  const teaching = { preHandler: [app.authenticate, requirePermission("teach")] };

  const seal = (a: PostalAddress) => kms.sealSecret(JSON.stringify(a)).toString("base64");
  const unseal = (sealed: string): PostalAddress | null => {
    try {
      return PostalAddress.parse(JSON.parse(kms.openSecret(Buffer.from(sealed, "base64"))));
    } catch {
      return null;
    }
  };
  return { sql, authed, teaching, seal, unseal };
}
export type ClassroomContext = ReturnType<typeof classroomContext>;

/** The room (as a member, or as one who manages it) and one of its projects. */
export async function project(tx: Tx, id: string, projectId: string, manage = false) {
  const space = await requireCreativeMember(tx, id, manage, manage);
  const [p] = await tx<{ id: string; kitVersionId: string | null; archived: boolean }[]>`
      select id, kit_version_id, archived from creative_projects where id = ${projectId} and space_id = ${id}`;
  if (!p) throw notFound("creative project");
  return { space, project: p };
}
