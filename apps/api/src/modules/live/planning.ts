import type { z } from "zod";
import type { CreateLiveSeriesRequest, CreateLiveSessionRequest } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import type { Claims } from "../../auth/plugin.js";
import * as catalog from "../catalog/repo.js";
import { lockLive, liveActor } from "./logistics-common.js";
import { planRecording } from "./recording.js";
import * as repo from "./repo.js";
import { reserveResources } from "./resources.js";

/** Co-presenters: trainers of the organisation (not the host); replaces the list. */
export async function setPresenters(tx: Tx, tenantId: string, sessionId: string, hostId: string, ids: string[]) {
  const wanted = [...new Set(ids)].filter((id) => id !== hostId);
  const ok = wanted.length
    ? await tx<
        { id: string }[]
      >`select id from users where id in ${tx(wanted)} and roles_can(roles, 'teach') and erased_at is null and suspended_at is null and not external`
    : [];
  if (ok.length !== wanted.length)
    throw new HttpError(400, "not_a_trainer", "co-presenters must be trainers of the organisation");
  await tx`delete from live_session_presenters where session_id = ${sessionId}`;
  for (const id of wanted)
    await tx`insert into live_session_presenters (tenant_id, session_id, user_id) values (${tenantId}, ${sessionId}, ${id})`;
}

/** Plans one session, with its co-presenters, recording, resources and the event that it was scheduled. */
export async function scheduleSession(tx: Tx, user: Claims, body: z.infer<typeof CreateLiveSessionRequest>) {
  const { tid: tenantId, sub: userId } = user;
  await lockLive(tx, tenantId);
  await liveActor(tx, user, "teach");
  if (body.courseId && !(await catalog.getCourse(tx, body.courseId))) throw notFound("course");
  const [row] = await tx<{ id: string }[]>`
    insert into live_sessions (tenant_id, course_id, title, description, scheduled_start, host_id, duration_minutes, visibility, capacity, price_cents, currency, recording_mode, kind, location, attendance_percent, attendance_minutes)
    values (${tenantId}, ${body.courseId ?? null}, ${body.title}, ${body.description}, ${body.scheduledStart}, ${userId},
            ${body.durationMinutes}, ${body.visibility}, ${body.capacity}, ${body.priceCents}, ${body.currency}, ${body.recordingMode}, ${body.kind}, ${body.location}, ${body.attendancePercent}, ${body.attendanceMinutes})
    returning id
  `;
  await setPresenters(tx, tenantId, row!.id, userId, body.presenterIds);
  await tx`update live_sessions set waitlist_enabled=${body.waitlistEnabled} where id=${row!.id}`;
  await planRecording(tx, tenantId, row!.id, body);
  await reserveResources(
    tx,
    {
      id: row!.id,
      tenantId,
      hostId: userId,
      start: body.scheduledStart,
      minutes: body.durationMinutes,
      capacity: body.capacity,
      presenterIds: body.presenterIds,
    },
    body.resourceIds,
  );
  await appendEvent(
    tx,
    tenantId,
    "session.scheduled",
    {
      sessionId: row!.id,
      title: body.title,
      scheduledStart: new Date(body.scheduledStart).toISOString(),
      courseId: body.courseId ?? null,
    },
    `live-sessions/${row!.id}`,
  );
  return repo.toSession((await repo.getSession(tx, row!.id))!);
}

/** Plans a series: one session on each of `starts` (in order), linked as one series. */
export async function scheduleSeries(
  tx: Tx,
  user: Claims,
  body: z.infer<typeof CreateLiveSeriesRequest>,
  starts: string[],
) {
  const { tid: tenantId, sub: userId } = user;
  await lockLive(tx, tenantId);
  await liveActor(tx, user, "teach");
  if (body.courseId && !(await catalog.getCourse(tx, body.courseId))) throw notFound("course");
  const [series] = await tx<
    { id: string }[]
  >`insert into live_series (tenant_id, created_by) values (${tenantId}, ${userId}) returning id`;
  const ids: string[] = [];
  for (const [i, start] of starts.entries()) {
    const [row] = await tx<{ id: string }[]>`
      insert into live_sessions (tenant_id, course_id, title, description, scheduled_start, host_id, duration_minutes, visibility, capacity,
                                 price_cents, currency, recording_mode, series_id, series_index, kind, location, attendance_percent, attendance_minutes)
      values (${tenantId}, ${body.courseId ?? null}, ${body.title}, ${body.description}, ${start}, ${userId}, ${body.durationMinutes},
              ${body.visibility}, ${body.capacity}, ${body.priceCents}, ${body.currency}, ${body.recordingMode}, ${series!.id}, ${i + 1}, ${body.kind}, ${body.location}, ${body.attendancePercent}, ${body.attendanceMinutes})
      returning id
    `;
    await setPresenters(tx, tenantId, row!.id, userId, body.presenterIds);
    await tx`update live_sessions set waitlist_enabled=${body.waitlistEnabled} where id=${row!.id}`;
    await planRecording(tx, tenantId, row!.id, body);
    await reserveResources(
      tx,
      {
        id: row!.id,
        tenantId,
        hostId: userId,
        start,
        minutes: body.durationMinutes,
        capacity: body.capacity,
        presenterIds: body.presenterIds,
      },
      body.resourceIds,
    );
    await appendEvent(
      tx,
      tenantId,
      "session.scheduled",
      {
        sessionId: row!.id,
        title: body.title,
        scheduledStart: new Date(start).toISOString(),
        courseId: body.courseId ?? null,
      },
      `live-sessions/${row!.id}`,
    );
    ids.push(row!.id);
  }
  const out = [];
  for (const id of ids) out.push(repo.toSession((await repo.getSession(tx, id))!));
  return out;
}
