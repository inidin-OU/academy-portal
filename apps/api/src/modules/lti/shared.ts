/**
 * What the LTI route parts share: the claim prefix, a registration's row and the context built once per
 * registration of the routes.
 */
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { LinkDeps } from "../lms-guests/links.js";
import type { Sql } from "../../db/client.js";
import type { Claims } from "../../auth/plugin.js";
import type { Config } from "../../config.js";
import type { apiAddress } from "../../config-host-move.js";
import type { ToolKeys } from "../../lti/keys.js";

/** The prefix of the LTI 1.3 core claims in an id_token and in a deep-linking response. */
export const LTI = "https://purl.imsglobal.org/spec/lti/claim/";

/** A registered LMS (lti_platforms) as the database returns it. */
export interface PlatformRow {
  id: string;
  tenantId: string;
  name: string;
  issuer: string;
  clientId: string;
  deploymentIds: string[];
  authLoginUrl: string;
  authTokenUrl: string;
  jwksUrl: string;
  createdAt: Date;
}

/** What the LTI route parts share: the services, the administrators' preHandlers and the launch address. */
export type LtiContext = {
  sql: Sql;
  redis: Redis;
  links: LinkDeps;
  config: Config;
  toolKeys: ToolKeys;
  issue: (u: Claims) => string;
  owners: { preHandler: FastifyInstance["authenticate"][] };
  launchUrl: ReturnType<typeof apiAddress>;
};
