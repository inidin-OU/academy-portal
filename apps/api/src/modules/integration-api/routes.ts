/** The integration API's reading half: the event catalogue, machine identities and the paged resources. */
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import {
  MachineClientInput,
  MachineClientView,
  IntegrationPage,
  IntegrationPeopleQuery,
  IntegrationCourseQuery,
  IntegrationPerson,
  IntegrationCourse,
  IntegrationTraining,
  IntegrationCertificate,
  IntegrationTeam,
  webhookEventTypes,
} from "@academy/contracts";
import { audit } from "../../compliance/audit.js";
import type { Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import {
  integrationActor,
  withIntegrationTenant as withTenant,
  actorAudit,
  lockIntegration,
  newSecret,
  secretHash,
  type AuthDeps,
} from "./auth.js";
import { documented } from "./openapi.js";
import { PERSON_COLUMNS } from "./writes.js";
const Id = z.object({ id: z.uuid() });
const Ok = z.object({ ok: z.literal(true) });
const secured = (scope: string) => [{ machine: [scope] }, { session: [] }, { personalToken: [] }];
const jsonDates = (row: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]));
const clientView = (row: Record<string, unknown>) => MachineClientView.parse(jsonDates(row));
/** The integration API's reading routes; every answer is marked not to be cached. */
export async function integrationApiRoutes(app: FastifyInstance, deps: AuthDeps) {
  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("cache-control", "no-store");
    return payload;
  });
  registerMachineClients(app, deps);
  registerResourceReads(app, deps);
}

/** The event catalogue and the organisation's machine identities: list, create (secret shown once), revoke. */
function registerMachineClients(app: FastifyInstance, deps: AuthDeps) {
  app.get(
    "/v1/integrations/events",
    documented("Public event catalogue v1", {
      response: z.object({ version: z.literal(1), events: z.array(z.string()) }),
      security: secured("webhooks:read"),
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "webhooks:read");
      if (!actor) return;
      return withTenant(deps.sql, actor, async () => ({ version: 1, events: webhookEventTypes }));
    },
  );
  app.get(
    "/v1/integrations/machine-clients",
    documented("List organisation machine identities", {
      response: z.object({ clients: z.array(MachineClientView) }),
      security: [{ session: [] }, { personalToken: [] }],
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "webhooks:read", false);
      if (!actor) return;
      return withTenant(deps.sql, actor, async (tx) => ({
        clients: (
          await tx`select id,name,scopes,created_at,revoked_at,last_used_at from machine_clients order by created_at desc`
        ).map(clientView),
      }));
    },
  );
  app.post(
    "/v1/integrations/machine-clients",
    documented("Create a scoped machine identity; secret shown once", {
      body: MachineClientInput,
      response: z.object({ client: MachineClientView, secret: z.string(), tokenUrl: z.string() }),
      status: 201,
      security: [{ session: [] }, { personalToken: [] }],
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "webhooks:write", false);
      if (!actor) return;
      // A machine client's secret is shown once, to the administrator who makes it in their own session:
      // never to a token a script or an agent holds (ADR 0175).
      if (req.user?.via)
        throw new HttpError(403, "own_session_required", "make machine clients in the portal, signed in yourself");
      const body = parseBody(MachineClientInput, req.body),
        secret = newSecret();
      const client = await withTenant(deps.sql, actor, async (tx) => {
        await lockIntegration(tx, actor.tenantId);
        const [count] = await tx<
          { n: number }[]
        >`select count(*)::int as n from machine_clients where revoked_at is null`;
        if (count!.n >= 25) throw new HttpError(409, "integration_limit", "at most 25 active machine clients");
        const [row] =
          await tx`insert into machine_clients(tenant_id,name,secret_hash,scopes) values(${actor.tenantId},${body.name},${secretHash(secret)},${[...new Set(body.scopes)]}) returning *`;
        await audit(tx, {
          ...actorAudit(actor),
          action: "machine_client.created",
          target: "machine-client:" + row!.id,
          details: { scopes: body.scopes },
        });
        return clientView(row!);
      });
      return reply
        .code(201)
        .send({ client, secret, tokenUrl: deps.config.cell.apiUrl + "/v1/integration-oauth/token" });
    },
  );
  app.delete(
    "/v1/integrations/machine-clients/:id",
    documented("Revoke identity and all its tokens immediately", {
      response: Ok,
      security: [{ session: [] }, { personalToken: [] }],
    }),
    async (req, reply) => {
      const actor = await integrationActor(req, reply, deps, "webhooks:write", false);
      if (!actor) return;
      const { id } = Id.parse(req.params);
      await withTenant(deps.sql, actor, async (tx) => {
        if (
          !(await tx`update machine_clients set revoked_at=coalesce(revoked_at,now()) where id=${id} returning id`)[0]
        )
          throw notFound("machine client");
        await tx`delete from machine_tokens where client_id=${id}`;
        await audit(tx, { ...actorAudit(actor), action: "machine_client.revoked", target: "machine-client:" + id });
      });
      return { ok: true };
    },
  );
}

