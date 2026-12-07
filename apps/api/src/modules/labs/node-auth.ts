import type { FastifyRequest } from "fastify";
import type { Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { nodeByToken, type LabNodeRow } from "../../labs/nodes.js";

/** The lab node calling, by the token in its Authorization header; 401 without a node's token. */
export const nodeFrom =
  (sql: Sql) =>
  async (req: FastifyRequest): Promise<LabNodeRow> => {
    const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    const found = token.startsWith("ln_") ? await nodeByToken(sql, token) : undefined;
    if (!found) throw new HttpError(401, "unauthorized", "a lab node's token is required");
    return found;
  };
