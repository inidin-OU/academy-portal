/** What the route groups of buildApp share: the configuration, the services, and the sign-in pieces several of them hand on. */
import type { FastifyInstance } from "fastify";
import { siteNameOf } from "../auth/invitations.js";
import { TwoStep } from "../auth/mfa.js";
import { Passkeys } from "../auth/passkeys.js";
import { loadSettings, platformPolicy } from "../auth/platform.js";
import { accountSessionIssuer, sessionIssuer } from "../auth/session.js";
import type { Config } from "../config.js";
import type { Services } from "../services.js";

/** Builds the shared pieces once; none of them registers anything. */
export function appContext(app: FastifyInstance, config: Config, services: Services) {
  const people = {
    sql: services.sql,
    redis: services.redis,
    config,
    directory: services.directory,
    identities: services.identities,
    mailer: services.mailer,
  };
  // Authenticator apps and passkey prompts show the name people know from the emails ("Example Academy <…>").
  const siteName = siteNameOf(config);

  const twoStep = new TwoStep({
    sql: services.sql,
    redis: services.redis,
    kms: services.kms,
    issue: sessionIssuer(
      app,
      services.sql,
      services.directory.self.id,
      platformPolicy(services.sql, config.allowSignup),
    ),
    issueAccount: accountSessionIssuer(app, services.sql, services.directory.self.id),
    passkeysOn: async () => (await loadSettings(services.sql, config.allowSignup)).passkeys,
  });
  const passkeys = new Passkeys({ sql: services.sql, redis: services.redis }, config.webUrl, siteName, config.passkeys);
  return { config, services, people, siteName, twoStep, passkeys };
}

export type AppContext = ReturnType<typeof appContext>;
