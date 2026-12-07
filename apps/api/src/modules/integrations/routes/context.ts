/** What the integration route parts share, built once per registration: the services and the route options. */
import type { FastifyInstance } from "fastify";
import type { IntegrationProvider as Provider } from "@academy/contracts";
import type { Sql } from "../../../db/client.js";
import type { requirePermission } from "../../../auth/plugin.js";
import type { Config } from "../../../config.js";
import type { Keyring } from "../../../crypto/keyring.js";
import type { ObjectStore } from "../../../storage/store.js";
import type { LlmResolver } from "../../../ai/resolver.js";
import type { AiGateway } from "../../../ai/gateway.js";

/** The services the integration routes use. */
export interface IntegrationDeps {
  sql: Sql;
  keyring: Keyring;
  config: Config;
  llm: LlmResolver;
  store: ObjectStore;
  gateway: AiGateway;
}

/** Route options: signed in, then one permission. */
export interface PermissionGuard {
  preHandler: [FastifyInstance["authenticate"], ReturnType<typeof requirePermission>];
}

/** The services plus the route options for admins and trainers and our webhook address per provider. */
export interface IntegrationContext extends IntegrationDeps {
  admins: PermissionGuard;
  authoring: PermissionGuard;
  webhookUrl: (provider: Provider, tenantId: string) => string;
}