/** The read-only resources a machine identity pages through, one route each. */
function registerResourceReads(app: FastifyInstance, deps: AuthDeps) {
  const resources = [
    { name: "people", scope: "people:read", schema: IntegrationPerson, query: IntegrationPeopleQuery },
    { name: "courses", scope: "courses:read", schema: IntegrationCourse, query: IntegrationCourseQuery },
    { name: "training-records", scope: "training:read", schema: IntegrationTraining },
    { name: "certificates", scope: "certificates:read", schema: IntegrationCertificate },
    { name: "teams", scope: "teams:read", schema: IntegrationTeam },
  ] as const;
  for (const resource of resources)
    app.get(
      "/v1/integration-api/" + resource.name,
      documented("Read " + resource.name, {
        query: "query" in resource ? resource.query : IntegrationPage,
        response: z.object({ items: z.array(resource.schema), next: z.uuid().nullable() }),
        security: secured(resource.scope),
      }),
      async (req, reply) => {
        const actor = await integrationActor(req, reply, deps, resource.scope);
        if (!actor) return;
        const { after, limit, email, employeeNumber } = IntegrationPeopleQuery.parse(req.query);
        const { title } = IntegrationCourseQuery.parse(req.query);
        return withTenant(deps.sql, actor, async (tx) => {
          const page = { after, limit, email, employeeNumber, title };
          const rows =
            resource.name === "people"
              ? await peopleRows(tx, page)
              : resource.name === "courses"
                ? await courseRows(tx, page)
                : resource.name === "training-records"
                  ? await trainingRows(tx, page)
                  : resource.name === "certificates"
                    ? await certificateRows(tx, page)
                    : await teamRows(tx, page);
          return {
            items: rows.slice(0, limit).map((row) => resource.schema.parse(jsonDates(row))),
            next: rows.length > limit ? rows[limit - 1]!.id : null,
          };
        });
      },
    );
}

/** One page of a resource: after which id, how many, and the people's and courses' filters. */
interface ResourcePage {
  after?: string;
  limit: number;
  email?: string;
  employeeNumber?: string;
  title?: string;
}

const peopleRows = (tx: Tx, { after, limit, email, employeeNumber }: ResourcePage) =>
  tx`select ${tx.unsafe(PERSON_COLUMNS)} from users
          where erased_at is null and not external and (${email ?? null}::text is null or lower(email)=lower(${email ?? null}::text))
            and (${employeeNumber ?? null}::text is null or employee_number=${employeeNumber ?? null}::text)
            and (${after ?? null}::uuid is null or id>${after ?? null}::uuid) order by id limit ${limit + 1}`;

const courseRows = (tx: Tx, { after, limit, title }: ResourcePage) =>
  tx`select id,title,status from courses where (${title ?? null}::text is null or lower(title)=lower(${title ?? null}::text))
          and (${after ?? null}::uuid is null or id>${after ?? null}::uuid) order by id limit ${limit + 1}`;

const trainingRows = (tx: Tx, { after, limit }: ResourcePage) =>
  tx`select r.id,r.user_id as person_id,q.course_id,q.team_id,r.status,r.due_at,r.completed_at,r.valid_until from training_records r
          join training_requirements q on q.id=r.requirement_id where (${after ?? null}::uuid is null or r.id>${after ?? null}::uuid) order by r.id limit ${limit + 1}`;

const certificateRows = (tx: Tx, { after, limit }: ResourcePage) =>
  tx`select id,user_id as person_id,course_id,training_record_id as record_id,issued_at,revoked_at from badges
          where (${after ?? null}::uuid is null or id>${after ?? null}::uuid) order by id limit ${limit + 1}`;

const teamRows = (tx: Tx, { after, limit }: ResourcePage) =>
  tx`select id,name,source,grants_role from teams where (${after ?? null}::uuid is null or id>${after ?? null}::uuid) order by id limit ${limit + 1}`;
