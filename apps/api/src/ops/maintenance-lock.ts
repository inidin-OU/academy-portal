import type { Config } from "../config.js";
import { withTenant } from "../db/client.js";
import type { SessionRow } from "../labs/sessions.js";
import * as live from "../modules/live/repo.js";
import { LiveKitRooms, mediaRoom } from "../realtime/livekit.js";
import type { Services } from "../services.js";
import { rtcOf } from "../realtime/rtc-targets.js";

/*
 * What happens when a maintenance lock begins (ADR 0284), before the background work stops (main.ts):
 * every running lab session stops with its state saved (ADR 0187, as when it goes idle), and the media
 * rooms of live sessions close, so nobody goes on in a room the portal no longer serves. Both write
 * what they always write when they end; it is all in before the backup is taken.
 */
export async function beginLock(
  services: Services,
  config: Config,
  log: { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void },
) {
  const { sql } = services;
  const sessions = await sql<SessionRow[]>`select * from lab_sessions where status = 'running'`;
  for (const s of sessions) {
    await services.labSessions
      .stop(s, "maintenance")
      .catch((err: unknown) =>
        log.error({ err, session: s.id }, "stopping a lab session at the maintenance lock failed"),
      );
  }
  if (sessions.length)
    log.warn({ count: sessions.length }, "maintenance lock: lab sessions stopped with their state saved");
  // Every media server still in use (ADR 0477): a session's rooms are on the one it is pinned to.
  const servers = rtcOf(services, config)
    .all()
    .map((t) => new LiveKitRooms(t));
  if (!servers.length) return;
  const running = await sql<
    { id: string; tenantId: string }[]
  >`select id, tenant_id from live_sessions where status = 'live'`;
  for (const r of running) {
    try {
      const people = await withTenant(sql, { tenantId: r.tenantId, system: true }, (tx) => live.participants(tx, r.id));
      const breakouts = [...new Set(people.map((p) => p.breakoutRoom).filter((n): n is number => n !== null))];
      for (const rooms of servers) {
        for (const n of breakouts) await rooms.closeRoom(mediaRoom(r.tenantId, r.id, n));
        await rooms.closeRoom(mediaRoom(r.tenantId, r.id));
      }
    } catch (err) {
      log.error({ err, session: r.id }, "closing a live session's media rooms at the maintenance lock failed");
    }
  }
  if (running.length) log.warn({ count: running.length }, "maintenance lock: live media rooms closed");
}
