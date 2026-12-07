/** Registering oneself for a live session and cancelling again; the waiting list follows along. */
import type { z } from "zod";
import type { Locale, RegisterSelfRequest } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { can, type Claims } from "../../auth/plugin.js";
import { canSee } from "./access.js";
import { lockLive, liveActor } from "./logistics-common.js";
import * as repo from "./repo.js";
import { completeWaitlistBooking, leaveWaitlist, reconcileWaitlist } from "./waitlist.js";

/**
 * Registers the signed-in person (with the invite link's code, for a public session, or one they may
 * see); returns whether it is new and what the confirmation email needs.
 */
export async function registerSelf(tx: Tx, user: Claims, id: string, body: z.infer<typeof RegisterSelfRequest>) {
  await lockLive(tx, user.tid);
  const current = await liveActor(tx, user);
  const s = await repo.getSession(tx, id, user.sub);
  if (s?.viewerRemoved) throw new HttpError(403, "removed", "you were removed from this session");
  const viaInvite = Boolean(s && body.invite && body.invite === s.inviteCode);
  if (!s || s.invitees || !(viaInvite || s.visibility === "public" || canSee(s, current)))
    throw notFound("live session");
  // Paid sessions: through checkout (POST /v1/live-sessions/:id/checkout), unless already paid for.
  if (s.priceCents !== null && !s.viewerRegistered && !can(current, "teach"))
    throw new HttpError(402, "payment_required", "this session has to be booked first");
  const isNew = await repo
    .register(tx, { s, userId: user.sub, source: viaInvite ? "invite" : "catalog" })
    .catch((err: unknown) => {
      if (err instanceof repo.RegistrationError)
        throw new HttpError(
          409,
          err.code,
          err.code === "full"
            ? "this session is fully booked"
            : err.code === "cancelled"
              ? "this session was cancelled"
              : "this session has ended",
        );
      throw err;
    });
  const [person] = await tx<
    { id: string; email: string; name: string; locale: Locale | null }[]
  >`select id, email, name, locale from users where id = ${user.sub}`;
  const [org] = await tx<{ name: string }[]>`select name from tenants where id = ${user.tid}`;
  const dates = (await repo.seriesSessions(tx, s)).filter((d) => d.status === "scheduled" || d.status === "live");
  await completeWaitlistBooking(tx, s, user.sub);
  await reconcileWaitlist(tx, s);
  return { s, isNew, person: person!, organisation: org!.name, dates };
}

/** Cancels one's own registration (for a series: for all its dates). */
export async function unregister(tx: Tx, user: Claims, id: string) {
  await lockLive(tx, user.tid);
  await liveActor(tx, user);
  const s = await repo.getSession(tx, id, user.sub);
  if (!s) throw notFound("session");
  await tx`
  update live_registrations set status = 'cancelled', cancelled_at = now()
  where user_id = ${user.sub} and status = 'active'
    and session_id in (
      select x.id from live_sessions s join live_sessions x on x.id = s.id or (s.series_id is not null and x.series_id = s.series_id) where s.id = ${id}
    )
  `;
  await leaveWaitlist(tx, s, user.sub, true);
}
