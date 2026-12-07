/**
 * The mentoring routes: mentors to book, a mentor's profile and slots, bookings and the two people's workspaces.
 * Each group lives in its own file; this registrar builds their shared part once and registers them.
 */
import type { FastifyInstance } from "fastify";
import type { Sql } from "../../db/client.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { Mailer } from "../../mail/mailer.js";
import type { Config } from "../../config.js";
import { mentoringContext } from "./context.js";
import { registerMentorList } from "./mentor-list.js";
import { registerMentorProfile } from "./mentor-profile.js";
import { registerBookings } from "./bookings.js";
import { registerWorkspaces } from "./workspaces.js";

/** Registers the mentor, booking and workspace routes of mentoring (chat, plan, library and the rest register apart). */
export async function mentoringRoutes(
  app: FastifyInstance,
  {
    sql,
    hub,
    keyring,
    webOrigin,
    mailer,
    config,
  }: {
    sql: Sql;
    hub: RealtimeHub;
    keyring: Keyring;
    webOrigin: string;
    mailer?: Mailer;
    config: Pick<Config, "stripe">;
  },
) {
  const ctx = mentoringContext(app, { sql, hub, keyring, webOrigin, mailer, config });
  registerMentorList(app, ctx);
  registerMentorProfile(app, ctx);
  registerBookings(app, ctx);
  registerWorkspaces(app, ctx);
}
