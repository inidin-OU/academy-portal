/** Identity, people, signing in, passkeys, email changes, privacy and person rights, unsubscribing, security, and classes. */
import type { FastifyInstance } from "fastify";
import { emailChangeRoutes } from "../modules/auth/email.js";
import { passkeyMoveRoutes } from "../modules/auth/passkey-move.js";
import { authRoutes } from "../modules/auth/routes.js";
import { securityRoutes } from "../modules/auth/security.js";
import { myClassRoutes } from "../modules/classes/mine.js";
import { classRoutes } from "../modules/classes/routes.js";
import { peopleRoutes } from "../modules/identity/people.js";
import { identityRoutes } from "../modules/identity/routes.js";
import { personRightsRoutes } from "../modules/person-rights/routes.js";
import { privacyRequestRoutes } from "../modules/privacy-requests/routes.js";
import { unsubscribeRoutes } from "../modules/unsubscribe/routes.js";
import type { AppContext } from "./context.js";

/** Registers the account routes: sign-in methods, the unsubscribe link, security and classes. */
export async function registerAccounts(app: FastifyInstance, c: AppContext) {
  const { config, services, people, siteName, twoStep, passkeys } = c;
  await app.register(identityRoutes, people);
  await app.register(peopleRoutes, { ...people, redis: services.redis });
  await app.register(authRoutes, { ...people, redis: services.redis, twoStep, passkeys });
  await app.register(passkeyMoveRoutes, { sql: services.sql, passkeys });
  // A platform account changes its own email address, confirmed from the new one (ADR 0304).
  await app.register(emailChangeRoutes, { ...people, redis: services.redis, twoStep, passkeys });
  await app.register(privacyRequestRoutes, {
    sql: services.sql,
    redis: services.redis,
    identities: services.identities,
  });
  await app.register(personRightsRoutes, {
    sql: services.sql,
    redis: services.redis,
    mailer: services.mailer,
    config,
    store: services.store,
  });
  // The unsubscribe link of promotional emails, without signing in (ADR 0297).
  await app.register(unsubscribeRoutes, {
    sql: services.sql,
    redis: services.redis,
    store: services.store,
    keys: config.keys.unsubscribe,
  });
  await app.register(securityRoutes, {
    sql: services.sql,
    redis: services.redis,
    twoStep,
    passkeys,
    mailer: services.mailer,
    webUrl: config.webUrl,
    issuer: siteName,
    allowSignup: config.allowSignup,
  });
  await app.register(classRoutes, people);
  await app.register(myClassRoutes, { sql: services.sql });
}
