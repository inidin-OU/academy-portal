/**
 * Builds the API: one Fastify instance with every route, registered in a fixed order by the groups in
 * register/ (each a file of its own; the order of the calls below is the order the routes always had).
 */
import Fastify, { LogController, type FastifyInstance } from "fastify";
import { takeMediaPass } from "./auth/media-session.js";
import type { Config } from "./config.js";
import { genReqId, loggerOptions, type OpsEvent } from "./http/log-redaction.js";
import { installRequestContext, logContext } from "./logging/context.js";
import type { Services } from "./services.js";
import { appContext } from "./register/context.js";
import { registerBasics } from "./register/basics.js";
import { registerSignIn } from "./register/sign-in.js";
import { registerOps } from "./register/ops.js";
import { registerContent } from "./register/content.js";
import { registerAccounts } from "./register/accounts.js";
import { registerCommerce } from "./register/commerce.js";
import { registerIntegrations } from "./register/integrations.js";
import { registerTeaching } from "./register/teaching.js";
import { registerStudio } from "./register/studio.js";
import { registerOrganisation } from "./register/organisation.js";
import { registerLive } from "./register/live.js";
import { registerAi } from "./register/ai.js";
import { registerLabs } from "./register/labs.js";
import { registerLms } from "./register/lms.js";
import { registerKnowledge } from "./register/knowledge.js";
import { registerWorkforce } from "./register/workforce.js";
import { registerCompliance } from "./register/compliance.js";

export { APP_API_PER_MINUTE, APP_MEDIA_PER_MINUTE } from "./register/sign-in.js";

/**
 * Builds the API; `onEvent` takes its errors as events for the console's store (logging/events.ts, ADR 0667),
 * `onClientEvent` the errors browsers and the learning app report (logging/client-errors.ts, ADR 0669).
 */
export async function buildApp(
  config: Config,
  services: Services,
  opts: { onEvent?: (event: OpsEvent) => void; onClientEvent?: (event: OpsEvent, count: number) => void } = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    // Routes by their template, errors without row values: no tokens or personal data in the log. Every line in the
    // common format, with its request, job and organisation (ADR 0667).
    logger: loggerOptions(config.logLevel, { component: "portal-api", context: logContext, onEvent: opts.onEvent }),
    // The request's id from nginx (X-Request-Id), checked, or a new one; every line of the request names it.
    genReqId,
    logController: new LogController({ requestIdLogLabel: "requestId" }),
    bodyLimit: 1024 * 1024,
    // Signed media tokens travel in the path and exceed the default 100 characters.
    routerOptions: { maxParamLength: 512 },
    // Behind nginx every request comes from 127.0.0.1: without this, req.ip is the proxy and every
    // per-address limit is one limit for everybody. Only the configured
    // proxies are believed, so a client can't name its own address.
    trustProxy: config.trustProxy,
    // A media pass's address (organisations' own portal domains) goes to the media route in it; the
    // pass itself waits on the request for app.signedInMedia (auth/media-session.ts).
    rewriteUrl: (req) => takeMediaPass(req as { url?: string; mediaPass?: string }),
  });

  // First: every hook and route after it runs in the request's context, and the answer names its id.
  installRequestContext(app);
  const c = appContext(app, config, services);
  await registerBasics(app, c);
  await registerSignIn(app, c);
  await registerOps(app, c, opts.onClientEvent);
  await registerContent(app, c);
  await registerAccounts(app, c);
  await registerCommerce(app, c);
  await registerIntegrations(app, c);
  await registerTeaching(app, c);
  await registerStudio(app, c);
  await registerOrganisation(app, c);
  await registerLive(app, c);
  await registerAi(app, c);
  await registerLabs(app, c);
  await registerLms(app, c);
  await registerKnowledge(app, c);
  await registerWorkforce(app, c);
  await registerCompliance(app, c);

  return app;
}
