import type { Sql } from "../../db/client.js";
import type { ObjectStore } from "../../storage/store.js";
const KEY = /^creative\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/;
/** Only for server-generated keys after their writer has settled. */
export async function queueCreativeCleanup(sql: Sql, objectKey: string, bytes: number) {
  if (!KEY.test(objectKey)) throw new Error("invalid creative cleanup key");
  await sql`insert into creative_asset_cleanup(object_key,bytes,retry_at)
    values(${objectKey},${bytes},now()) on conflict(object_key) do update
    set bytes=greatest(creative_asset_cleanup.bytes,excluded.bytes),retry_at=now()`;
}
/** Background maintenance only. Never used to serve user content. Idempotent across workers. */
export async function sweepCreativeAssets(sql: Sql, store: ObjectStore) {
  await sql`delete from creative_assets where id in (
    select id from creative_assets where state='pending' and created_at<now()-interval '1 hour'
    order by created_at limit 100 for update skip locked)`;
  let removed = 0;
  for (let i = 0; i < 100; i++) {
    const found = await sql.begin(async (tx) => {
      const [job] = await tx<{ objectKey: string }[]>`select object_key from creative_asset_cleanup
        where retry_at<=now() order by retry_at limit 1 for update skip locked`;
      if (!job) return false;
      try {
        if (!KEY.test(job.objectKey)) throw new Error("invalid creative cleanup key");
        // A publication commit can succeed even if its caller loses the reply.
        // Compensation must never delete an object still referenced by a live row.
        const [live] = await tx<
          { state: string }[]
        >`select state from creative_assets where object_key=${job.objectKey}`;
        if (live) {
          if (live.state === "ready") await tx`delete from creative_asset_cleanup where object_key=${job.objectKey}`;
          else
            await tx`update creative_asset_cleanup set retry_at=now()+interval '15 minutes' where object_key=${job.objectKey}`;
          return true;
        }
        const [copy] = await tx`select id from creative_variant_jobs where state in ('queued','working')
          and files @> jsonb_build_array(jsonb_build_object('objectKey',${job.objectKey}::text)) limit 1`;
        if (copy) {
          await tx`update creative_asset_cleanup set retry_at=now()+interval '15 minutes' where object_key=${job.objectKey}`;
          return true;
        }
        await store.deletePrefix(job.objectKey);
        await tx`delete from creative_asset_cleanup where object_key=${job.objectKey}`;
        removed++;
      } catch {
        await tx`update creative_asset_cleanup set attempts=attempts+1,
          retry_at=now()+interval '15 minutes' where object_key=${job.objectKey}`;
      }
      return true;
    });
    if (!found) break;
  }
  return removed;
}

/** At-least-once invalidation only. No private title, target ID or contents enter Redis. */
export async function relayCreativeEvents(
  sql: Sql,
  publisher: { publish(channel: string, message: string): Promise<unknown> },
) {
  return sql.begin(async (tx) => {
    const events = await tx<{ id: string; spaceId: string }[]>`
      select id,space_id from creative_events where processed_at is null order by created_at,id limit 100 for update skip locked`;
    for (const event of events) {
      await publisher.publish(
        "creative:space:" + event.spaceId,
        JSON.stringify({ kind: "creative.changed", spaceId: event.spaceId }),
      );
      await tx`update creative_events set processed_at=now() where id=${event.id}`;
    }
    await tx`delete from creative_events where id in (
      select id from creative_events where processed_at<now()-interval '30 days' order by processed_at limit 1000)`;
    return events.length;
  });
}
