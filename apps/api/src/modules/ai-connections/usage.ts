import type { AiFallbackRow, AiOutageRow, AiUsageRow, AiUsageView } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { now } from "../../time/clock.js";
import { addDays, localDay, startOfLocalDay } from "../../time/calendar.js";
import { platformTimeZone } from "../../time/platform-zone.js";
import { zoneOfTenant } from "../../time/zones.js";

/**
 * "The last N days" as people read them (ADR 0535 addendum Z6): N calendar days including today, from 00:00 of the
 * first in the zone of the side, the organisation's (`scope`) or the platform's (null). The view names the zone.
 */
export async function usagePeriod(
  tx: Tx,
  scope: string | null,
  days: number,
  at: Date = now(),
): Promise<{ since: Date; timeZone: string }> {
  const zone = scope ? await zoneOfTenant(tx, scope) : platformTimeZone();
  return { since: startOfLocalDay(zone, addDays(localDay(zone, at), 1 - days)), timeZone: zone };
}

/**
 * What an organisation's own AI providers served over a period (ADR 0237), and how its own chain held
 * up (ADR 0551): the models given up before another answered (`ai_usage.fell_back`, ADR 0546) and its
 * total outages (`ai_org_outages`). Only its own providers and its own tenant: the caller runs this in
 * the organisation's tenant (row-level security), and every query names the tenant once more. Codes
 * only, no person, no content.
 */
export async function usageOf(
  tx: Tx,
  tenantId: string,
  ids: string[],
  since: Date,
): Promise<Omit<AiUsageView, "days" | "since" | "timeZone">> {
  const outages = await outagesOf(tx, tenantId, since);
  if (!ids.length) return { rows: [], fallbacks: [], outages };
  const rows = await tx<(Omit<AiUsageRow, "lastAt"> & { lastAt: Date })[]>`
    select connection_id, model, purpose, count(*)::int as calls,
           coalesce(sum(input_tokens), 0)::float8 as input_tokens, coalesce(sum(output_tokens), 0)::float8 as output_tokens,
           coalesce(sum(audio_seconds), 0)::float8 as seconds, coalesce(sum(characters), 0)::float8 as characters,
           coalesce(sum(cost_eur), 0)::float8 as cost_eur, max(created_at) as last_at,
           (count(*) filter (where fell_back is not null))::int as fell_back
    from ai_usage
    where tenant_id = ${tenantId} and connection_id = any(${ids}::uuid[]) and created_at >= ${since}
    group by connection_id, model, purpose
    order by max(created_at) desc
  `;
  return {
    rows: rows.map((r) => ({ ...r, lastAt: r.lastAt.toISOString() })),
    fallbacks: await fallbacksOf(tx, tenantId, ids, since),
    outages,
  };
}

/** Per task, model given up and reason: how often, and when last. The 200 most frequent. */
async function fallbacksOf(tx: Tx, tenantId: string, ids: string[], since: Date): Promise<AiFallbackRow[]> {
  const rows = await tx<(Omit<AiFallbackRow, "lastAt"> & { lastAt: Date })[]>`
    select u.purpose, f ->> 'connectionId' as connection_id, f ->> 'vendor' as vendor, f ->> 'model' as model,
           f ->> 'code' as code, count(*)::int as count, max(u.created_at) as last_at
    from ai_usage u cross join lateral jsonb_array_elements(u.fell_back) f
    where u.tenant_id = ${tenantId} and u.connection_id = any(${ids}::uuid[]) and u.created_at >= ${since}
      and u.fell_back is not null and jsonb_typeof(f) = 'object'
    group by 1, 2, 3, 4, 5
    order by count(*) desc, max(u.created_at) desc
    limit 200
  `;
  return rows.map((r) => ({ ...r, lastAt: r.lastAt.toISOString() }));
}

/** Per chain and reasons: how often every model failed, the first and the last time. The 200 newest. */
async function outagesOf(tx: Tx, tenantId: string, since: Date): Promise<AiOutageRow[]> {
  const rows = await tx<
    {
      kind: AiOutageRow["kind"];
      purpose: string;
      links: (AiOutageRow["links"][number] & { modelId?: string })[];
      count: number;
      firstAt: Date;
      lastAt: Date;
    }[]
  >`
    select kind, purpose, (array_agg(links order by last_at desc))[1] as links,
           sum(count)::int as count, min(first_at) as first_at, max(last_at) as last_at
    from ai_org_outages
    where tenant_id = ${tenantId} and last_at >= ${since}
    group by chain_key, kind, purpose
    order by max(last_at) desc
    limit 200
  `;
  return rows.map((r) => ({
    kind: r.kind,
    purpose: r.purpose,
    links: r.links.map(({ connectionId, vendor, model, code }) => ({ connectionId, vendor, model, code })),
    count: r.count,
    firstAt: r.firstAt.toISOString(),
    lastAt: r.lastAt.toISOString(),
  }));
}
