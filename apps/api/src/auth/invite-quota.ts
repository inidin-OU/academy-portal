import type { Redis } from "ioredis";
import type { Config } from "../config.js";
import type { Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import { now } from "../time/clock.js";
import { operationDay } from "../time/operation.js";

/**
 * How many invitations an organisation may still send. Anyone can create
 * an organisation, so a new one invites only a few people a day for its first days, and all new
 * ones together only so many an hour: invitations go out with the platform's mail sender, and a
 * flood of them would get it blocked for everyone. An organisation that proved a domain of its own
 * (company sign-in, DNS) is past that test. Throws 429 `invite_quota` with what is left.
 */
export async function reserveInvites(
  { sql, redis, config }: { sql: Sql; redis: Redis; config: Pick<Config, "invites"> },
  tenantId: string,
  count: number,
): Promise<void> {
  if (count <= 0) return;
  const q = config.invites;
  const [t] = await sql<{ young: boolean }[]>`
    select t.created_at > now() - make_interval(days => ${q.newOrgDays})
      and not exists (select 1 from sso_connections c join sso_domains d on d.connection_id = c.id where c.tenant_id = t.id and d.verified_at is not null) as young
    from tenants t where t.id = ${tenantId}
  `;
  if (!t?.young) return;
  // The platform's own guard against abuse (ADR 0535, stage 1): the day is the platform's. The hourly window
  // only counts an hour, no calendar day, so its key stays the UTC hour.
  const at = now();
  const windows = [
    { key: `invites:new-orgs:${at.toISOString().slice(0, 13)}`, max: q.newOrgsHourly, ttl: 2 * 3600 },
    { key: `invites:${tenantId}:${operationDay(at)}`, max: q.newOrgDaily, ttl: 2 * 24 * 3600 },
  ];
  const taken: string[] = [];
  try {
    for (const w of windows) {
      const n = await redis.incrby(w.key, count);
      taken.push(w.key);
      if (n === count) await redis.expire(w.key, w.ttl);
      if (n > w.max) {
        throw new HttpError(
          429,
          "invite_quota",
          "a new organisation may send only a few invitations a day; try again tomorrow",
          { remaining: Math.max(0, w.max - (n - count)) },
        );
      }
    }
  } catch (err) {
    for (const key of taken) await redis.decrby(key, count);
    throw err;
  }
}
