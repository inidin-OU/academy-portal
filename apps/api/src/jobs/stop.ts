// Ends the background workers startWorkers started, in the order they always stopped in.
import type { OutboxRelay } from "../events/relay.js";
import type { MediaPipeline } from "../media/pipeline.js";
import type { PrincipalResolver } from "../knowledge/principals.js";
import type { PlaythroughRunner } from "../labs/playthrough.js";
import type { Services } from "../services.js";
import type { JobHandles } from "./context.js";
import type { startSecretReminders } from "./accounts.js";
import type { startMonthlyReports, startCourseOffers, startOrganisationPlans, startPremium } from "./billing.js";
import type { startCompanion, startModels, startPushWaker } from "./companion.js";
import type { startConsumers } from "./consumers.js";
import type { startCourseOrders } from "./courses.js";
import type { startCreativeRelay, startCreativeWork } from "./creative.js";
import type { startTeamSync } from "./directories.js";
import type { startErasures } from "./erasure.js";
import type { startIntegrationRunners } from "./integrations.js";
import type { startKits } from "./kits.js";
import type { startCourseFreshness, startKnowledge } from "./knowledge.js";
import type { startLiveWaitlists, startRelaySessionSweeps } from "./live.js";
import type { startPlatformJobs } from "./platform.js";
import type { startPrivacyRequestMail } from "./privacy.js";
import type { startRetention } from "./retention.js";
import type { startServiceCheck } from "./server-status.js";
import type { startStorageSweeps } from "./storage.js";
import type { startHourlyTrainings, startTrainings } from "./trainings.js";
import type { startTrashAndAppSync } from "./trash.js";

/** What the jobs of startWorkers returned, for stopWorkers. Jobs whose timers are never cleared are not here. */
export interface WorkerHandles {
  relay: OutboxRelay;
  media: MediaPipeline;
  erasure: JobHandles<typeof startErasures>;
  consumers: JobHandles<typeof startConsumers>;
  creativeRelay: JobHandles<typeof startCreativeRelay>;
  storage: JobHandles<typeof startStorageSweeps>;
  noticesTimer: NodeJS.Timeout;
  relaySessions: JobHandles<typeof startRelaySessionSweeps>;
  mediaProxyTimer: NodeJS.Timeout;
  trash: JobHandles<typeof startTrashAndAppSync>;
  models: JobHandles<typeof startModels>;
  push: JobHandles<typeof startPushWaker>;
  addressTimer: NodeJS.Timeout;
  creative: JobHandles<typeof startCreativeWork>;
  companion: JobHandles<typeof startCompanion>;
  orders: JobHandles<typeof startCourseOrders>;
  audioTimer: NodeJS.Timeout;
  integrations: JobHandles<typeof startIntegrationRunners>;
  knowledge: JobHandles<typeof startKnowledge>;
  kits: JobHandles<typeof startKits>;
  playthroughs: PlaythroughRunner;
  platform: JobHandles<typeof startPlatformJobs>;
  freshness: JobHandles<typeof startCourseFreshness>;
  fitTimer: NodeJS.Timeout | undefined;
  reminders: JobHandles<typeof startSecretReminders>;
  trainings: JobHandles<typeof startTrainings>;
  privacyMail: JobHandles<typeof startPrivacyRequestMail>;
  waitlists: JobHandles<typeof startLiveWaitlists>;
  offers: JobHandles<typeof startCourseOffers>;
  premium: JobHandles<typeof startPremium>;
  orgPlans: JobHandles<typeof startOrganisationPlans>;
  reportTimer: JobHandles<typeof startMonthlyReports>;
  readersTimer: NodeJS.Timeout;
  retention: JobHandles<typeof startRetention>;
  hourly: JobHandles<typeof startHourlyTrainings>;
  principals: PrincipalResolver;
  serviceCheck: JobHandles<typeof startServiceCheck>;
  teamSync: JobHandles<typeof startTeamSync>;
}

/**
 * Stops the workers in the order they always stopped in, which is not the order they started in:
 * the sweeps that may be running are awaited at these points. The two helpers only clear timers
 * (nothing is awaited in them), so they keep that order exactly.
 */
