import type { FastifyInstance } from "fastify";
import type { OperatorView } from "@academy/contracts";
import type { Config } from "../config.js";
import type { Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { operatorLogo, operatorSettings, operatorView } from "./operator.js";

/**
 * Who runs this Academy, for anyone (ADR 0269): the operator's public details and its logo. Its own
 * legal texts come with the legal documents (/v1/legal/:doc/text, ADR 0280). The portal's context
 * (/v1/portal/context) carries the same view.
 */
export async function operatorRoutes(app: FastifyInstance, { sql }: { sql: Sql; config: Config }) {
  app.get("/v1/public/operator", async (_req, reply): Promise<OperatorView> => {
    reply.header("cache-control", "public, max-age=60");
    return operatorView(await operatorSettings(sql));
  });

  app.get("/v1/public/operator/logo", async (_req, reply) => {
    const logo = await operatorLogo(sql);
    if (!logo) throw new HttpError(404, "not_found", "this Academy has no logo");
    // An SVG is shown as a picture only: no scripts, no links out.
    if (logo.type === "image/svg+xml")
      reply.header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    return reply
      .header("content-type", logo.type)
      .header("cache-control", "public, max-age=300")
      .header("x-content-type-options", "nosniff")
      .send(logo.bytes);
  });
}
