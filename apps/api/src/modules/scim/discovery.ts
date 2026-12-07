/** The SCIM discovery endpoints (service provider config, resource types, schemas) that directories read first. */
import type { FastifyInstance } from "fastify";
import { ENTERPRISE_USER, enterpriseSchema } from "./employment.js";
import type { ScimContext } from "./context.js";
import { GROUP, LIST, send, USER } from "./shared.js";

/** GET /scim/v2/ServiceProviderConfig, /ResourceTypes and /Schemas; like every SCIM route, behind the token. */
export function registerDiscovery(app: FastifyInstance, { handle }: ScimContext) {
  app.get(
    "/scim/v2/ServiceProviderConfig",
    handle(async (_tenantId, _req, reply) =>
      send(reply, 200, {
        schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
        patch: { supported: true },
        bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
        filter: { supported: true, maxResults: 200 },
        changePassword: { supported: false },
        sort: { supported: false },
        etag: { supported: false },
        authenticationSchemes: [
          {
            type: "oauthbearertoken",
            name: "Bearer token",
            description: "A token from Admin → Sign-in → Automatic provisioning",
          },
        ],
      }),
    ),
  );

  app.get(
    "/scim/v2/ResourceTypes",
    handle(async (_tenantId, _req, reply) =>
      send(reply, 200, {
        schemas: [LIST],
        totalResults: 2,
        Resources: [
          {
            schemas: ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"],
            id: "User",
            name: "User",
            endpoint: "/Users",
            schema: USER,
            schemaExtensions: [{ schema: ENTERPRISE_USER, required: false }],
          },
          {
            schemas: ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"],
            id: "Group",
            name: "Group",
            endpoint: "/Groups",
            schema: GROUP,
          },
        ],
      }),
    ),
  );

  app.get(
    "/scim/v2/Schemas",
    handle(async (_tenantId, _req, reply) =>
      send(reply, 200, {
        schemas: [LIST],
        totalResults: 3,
        Resources: [{ id: USER, name: "User" }, { id: GROUP, name: "Group" }, enterpriseSchema],
      }),
    ),
  );
}
