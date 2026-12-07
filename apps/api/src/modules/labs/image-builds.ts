import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Sql } from "../../db/client.js";
import { notFound, parseBody } from "../../errors.js";
import { refreshEnvironments } from "../../labs/environments/bases.js";
import { addEnvironmentVersion } from "../../labs/environments/store.js";
import { claimImageBuild, finishImageBuild } from "../../labs/node-images.js";
import { BuildClaim, ImageBuildOutcome, nodePaths } from "../../labs/node-protocol.js";
import { nodeFrom } from "./node-auth.js";

/**
 * Lab images built on the nodes (ADR 0493): a node takes the next version assigned to it, with its
 * build proxy (plan E3), and answers how the build and its smoke test ended.
 */
export async function imageBuildRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const node = nodeFrom(sql);

  app.post(nodePaths.claimImageBuild, async (req, reply) => {
    const me = await node(req);
    // The column comes with the console (its db.ts): read so that a console before it still answers.
    const [row] = await sql<{ proxy: string | null }[]>`
      select to_jsonb(n)->>'build_proxy' as proxy from lab_nodes n where n.id = ${me.id}`;
    const { holds } = BuildClaim.parse(req.body ?? {});
    const build = await claimImageBuild(sql, me, row?.proxy ?? null, holds);
    if (!build) return reply.code(204).send();
    req.log.info({ node: me.name, key: build.key, version: build.versionId }, "lab image build handed to the node");
    return { build };
  });

  app.post(nodePaths.imageBuildResult(":version"), { bodyLimit: 2 * 1024 * 1024 }, async (req, reply) => {
    const me = await node(req);
    const { version } = z.object({ version: z.uuid() }).parse(req.params);
    const outcome = parseBody(ImageBuildOutcome, req.body);
    if (!(await finishImageBuild(sql, me, version, outcome))) throw notFound("build");
    req.log.info({ node: me.name, version, ok: outcome.ok }, "lab image build answered");
    // A version a node now runs may be a new base: environments then get a version on it (ADR 0517).
    if (outcome.ok) {
      const refreshed = await refreshEnvironments(sql, addEnvironmentVersion);
      if (refreshed.created || refreshed.refused.length)
        req.log.info(refreshed, "lab environments on the bases running now");
    }
    return reply.code(204).send();
  });
}
