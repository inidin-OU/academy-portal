/**
 * What the AI set-up parts share: the side that sets up AI, a provider's server and its embeddings
 * address. Kept apart so no part imports back from routes.ts.
 */
import type { FastifyRequest, RouteShorthandOptions } from "fastify";
import { z } from "zod";
import { EMBEDDINGS_BASE, type ConnectionRow } from "../../ai/connections.js";
import { OPENAI_EMBEDDINGS_URL } from "../../integrations/embeddings.js";

/** The `:id` of a provider in a route's address. */
export const IdParams = z.object({ id: z.uuid() });

/** Who sets up AI: an organisation's administrators (ADR 0109). The platform's AI is set up in the admin console. */
export interface AiSetupSide {
  /** `/v1/admin/ai`. */
  prefix: string;
  /** Who may read the set-up, and who may change it. */
  read: RouteShorthandOptions;
  write: RouteShorthandOptions;
  scope: (req: FastifyRequest) => string;
  actor: (req: FastifyRequest) => Promise<string | null>;
  /** The organisation's audit trail. No keys in it. */
  record: (req: FastifyRequest, action: string, target: string, details: Record<string, unknown>) => Promise<void>;
}

/** A provider's vendor and own address: all a check or a list needs besides the key. */
export type Server = Pick<ConnectionRow, "vendor" | "endpoint">;

/** Where a provider's embeddings are: its own address, else the vendor's. */
export const embeddingsUrl = (c: Server) => c.endpoint ?? EMBEDDINGS_BASE[c.vendor] ?? OPENAI_EMBEDDINGS_URL;