export async function stopWorkers(services: Services, h: WorkerHandles): Promise<void> {
  clearInterval(h.waitlists.waitlistTimer);
  await h.waitlists.waitlistSweep();
  clearInterval(h.privacyMail.privacyMailTimer);
  await h.privacyMail.privacyMailSweep();
  h.companion.companionJobs.stop();
  h.companion.companionRadar.stop();
  h.orders.stopOrderJobs();
  clearInterval(h.orders.ordersTimer);
  clearInterval(h.audioTimer);
  clearInterval(h.offers.offerTimer);
  clearInterval(h.premium.premiumTimer);
  clearInterval(h.orgPlans.orgTimer);
  clearTimeout(h.orgPlans.usageFirst);
  clearInterval(h.orgPlans.usageTimer);
  clearInterval(h.reportTimer);
  await h.orgPlans.orgSweep();
  await h.orgPlans.usageSweep();
  clearInterval(h.readersTimer);
  await h.offers.offerSweep();
  await h.premium.premiumSweep();
  clearTimeout(h.retention.retentionFirst);
  clearInterval(h.retention.retentionTimer);
  clearTimeout(h.retention.rekeyFirst);
  clearInterval(h.retention.rekeyTimer);
  await h.retention.retentionSweep();
  clearInterval(h.hourly.hrWebhookTimer);
  await h.hourly.hrWebhookSweep();
  clearInterval(h.erasure.erasureTimer);
  await h.erasure.erasureSweep();
  clearHousekeepingTimers(h);
  await h.push.stopWaker();
  h.push.pushConn.disconnect();
  await h.trash.trashSweep();
  clearInterval(h.creative.creativeCopyTimer);
  await Promise.all([h.creative.creativeSweep(), h.creativeRelay.creativeRelay(), h.creative.creativeCopy()]);
  clearScheduledTimers(h);
  await services.labs.stop();
  await h.integrations.aiVideo.stop();
  await h.integrations.providerDeletions.stop();
  await h.integrations.courseTranslations.stop();
  await h.knowledge.knowledge.stop();
  await h.knowledge.knowledgeJobs.stop();
  await h.knowledge.embedder.stop();
  await h.kits.kitFactory.stop();
  h.kits.kitSources.stop();
  await h.playthroughs.stop();
  await h.platform.platformJobs.stop();
  await h.platform.maintenanceMail.stop();
  await h.freshness.revisions.stop();
  await h.principals.stop();
  await h.media.stop();
  await services.webhooks.stop();
  await h.relay.stop();
  const c = h.consumers;
  await c.activity.stop();
  await c.assist.stop();
  await c.adaptivity.stop();
  await c.grades.stop();
  c.gradesConn.disconnect();
  await c.cmi5.stop();
  c.cmi5Conn.disconnect();
  await c.badges.stop();
  await c.certificates.stop();
  c.badgesConn.disconnect();
  c.consumerConn.disconnect();
  c.assistConn.disconnect();
  c.adaptivityConn.disconnect();
}

function clearHousekeepingTimers(h: WorkerHandles) {
  clearInterval(h.creative.creativeTimer);
  clearInterval(h.creativeRelay.creativeRelayTimer);
  clearInterval(h.storage.partialsTimer);
  clearInterval(h.addressTimer);
  clearInterval(h.storage.communityFilesTimer);
  clearInterval(h.storage.lessonPicturesTimer);
  clearInterval(h.noticesTimer);
  clearInterval(h.relaySessions.relayTimer);
  clearInterval(h.relaySessions.relayChargeTimer);
  clearInterval(h.mediaProxyTimer);
  clearTimeout(h.trash.trashFirst);
  clearInterval(h.trash.trashTimer);
  clearTimeout(h.models.modelsFirst);
  clearInterval(h.trash.appSyncTimer);
  clearInterval(h.models.modelsTimer);
}

function clearScheduledTimers(h: WorkerHandles) {
  clearInterval(h.fitTimer);
  clearTimeout(h.reminders.remindFirst);
  clearInterval(h.reminders.remindTimer);
  clearTimeout(h.trainings.trainingsFirst);
  clearInterval(h.hourly.trainingsTimer);
  clearTimeout(h.serviceCheck.sampleFirst);
  clearInterval(h.serviceCheck.sampleTimer);
  clearInterval(h.serviceCheck.handshakeTimer);
  clearTimeout(h.teamSync.syncFirst);
  clearInterval(h.teamSync.syncTimer);
  clearInterval(h.freshness.freshnessTimer);
  clearInterval(h.freshness.uploadsTimer);
}
