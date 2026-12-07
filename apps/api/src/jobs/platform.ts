import { PlatformJobRunner } from "../ops/platform-jobs.js";
import { MaintenanceMailer } from "../ops/maintenance-mail.js";
import type { JobContext } from "./context.js";

/** The maintenance mails and the jobs the admin console asks for. */
export function startPlatformJobs({ services, log, config }: JobContext) {
  // Jobs the admin console asks for (ADR 0262): it has no portal accounts and doesn't reach mail, the store, Redis or sessions.
  // Maintenance mails (ADR 0284): announcements, changes and cancellations, in small rounds.
  const maintenanceMail = new MaintenanceMailer({
    sql: services.sql,
    mailer: services.mailer,
    webUrl: config.webUrl,
    log,
  });
  maintenanceMail.start();
  const platformJobs = new PlatformJobRunner({
    sql: services.sql,
    redis: services.redis,
    mailer: services.mailer,
    config,
    identities: services.identities,
    directory: services.directory,
    collab: services.collab,
    store: services.store,
    keyring: services.keyring,
    forgetLabProject: (id) => services.labStates.forget(id),
    materialsProxy: services.proxies.area("materials"),
    knowledgeProviders: services.commons.providers,
    // The platform's own files for the course factory (ADR 0404).
    intake: services.intake,
    kms: services.kms,
    log,
  });
  platformJobs.start();
  return { maintenanceMail, platformJobs };
}
