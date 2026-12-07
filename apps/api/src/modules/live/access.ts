import type { Tx } from "../../db/client.js";
import { HttpError, forbidden, notFound } from "../../errors.js";
import { can, type Claims } from "../../auth/plugin.js";
import { lockLive, liveActor } from "./logistics-common.js";
import * as repo from "./repo.js";

/**
 * Who may see a session: a mentoring workspace's room only its two members (the host and the
 * invitee, admins not); other invite-only sessions the host, invitees and admins; otherwise anyone
 * for standalone sessions, else the course's audience.
 */
export const canSee = (s: repo.SessionRecord, user: Claims) => {
  if (s.viewerRemoved) return false;
  if (s.mentoringWorkspaceId) return s.hostId === user.sub || (s.invitees ?? []).includes(user.sub);
  if (s.invitees) return s.hostId === user.sub || s.invitees.includes(user.sub) || can(user, "manageOrg");
  if (can(user, "teach") || s.viewerRegistered || s.viewerPresenter) return true;
  // Invite-only sessions: only with the link (which registers people).
  if (s.visibility === "invite") return false;
  return s.courseAccessible;
};

/** The host and tenant admins lead a session: start and end it, record it, choose its presenters. */
export const isModerator = (s: repo.SessionRecord, user: Claims) => s.hostId === user.sub || can(user, "manageOrg");

/** Loads a session the caller may see, inside a tenant transaction. */
export async function visible(tx: Tx, user: Claims, id: string) {
  const s = await repo.getSession(tx, id, user.sub);
  if (s?.viewerRemoved) throw new HttpError(403, "removed", "you were removed from this session");
  if (!s || !canSee(s, user)) throw notFound("live session");
  return s;
}

/** Only the host and admins: start, end, recording, choosing presenters. */
export async function led(tx: Tx, user: Claims, id: string) {
  await lockLive(tx, user.tid);
  user = await liveActor(tx, user);
  const s = await visible(tx, user, id);
  if (!s.invitees && !can(user, "teach") && !can(user, "manageOrg")) throw forbidden();
  if (!isModerator(s, user)) throw forbidden();
  return s;
}

/** Whether someone takes part in the session as a presenter. */
export const isPresenter = async (tx: Tx, sessionId: string, userId: string) =>
  (await repo.participants(tx, sessionId)).some((p) => p.userId === userId && p.role === "presenter");

/** The host, admins and presenters moderate: people, polls, Q&A, breakouts. */
export async function moderated(tx: Tx, user: Claims, id: string) {
  const s = await visible(tx, user, id);
  if (!isModerator(s, user) && !(await isPresenter(tx, id, user.sub))) throw forbidden();
  return s;
}

/** Refuses unless the session is live now. */
export const requireLive = (s: repo.SessionRecord) => {
  if (s.status !== "live") throw new HttpError(409, "not_live", "the session is not live");
};

/**
 * Someone a moderator may act on: present, not the host, not oneself; presenters only
 * by the host or an admin. Returns the session and the person.
 */
export async function moderate(tx: Tx, user: Claims, id: string, userId: string) {
  const s = await moderated(tx, user, id);
  requireLive(s);
  const target = (await repo.participants(tx, id)).find((p) => p.userId === userId);
  if (!target) throw notFound("participant");
  if (target.role === "host" || userId === user.sub)
    throw new HttpError(409, "not_moderatable", "the host and you yourself can't be moderated");
  if (target.role === "presenter" && !isModerator(s, user)) throw forbidden();
  return { s, target };
}
