/**
 * Data access for live sessions. The topics live in repo/; registering and adding material stay here
 * as part of this module's interface.
 */
import type { LiveMaterialKind } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { lockLive } from "./logistics-common.js";
import { placesTaken, queueHasPriority, RegistrationError } from "./repo/places.js";
import { getSession, seriesSessions, type SessionRow } from "./repo/sessions.js";

export { assignRooms, participants, upsertParticipant } from "./repo/participants.js";
export {
  markInRecording,
  myRecordingConsent,
  recordableIds,
  recordingConsent,
  recordingTakesIn,
} from "./repo/consent.js";
export { chat, polls, questions } from "./repo/interaction.js";
export { publicAvailabilities, publicAvailability, publicEvents, toPublicEvent } from "./repo/catalog.js";
export { hasPaidLiveAccess, placesTaken, placesTakenMany, queueHasPriority, RegistrationError } from "./repo/places.js";
export { materialExists, materials, prepared, PRESENTABLE_ITEMS } from "./repo/materials.js";
export { getSession, listSessions, seriesSessions, toSession } from "./repo/sessions.js";

/** A live session as the data layer returns it, with the viewer's view of it. */
export type SessionRecord = SessionRow;

/**
 * A registration to make: who, for which session, through what (`paid`: the place was paid for, so it is kept
 * even if the session filled up meanwhile; `fromWaitlist`: offered from the waiting list, which comes first).
 */
export interface Registration {
  s: SessionRow;
  userId: string;
  source: "catalog" | "invite" | "purchase";
  paid?: boolean;
  fromWaitlist?: boolean;
}

/** A material to put on a session's list, and who adds it. */
export interface NewMaterial {
  tenantId: string;
  sessionId: string;
  kind: LiveMaterialKind;
  id: string;
  userId: string;
}

/**
 * Registers for a session, or for every date of its series that hasn't ended (one registration
 * covers a series). Returns whether anything was new.
 */
export async function register(tx: Tx, registration: Registration): Promise<boolean> {
  const { userId, source, paid = false, fromWaitlist = false } = registration;
  let s = registration.s;
  await lockLive(tx, s.tenantId);
  s = (await getSession(tx, s.id, userId))!;
  if (s.status === "ended" && !paid) throw new RegistrationError("ended");
  if (s.status === "cancelled") throw new RegistrationError("cancelled");
  if (!s.seriesId) return registerOne(tx, { s, userId, source, paid, fromWaitlist });
  let added = false;
  for (const part of await seriesSessions(tx, s)) {
    if ((part.status === "ended" || part.status === "cancelled") && part.id !== s.id) continue;
    added = (await registerOne(tx, { s: part, userId, source, paid, fromWaitlist })) || added;
  }
  return added;
}

/**
 * Registers someone for a session (again, if they had cancelled). Refused when the session is
 * over or full; registering twice is fine. Returns whether this was a new registration.
 * `paid`: the place was paid for, so it is kept even if the session filled up meanwhile.
 */
export async function registerOne(tx: Tx, registration: Registration): Promise<boolean> {
  const { userId, source, paid = false, fromWaitlist = false } = registration;
  let s = registration.s;
  await lockLive(tx, s.tenantId);
  s = (await getSession(tx, s.id, userId))!;
  if (s.status === "cancelled" || (s.status === "ended" && !paid)) throw new RegistrationError(s.status);
  // One registration at a time per session, so the capacity holds under load.
  await tx`select pg_advisory_xact_lock(hashtext(${`live-registration:${s.id}`}))`;
  const [existing] = await tx<
    { status: string }[]
  >`select status from live_registrations where session_id = ${s.id} and user_id = ${userId}`;
  if (existing?.status === "active") return false;
  if (!paid && !fromWaitlist && (await queueHasPriority(tx, s, userId))) throw new RegistrationError("full");
  if (s.capacity !== null && !paid && (await placesTaken(tx, s.id, userId)) >= s.capacity)
    throw new RegistrationError("full");
  await tx`
    insert into live_registrations (tenant_id, session_id, user_id, source) values (${s.tenantId}, ${s.id}, ${userId}, ${source})
    on conflict (session_id, user_id) do update set status = 'active', source = excluded.source, created_at = now(), cancelled_at = null
  `;
  return true;
}

/** Adds to the end of the list (nothing happens if it is there already). */
export async function addMaterial(tx: Tx, material: NewMaterial): Promise<void> {
  const { tenantId, sessionId, kind, id, userId } = material;
  await tx`
    insert into live_session_materials (tenant_id, session_id, kind, ref_id, position, added_by)
    values (${tenantId}, ${sessionId}, ${kind}, ${id},
      (select coalesce(max(position), -1) + 1 from live_session_materials where session_id = ${sessionId}), ${userId})
    on conflict do nothing
  `;
}
