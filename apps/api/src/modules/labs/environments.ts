import type { FastifyInstance } from "fastify";
import type { EnvTemplateSummary } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { readyTemplates } from "../../labs/environments/store.js";

/** The environments a person can make a new lab project in (ADR 0184): the platform's templates whose image is built. */
export async function environmentTemplateRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  app.get(
    "/v1/lab-environments",
    { preHandler: [app.authenticate] },
    async (): Promise<{ environments: EnvTemplateSummary[] }> => ({
      environments: await readyTemplates(sql),
    }),
  );
}
