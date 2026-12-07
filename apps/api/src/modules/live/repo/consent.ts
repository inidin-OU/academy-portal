/** Consent to being recorded (ADR 0309): each person's decision, and who a running recording may take in. */
import type { MyRecordingConsent, ParticipantRole, RecordingScope } from "@academy/contracts";
import type { Tx } from "../../../db/client.js";
import type { SessionRow } from "./sessions.js";

/** Whether a recording would take this person in: everyone, or (presenters only) the host and presenters. */
export const recordingTakesIn = (scope: RecordingScope, role: ParticipantRole) =>
  scope === "consenting" || role !== "attendee";

interface ConsentRow {
  id: string;
  decision: "agreed" | "declined";
  decidedAt: Date;
  textVersion: string;
  inRecording: boolean;
}

/** My current decision about being recorded in a session, if any. */
export async function recordingConsent(tx: Tx, sessionId: string, userId: string): Promise<ConsentRow | undefined> {
  const [row] = await tx<ConsentRow[]>`
    select id, decision, decided_at, text_version, in_recording from live_recording_consents
    where session_id = ${sessionId} and user_id = ${userId} and ended_at is null`;
  return row;
}

/** What a participant is told about their own choice. */
export async function myRecordingConsent(
  tx: Tx,
  s: SessionRow,
  userId: string,
  role: ParticipantRole | null,
): Promise<MyRecordingConsent> {
  const row = await recordingConsent(tx, s.id, userId);
  const [was] = await tx<{ inRecording: boolean; organisation: string }[]>`
    select (select bool_or(in_recording) from live_recording_consents where session_id = ${s.id} and user_id = ${userId}) as in_recording,
           (select name from tenants where id = ${s.tenantId}) as organisation`;
  return {
    asked: s.recordingMode !== "off" && role !== null && recordingTakesIn(s.recordingScope, role),
    decision: row?.decision ?? null,
    decidedAt: row?.decidedAt.toISOString() ?? null,
    version: row?.decision === "agreed" ? row.textVersion : null,
    inRecording: was?.inRecording ?? false,
    organisation: was?.organisation ?? "",
  };
}

/**
 * Who may be recorded right now: people in the session (not removed) whose current decision is to
 * agree, and whom the way of recording takes in. Everyone else (undecided, declined, withdrawn)
 * stays out of the picture, the sound and the kept transcript.
 */
export async function recordableIds(
  tx: Tx,
  s: Pick<SessionRow, "id" | "recordingMode" | "recordingScope">,
): Promise<string[]> {
  if (s.recordingMode === "off") return [];
  const rows = await tx<{ userId: string }[]>`
    select p.user_id from live_participants p
    join live_recording_consents c on c.session_id = p.session_id and c.user_id = p.user_id and c.ended_at is null and c.decision = 'agreed'
    where p.session_id = ${s.id} and p.removed_at is null
      and (${s.recordingScope} = 'consenting' or p.role in ('host', 'presenter'))
    order by p.user_id`;
  return rows.map((r) => r.userId);
}

/** While the recording runs, everyone it may take in is marked as being in it. */
export async function markInRecording(
  tx: Tx,
  s: Pick<SessionRow, "id" | "recordingMode" | "recordingScope">,
): Promise<void> {
  const ids = await recordableIds(tx, s);
  if (ids.length)
    await tx`update live_recording_consents set in_recording = true where session_id = ${s.id} and ended_at is null and user_id in ${tx(ids)}`;
}
