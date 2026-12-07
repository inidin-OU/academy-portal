import { hostname } from "node:os";
import { StreamConsumer } from "../events/bus.js";
import { activityHandler } from "../events/activity-consumer.js";
import { assistHandler } from "../ai/assist.js";
import { adaptivityHandler } from "../adaptive/consumer.js";
import { AgsClient, ltiGradesHandler } from "../lti/ags.js";
import { cmi5Handler } from "../modules/cmi5/completion.js";
import { badgeHandler } from "../modules/badges/handler.js";
import { certificateHandler } from "../modules/teams/certificates.js";
import { BadgeIssuer } from "../interop/badges.js";
import type { JobContext } from "./context.js";

/** The Redis-stream consumers, one connection each, started one after the other. */
export async function startConsumers({ services, log, config }: JobContext) {
  // Blocking XREADGROUP calls need their own connection too.
  const consumerConn = services.redis.duplicate();
  const activity = new StreamConsumer(consumerConn, {
    group: "activity-feed",
    consumer: `${hostname()}-${process.pid}`,
    topics: ["identity.v1", "content.v1", "media.v1", "live.session.v1"],
    handler: activityHandler(services.hub),
    log,
  });
  await activity.start();
  const assistConn = services.redis.duplicate();
  const assist = new StreamConsumer(assistConn, {
    group: "ai-assist",
    consumer: `${hostname()}-${process.pid}`,
    topics: ["content.v1", "media.v1", "live.session.v1"],
    handler: assistHandler(services.sql, services.ai, log),
    log,
  });
  await assist.start();
  const adaptivityConn = services.redis.duplicate();
  const adaptivity = new StreamConsumer(adaptivityConn, {
    group: "adaptivity",
    consumer: `${hostname()}-${process.pid}`,
    topics: ["assessment.v1"],
    handler: adaptivityHandler(services.sql, services.hub),
    log,
  });
  await adaptivity.start();
  const gradesConn = services.redis.duplicate();
  const grades = new StreamConsumer(gradesConn, {
    group: "lti-grades",
    consumer: `${hostname()}-${process.pid}`,
    topics: ["learning.v1"],
    handler: ltiGradesHandler(services.sql, new AgsClient(services.toolKeys)),
    log,
  });
  await grades.start();
  const cmi5Conn = services.redis.duplicate();
  const cmi5 = new StreamConsumer(cmi5Conn, {
    group: "cmi5",
    consumer: `${hostname()}-${process.pid}`,
    topics: ["learning.v1"],
    handler: cmi5Handler(services.sql, services.kms),
    log,
  });
  await cmi5.start();
  const badgesConn = services.redis.duplicate();
  const badges = new StreamConsumer(badgesConn, {
    group: "badges",
    consumer: `${hostname()}-${process.pid}`,
    topics: ["learning.v1"],
    handler: badgeHandler(services.sql, new BadgeIssuer(services.kms, config.cell.apiUrl), services.hub),
    log,
  });
  await badges.start();
  // Required trainings: a certificate for every completed round.
  const issuer = new BadgeIssuer(services.kms, config.cell.apiUrl);
  const certificatesConn = services.redis.duplicate();
  const certificates = new StreamConsumer(certificatesConn, {
    group: "certificates",
    consumer: `${hostname()}-${process.pid}`,
    topics: ["learning.v1"],
    handler: certificateHandler(services.sql, issuer, { mailer: services.mailer, webUrl: config.webUrl }),
    log,
  });
  await certificates.start();
  return {
    issuer,
    activity,
    assist,
    adaptivity,
    grades,
    cmi5,
    badges,
    certificates,
    consumerConn,
    assistConn,
    adaptivityConn,
    gradesConn,
    cmi5Conn,
    badgesConn,
  };
}
