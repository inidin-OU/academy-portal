import { z } from "zod";

/** A session in the path. */
export const IdParams = z.object({ id: z.uuid() });
/** A poll of a session. */
export const PollParams = z.object({ id: z.uuid(), pollId: z.uuid() });
/** A question of a session. */
export const QuestionParams = z.object({ id: z.uuid(), questionId: z.uuid() });
/** Someone in a session. */
export const ParticipantParams = z.object({ id: z.uuid(), userId: z.uuid() });
/** A breakout room of a session, by its number. */
export const RoomParams = z.object({ id: z.uuid(), room: z.coerce.number().int().min(1).max(50) });
