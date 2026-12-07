import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import { PeopleUpload, type HrSourceField } from "@academy/contracts";
import { HttpError } from "../errors.js";
import { ProviderError } from "../integrations/http.js";
import { manifestOf } from "../knowledge/connectors.js";
import type { ConnectorRelay } from "../knowledge/relay.js";
import { peopleKeys } from "../modules/knowledge/connector-api.js";
import { withTenant, type Sql } from "../db/client.js";
import { checkPeople, finishPerson, incomplete } from "./common.js";
import type { HrPerson, HrSource } from "./source.js";

const NAME = "Local connector";
/** A large directory takes a while; the connector answers when its upload is in. */
const PEOPLE_TIMEOUT_MS = 180_000;

/**
 * People from one of the organisation's connectors (ADR 0063), installed where the HR source is:
 * a local DATEV, Active Directory or LDAP, an HR database. The portal asks over the connector's
 * channel; the connector reads its source with its own credentials, which never leave it, and
 * uploads the list.
 */
export class LocalConnector implements HrSource {
  constructor(
    private readonly deps: { sql: Sql; redis: Redis; relay: ConnectorRelay },
    private readonly tenantId: string,
    private readonly connectorId: string | null,
  ) {}

  /** The connector must exist, be online and say it answers `people`. */
  private async ready(): Promise<{ id: string; name: string }> {
    if (!this.connectorId)
      throw new HttpError(409, "hr_connector_missing", "The HR connection's connector was removed. Create a new one.");
    const row = await withTenant(
      this.deps.sql,
      { tenantId: this.tenantId },
      async (tx) =>
        (
          await tx<{ id: string; name: string; manifest: unknown; connectorType: string; revokedAt: Date | null }[]>`
        select id, name, manifest, connector_type, revoked_at from knowledge_connectors where id = ${this.connectorId}`
        )[0],
    );
    if (!row || row.revokedAt)
      throw new HttpError(409, "hr_connector_missing", "The HR connection's connector was removed. Create a new one.");
    if (!(await this.deps.relay.online([row.id])).has(row.id))
      throw new ProviderError(NAME, 0, "the connector is not connected; start it where your HR source is");
    if (!manifestOf(row)?.capabilities.people)
      throw new HttpError(409, "hr_connector_unsupported", "This connector delivers no people.");
    return row;
  }

  async check(): Promise<string> {
    const c = await this.ready();
    const result = (await this.deps.relay.call(c.id, "test", { settings: {} })) as { account?: string | null };
    return `${c.name}${result?.account ? ` (${result.account})` : ""}`;
  }

  /** The fields a connector delivers are the platform's own; nothing to choose. */
  async fields(): Promise<HrSourceField[]> {
    return [];
  }

  async people(): Promise<HrPerson[]> {
    const c = await this.ready();
    const requestId = randomUUID();
    const keys = peopleKeys(requestId);
    await this.deps.redis.set(keys.wait, c.id, "EX", Math.ceil(PEOPLE_TIMEOUT_MS / 1000) + 60);
    try {
      await this.deps.relay.call(c.id, "people", { requestId }, PEOPLE_TIMEOUT_MS);
      const raw = await this.deps.redis.get(keys.data);
      if (!raw) throw new ProviderError(NAME, 502, "the connector did not deliver the list of people");
      const { people } = PeopleUpload.parse(JSON.parse(raw));
      if (!people.length) throw incomplete(NAME);
      return checkPeople(
        NAME,
        people.map((p) =>
          finishPerson(
            {
              externalId: p.externalId,
              email: p.email?.toLowerCase() || null,
              name: p.name ?? null,
              ...(p.firstName !== undefined ? { firstName: p.firstName } : {}),
              ...(p.lastName !== undefined ? { lastName: p.lastName } : {}),
              active: p.active,
              endDate: p.endDate,
              fields: p.fields,
              ...(p.managerExternalId !== undefined ? { managerExternalId: p.managerExternalId } : {}),
            },
            {},
            {},
          ),
        ),
      );
    } finally {
      await this.deps.redis.del(keys.wait, keys.data);
    }
  }
}
