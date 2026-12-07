/** Live sessions with the console's RTC targets (ADR 0477): sessions, resources, waitlists, attendance and captions. */
import type { FastifyInstance } from "fastify";
import { attendanceRoutes, attendanceWebhookRoutes } from "../modules/live/attendance-routes.js";
import { captionRoutes } from "../modules/live/captions.js";
import { resourceRoutes } from "../modules/live/resources.js";
import { liveRoutes } from "../modules/live/routes.js";
import { waitlistRoutes } from "../modules/live/waitlist-routes.js";
import { rtcOf } from "../realtime/rtc-targets.js";
import type { AppContext } from "./context.js";

export async function registerLive(app: FastifyInstance, c: AppContext) {
  const { config, services } = c;
  // The console's RTC targets (ADR 0477), read and probed every minute by the settings' job (jobs/settings.ts).
  const rtc = rtcOf(services, config);
  await app.register(liveRoutes, { ...services, config, rtc });
  await app.register(resourceRoutes, { sql: services.sql });
  await app.register(waitlistRoutes, { sql: services.sql });
  await app.register(attendanceRoutes, { sql: services.sql, config, mailer: services.mailer });
  await app.register(attendanceWebhookRoutes, { sql: services.sql, rtc });
  await app.register(captionRoutes, {
    sql: services.sql,
    redis: services.redis,
    hub: services.hub,
    keyring: services.keyring,
    config,
    speech: services.speech,
  });
}
