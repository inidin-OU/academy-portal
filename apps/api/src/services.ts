/** The API's services, built once per process, and the background workers started on top of them. */
import { scanUploadsWith } from "./security/upload-scan.js";
import { ClamdScanner } from "./security/clamav.js";
import { setLearnerPolicy } from "./policy/learner.js";
import { resolveTxt } from "node:dns/promises";
import { Redis } from "ioredis";
import type { FastifyBaseLogger } from "fastify";
import type { Config } from "./config.js";
import { createSql, type Sql } from "./db/client.js";
import { caTls } from "./db/tls.js";
import { RedisStreamPublisher, type EventPublisher } from "./events/bus.js";
import { OutboxRelay } from "./events/relay.js";
import { RealtimeHub } from "./realtime/hub.js";
import { ConnectorRelay } from "./knowledge/relay.js";
import { KnowledgeIntake } from "./knowledge/intake.js";
import { doclingFrom } from "./knowledge/docling.js";
import { nameFinderFrom, type NameFinder } from "./knowledge/names.js";
import { VectorStore } from "./knowledge/vectors.js";
import { EmbeddingsResolver } from "./integrations/embeddings.js";
import { LocalDiskStore, type ObjectStore } from "./storage/store.js";
import { SealedStore } from "./storage/sealed.js";
import { FileKeys, OrganisationFileKeys, okmsWrapper, platformWrapper } from "./crypto/file-keys.js";
import { tenantWrapping } from "./crypto/tenant-wrap.js";
import { MediaPipeline } from "./media/pipeline.js";
import { NoTranscription, type TranscriptionProvider } from "./media/transcription.js";
import { SpeechResolver } from "./integrations/speech.js";
import { botInfoAt } from "./commons/fetch.js";
import { operatorSettings } from "./operator/operator.js";
import { linkBotInfoAt } from "./proxies/linked.js";
import { AiGateway } from "./ai/gateway.js";
import { AiKeys } from "./ai/connections.js";
import { AiRouter, createLlmProvider, LlmResolver, PlatformLlm } from "./ai/resolver.js";
import { CollabServer } from "./collab/server.js";
import type { Sandbox } from "./labs/sandbox.js";
import { RemoteSandbox } from "./labs/remote-sandbox.js";
import { LabSessions } from "./labs/sessions.js";
import { sessionHooks } from "./labs/workplace-queue.js";
import { previewConfigOf } from "./labs/preview.js";
import { projectPreviewLabel } from "./labs/preview-certs.js";
import { LabStates } from "./labs/states.js";
import { GitServer } from "./git/server.js";
import { SessionGit } from "./labs/session-git.js";
import { LabRunner } from "./labs/runner.js";
import { Keyring } from "./crypto/keyring.js";
import { PersonKeyring } from "./crypto/person-keys.js";
import { LocalKms } from "./crypto/kms.js";
import { PlatformStripe } from "./payments/platform-stripe.js";
import { PlatformMollie } from "./payments/platform-mollie.js";
import { PlatformMangopay } from "./payments/platform-mangopay.js";
import { PlatformAdyen } from "./payments/platform-adyen.js";
import { PlatformViva } from "./payments/platform-viva.js";
import { PlatformContentCredentials } from "./media/platform-content-credentials.js";
import { keepContentCredentialsLog } from "./media/content-credentials-log.js";
import { CellDirectory } from "./cells/directory.js";
import { IdentityDirectory } from "./cells/identities.js";
import { DomainDirectory } from "./cells/domains.js";
import type { Mailer } from "./mail/mailer.js";
import { RoutedMailer } from "./mail/routing.js";
import { mailSnapshot, notReady } from "./mail/settings.js";
import { ToolKeys } from "./lti/keys.js";
import { WebhookDispatcher } from "./webhooks/delivery.js";
import { listenForRevocations } from "./auth/revocation-bus.js";
import type { JobContext } from "./jobs/context.js";
import { startErasures } from "./jobs/erasure.js";
import { startConsumers } from "./jobs/consumers.js";
import { startCreativeRelay, startCreativeWork } from "./jobs/creative.js";
import { startStorageSweeps } from "./jobs/storage.js";
import { startContentNotices } from "./jobs/notices.js";
import { startLiveWaitlists, startRelaySessionSweeps } from "./jobs/live.js";
import { startMediaPipeline, startMediaProxySweep } from "./jobs/media.js";
import { startTrashAndAppSync } from "./jobs/trash.js";
import { startCompanion, startModels, startPushWaker } from "./jobs/companion.js";
import { startAddressSweep, startRetention } from "./jobs/retention.js";
import { startCourseAudio, startCourseOrders } from "./jobs/courses.js";
import { startLabs, startPlaythroughs } from "./jobs/labs.js";
import { startIntegrationRunners } from "./jobs/integrations.js";
import { startCourseFreshness, startKnowledge } from "./jobs/knowledge.js";
import { startKits } from "./jobs/kits.js";
import { startPlatformJobs } from "./jobs/platform.js";
import { startSecretReminders, startSignInBackfill } from "./jobs/accounts.js";
import { startBktFit } from "./jobs/adaptive.js";
import { startHourlyTrainings, startTrainings } from "./jobs/trainings.js";
import { startPrivacyRequestMail } from "./jobs/privacy.js";
import { startContractNotices, startOrganisationErasures, startOrganisationExports } from "./jobs/organisation.js";
import {
  startBetaPlanEnds,
  startCommissionCorrections,
  startCourseOffers,
  startDsaCount,
  startMonthlyReports,
  startOrganisationPlans,
  startPremium,
  startTermChanges,
} from "./jobs/billing.js";
import { startSettingsReaders } from "./jobs/settings.js";
import { startDirectories, startTeamSync } from "./jobs/directories.js";
import { startServiceCheck } from "./jobs/server-status.js";
import { stopWorkers, type WorkerHandles } from "./jobs/stop.js";
import { failedWith } from "./logging/ignored.js";

/** DNS lookups for domain proofs (replaced in tests). */
export interface TxtResolver {
  resolveTxt(name: string): Promise<string[][]>;
}

/** Everything the routes and workers use, created once per process by createServices. */
export interface Services {
  /** Maintenance windows (ADR 0284): the lock every request and the background work follow. */
  maintenance: Maintenance;
  portals: PortalDirectory;
  identities: IdentityDirectory;
  /** Proven email domains of company sign-ins, across cells. */
  domains: DomainDirectory;
  dns: TxtResolver;
  mailer: Mailer;
  sql: Sql;
  redis: Redis;
  hub: RealtimeHub;
  publisher: EventPublisher;
  store: ObjectStore;
  /** The file key of the stored files (ADR 0448); null where they aren't encrypted. */
  fileKeys: FileKeys | null;
  transcriber: TranscriptionProvider;
  /** Each organisation's speech recognition (its own, else the platform's). */
  speech: SpeechResolver;
  /** Providers' preview pictures and sounds through the API (ADR 0336). */
  mediaProxy: MediaProxy;
  /** Policy around every model call, with each organisation's own language model (and the platform's for the companion). */
  ai: AiGateway;
  /** The AI connections behind `ai` and `embeddings` (ADR 0109). */
  aiRouter: AiRouter;
  /** The course factory's shared knowledge base and its web search (ADR 0123). */
  commons: { store: CommonsStore; search: PlatformSearch; apis: KnowledgeApis; providers: KnowledgeProviders };
  /** The platform's proxies for sites that block the server's address, per area (ADR 0169, 0207). */
  proxies: PlatformProxies;
  collab: CollabServer;
  sandbox: Sandbox;
  /** Whether the lab's code goes to lab nodes (always, but in tests that give a sandbox of their own). */
  labsOnNodes: boolean;
  labs: LabRunner;
  /** Sessions of projects in a lab environment (ADR 0184). */
  labSessions: LabSessions;
  /** Saved states of lab projects (ADR 0187). */
  labStates: LabStates;
  /** The Git area's repositories and git itself (ADR 0188). */
  git: GitServer;
  /** Git in lab sessions (ADR 0195). */
  sessionGit: SessionGit;
  keyring: Keyring;
  /** Keys of one person each, for what they write with the AI companion (ADR 0138). */
  personKeys: PersonKeyring;
  directory: CellDirectory;
  toolKeys: ToolKeys;
  /** Platform key service: seals platform-held secrets (e.g. LMS tokens). */
  kms: LocalKms;
  /** The platform's Stripe account from the database, kept in config.stripe (ADR 0200). */
  platformStripe: PlatformStripe;
  /** The platform's Mollie account from the database, kept in config.mollie (ADR 0205). */
  platformMollie: PlatformMollie;
  /** The platform's Mangopay account from the database, kept in config.mangopay (ADR 0205). */
  platformMangopay: PlatformMangopay;
  /** The platform's Adyen account from the database, kept in config.adyen (ADR 0205). */
  platformAdyen: PlatformAdyen;
  /** The platform's Viva.com accounts from the database, kept in config.viva (ADR 0205). */
  platformViva: PlatformViva;
  platformContentCredentials: PlatformContentCredentials;
  /** Reaches knowledge connectors over their channels, from any node. */
  connectors: ConnectorRelay;
  /** Takes in what connectors deliver (Markdown, files through Docling). */
  intake: KnowledgeIntake;
  /** Finds the people in passages locally, before the organisation's model (ADR 0470); null when not set up. */
  names: NameFinder | null;
  /** pgvector for knowledge search, when installed. */
  vectors: VectorStore;
  /** Each organisation's embeddings model, when it set one up. */
  embeddings: EmbeddingsResolver;
  /** Sends organisations' outgoing webhooks (ADR 0033). */
  webhooks: WebhookDispatcher;
  close(): Promise<void>;
}

/** Where the services log: the console unless the caller passes its logger. */
type ServiceLog = { error(obj: unknown, msg?: string): void; warn(obj: unknown, msg?: string): void };

/**
 * All services, built in one fixed order: connections first, then labs and files, AI and mail, then the
 * services handed out (their properties are constructed in the order they are listed).
 */
export function createServices(
  config: Config,
  log: ServiceLog = console,
  /** Tests only: a sandbox in place of the lab nodes. */
  options: { sandbox?: Sandbox } = {},
): Services {
  const conn = openConnections(config, log);
  const lab = openLabsAndFiles(config, log, options, conn);
  const ai = openAiAndMail(config, log, conn, lab);
  const { sql, redis, control, sub, collab, collabSub, connectors, connectorSub } = conn;
  const { labs } = lab;
  return {
    ...coreServices(config, conn, lab, ai),
    ...knowledgeServices(config, log, conn, lab, ai),
    async close() {
      await labs.stop();
      await collab.shutdown();
      collabSub.disconnect();
      connectors.close();
      connectorSub.disconnect();
      sub.disconnect();
      redis.disconnect();
      await sql.end({ timeout: 5 });
      if (control !== sql) await control.end({ timeout: 5 });
    },
  };
}

/** The databases, Redis with its pub/sub connections, the realtime hub, collaboration, connectors and the KMS. */
function openConnections(config: Config, log: ServiceLog) {
  const sql = createSql(config.databaseUrl, { caFile: config.databaseCaFile });
  keepContentCredentialsLog(sql);
  setLearnerPolicy(config.ai.agePolicy);
  // The readers' User-Agents name the page that explains them: the operator's, else <web app>/bot (ADR 0269).
  const botPage = (url: string) => {
    botInfoAt(url);
    linkBotInfoAt(url);
  };
  botPage(`${config.webUrl.replace(/\/$/, "")}/bot`);
  void operatorSettings(sql).then(
    (o) => o.botInfoUrl && botPage(o.botInfoUrl),
    () => {},
  );
  // The control plane may share the cell's database (single-cell setups) or be its own.
  const control =
    config.controlDatabaseUrl === config.databaseUrl
      ? sql
      : createSql(config.controlDatabaseUrl, { max: 4, caFile: config.databaseCaFile });
  // Over TLS to a db server of its own: its CA for this client only (REDIS_TLS_CA_FILE, ADR 0428); duplicates keep it.
  const redisTls = caTls(config.redisCaFile, "redis");
  const redis = new Redis(config.redisUrl, {
    lazyConnect: false,
    maxRetriesPerRequest: 3,
    ...(redisTls ? { tls: redisTls } : {}),
  });
  // Pub/sub needs a dedicated connection: a subscribed client cannot issue other commands. Watched first:
  // its errors and those of every duplicate go to the log, a line a minute (ADR 0526).
  const sub = watchRedis(redis, log).duplicate();
  const hub = new RealtimeHub(redis, sub);
  // Revocations reach every node's open sockets at once; the hub's connection carries them.
  void listenForRevocations(sub).catch(
    failedWith(
      "auth.revocation-listen",
      "this node doesn't hear revoked sessions: their open sockets stay until they reconnect",
    ),
  );
  // Collaborative documents fan out over their own pub/sub connection.
  const collabSub = redis.duplicate();
  const collab = new CollabServer({ sql, pub: redis, sub: collabSub, log });
  const connectorSub = redis.duplicate();
  const connectors = new ConnectorRelay(redis, connectorSub);
  const kms = new LocalKms(config.kmsMasterKey, config.consoleKmsKey);
  return { sql, control, redis, sub, hub, collabSub, collab, connectorSub, connectors, kms };
}

type Connections = ReturnType<typeof openConnections>;

/** Lab nodes and their sessions, the encrypted file store and the platform's proxies. */
function openLabsAndFiles(config: Config, log: ServiceLog, options: { sandbox?: Sandbox }, conn: Connections) {
  const { sql, hub, kms } = conn;
  // The API runs no code itself: every execution goes to a lab node of its pool (ADR 0182, 0497).
  const labsOnNodes = !options.sandbox;
  const sandbox: Sandbox = options.sandbox ?? new RemoteSandbox({ sql });
  const labs = new LabRunner({ sql, sandbox, hub, log, policy: config.labs });
  // Stored files encrypted at rest (ADR 0448): each with a data key of its own under the file key.
  // The organisations' data keys under the master key, or OVHcloud's KMS with TENANT_KEY_SOURCE=okms (ADR 0618).
  const keyring = new Keyring(kms, tenantWrapping(kms, config.tenantKeys.okms));
  const disk = new LocalDiskStore(config.storageDir);
  const platformFiles = platformWrapper(config.kmsMasterKey);
  const okmsFiles = config.files.okms ? okmsWrapper(config.files.okms) : null;
  const fileKeys = config.files.encrypted
    ? new FileKeys({
        sql,
        preferred: okmsFiles ?? platformFiles,
        wrappers: okmsFiles ? [okmsFiles, platformFiles] : [platformFiles],
        log,
      })
    : null;
  // An organisation's files under its own key from the keyring (its own key service where it has one).
  const store: ObjectStore = fileKeys
    ? new SealedStore(disk, fileKeys, new OrganisationFileKeys({ sql, keyring }))
    : disk;
  const labStates = new LabStates({ sql, store, kms });
  // With single preview certificates a project keeps one preview host, so its certificate is made once (ADR 0186 addendum).
  const preview = previewConfigOf(config);
  const labSessions = new LabSessions({
    sql,
    log,
    enabled: labsOnNodes,
    states: labStates,
    ...(preview?.certificates === "single"
      ? { previewLabel: (projectId: string) => projectPreviewLabel(preview.hostSecret, projectId) }
      : {}),
  });
  // Git in sessions (ADR 0195): origin at the start, the pushes back before the stop.
  const git = new GitServer(config.git);
  const sessionGit = new SessionGit({
    sql,
    sessions: labSessions,
    git,
    log,
    mailHost: new URL(config.webUrl).hostname,
  });
  // Class events kept for a copy go in once its workplace app answers, in the background (ADR 0557).
  labSessions.hooks = sessionHooks(sessionGit, { sql, sessions: labSessions, log });
  const proxies = new PlatformProxies({ sql, kms, hostGapMs: config.commons.fetch.proxyHostGapMs });
  return { labsOnNodes, sandbox, labs, keyring, store, fileKeys, labStates, labSessions, git, sessionGit, proxies };
}

type LabsAndFiles = ReturnType<typeof openLabsAndFiles>;

/** The calendar, AI routing, speech, the malware scanner and the mailer. */
function openAiAndMail(config: Config, log: ServiceLog, conn: Connections, lab: LabsAndFiles) {
  const { sql, kms } = conn;
  const { keyring } = lab;
  // Appointments into Outlook where organisations set it up, and the organiser of invitations (ADR 0091).
  configureCalendar({ sql, keyring, config });
  // The AI connections of the platform and every organisation, per purpose (ADR 0109); development
  // and tests fall back to AI_PROVIDER (fake by default) where nothing is connected.
  const aiRouter = new AiRouter({
    sql,
    keys: new AiKeys({ keyring, kms }),
    effort: config.ai.effort,
    fallback: config.ai.fallback ? createLlmProvider({ ...config.ai.fallback, effort: config.ai.effort }) : null,
  });
  const llm = new LlmResolver(aiRouter);
  const platformLlm = new PlatformLlm(aiRouter);
  // No speech server of this node's own (ASR_* became a provider of the platform's AI).
  const transcriber: TranscriptionProvider = new NoTranscription();
  // One malware scanner for every file (ADR 0394, 0407): knowledge sources and every upload.
  const malwareScanner = config.knowledge.clamdSocket
    ? new ClamdScanner({ address: config.knowledge.clamdSocket })
    : null;
  scanUploadsWith(malwareScanner, log, { required: config.env === "production" });
  // Every mail the way the console's Mail sets (ADR 0452, 0455), read live, each one in the mail log (ADR 0668).
  const mailer = withBranding(
    new RoutedMailer(sql, config.mail.key, {
      keepInMemory: config.env !== "production",
      log,
      ...(config.env === "development" ? { memoryLog: (msg: string) => console.log(`[mail] ${msg}`) } : {}),
    }),
    sql,
    config,
  );
  // Production without any way to send starts (the console may set it a minute later), but says so.
  if (config.env === "production") {
    void mailSnapshot(sql).then(
      (m) => {
        const why = notReady(m, config.mail.key);
        if (why) log.error(`mail can't go out: ${why}; sign-in links and invitations wait until it can`);
      },
      (err: unknown) => log.error({ err }, "the mail settings could not be read"),
    );
  }
  return { aiRouter, llm, platformLlm, transcriber, malwareScanner, mailer };
}

type AiAndMail = ReturnType<typeof openAiAndMail>;

/** The services from maintenance to content credentials, constructed in this order. */
function coreServices(config: Config, conn: Connections, lab: LabsAndFiles, ai: AiAndMail) {
  const { sql, redis, hub, collab, kms } = conn;
  const { store, fileKeys, sandbox, labsOnNodes, labs, labSessions, labStates, git, sessionGit, keyring } = lab;
  const { transcriber, aiRouter, llm, platformLlm } = ai;
  return {
    maintenance: new Maintenance(sql, { enabled: config.maintenance.guard }),
    sql,
    redis,
    hub,
    publisher: new RedisStreamPublisher(redis),
    store,
    fileKeys,
    transcriber,
    speech: new SpeechResolver({ sql, router: aiRouter, platform: transcriber }),
    mediaProxy: new MediaProxy(sql, {
      apiUrl: config.cell.apiUrl,
      secret: config.keys.mediaProxy.key,
      ...config.mediaProxy,
    }),
    ai: new AiGateway(llm, platformLlm, sql, redis, config.ai),
    collab,
    sandbox,
    labsOnNodes,
    labs,
    labSessions,
    labStates,
    git,
    sessionGit,
    keyring,
    personKeys: new PersonKeyring(kms, keyring),
    toolKeys: new ToolKeys(sql, kms),
    kms,
    platformStripe: new PlatformStripe({ sql, kms, config }),
    platformMollie: new PlatformMollie({ sql, kms, config }),
    platformMangopay: new PlatformMangopay({ sql, kms, config }),
    platformAdyen: new PlatformAdyen({ sql, kms, config }),
    platformViva: new PlatformViva({ sql, kms, config }),
    platformContentCredentials: new PlatformContentCredentials({
      sql,
      kms,
      config,
      product: async () => (await operatorSettings(sql)).productName,
    }),
  };
}

/** The services from connectors to webhooks (knowledge, directories, mail), constructed in this order. */
function knowledgeServices(config: Config, log: ServiceLog, conn: Connections, lab: LabsAndFiles, ai: AiAndMail) {
  const { sql, control, connectors, kms } = conn;
  const { store, keyring, proxies } = lab;
  const { aiRouter, malwareScanner, mailer } = ai;
  return {
    connectors,
    vectors: new VectorStore(sql, config.knowledge.vectors),
    embeddings: new EmbeddingsResolver({ router: aiRouter }),
    aiRouter,
    commons: {
      store: new CommonsStore({
        sql,
        embeddings: new EmbeddingsResolver({ router: aiRouter }),
        docling: doclingFrom(config.knowledge),
        log,
        limits: config.commons.fetch,
        proxy: proxies.area("commons"),
      }),
      search: new PlatformSearch({ sql, kms, urls: config.commons.search }),
      apis: new KnowledgeApis({ sql, kms, log }),
      providers: new KnowledgeProviders({ sql, kms, keyring, log }),
    },
    proxies,
    names: nameFinderFrom(config.knowledge),
    intake: new KnowledgeIntake({
      sql,
      keyring,
      docling: doclingFrom(config.knowledge),
      limits: config.knowledge.limits,
      maxFileBytes: config.knowledge.maxFileBytes,
      scanner: malwareScanner,
      scanRequired: config.env === "production",
      // Pictures of own material are kept with their index (ADR 0409).
      store,
      log,
    }),
    directory: new CellDirectory(control, config.cell, config.cells),
    identities: new IdentityDirectory(control, config.identityPepper),
    domains: new DomainDirectory(control),
    portals: new PortalDirectory(control),
    dns: { resolveTxt },
    mailer,
    webhooks: new WebhookDispatcher({ sql, keyring, mailer, config, log }),
  };
}

/** The started background workers: the outbox relay, the media pipeline, and how to stop them all. */
export interface Workers {
  relay: OutboxRelay;
  media: MediaPipeline;
  stop(): Promise<void>;
}

/**
 * Background workers: outbox relay plus the event consumers this service owns. Each job lives in
 * src/jobs/ and is called here in the order the timers and consumers always started in; stopWorkers
 * (src/jobs/stop.ts) ends them in the order they always stopped in.
 */
export async function startWorkers(services: Services, log: FastifyBaseLogger, config: Config): Promise<Workers> {
  const ctx: JobContext = { services, log, config };
  const relay = new OutboxRelay(services.sql, services.publisher, log);
  await services.intake.resume();
  const erasure = await startErasures(ctx);
  const consumers = await startConsumers(ctx);
  const creativeRelay = startCreativeRelay(ctx);
  const storage = startStorageSweeps(ctx);
  const noticesTimer = startContentNotices(ctx);
  const relaySessions = startRelaySessionSweeps(ctx);
  const mediaProxyTimer = startMediaProxySweep(ctx);
  const trash = startTrashAndAppSync(ctx);
  const models = startModels(ctx);
  const push = await startPushWaker(ctx);
  const addressTimer = startAddressSweep(ctx);
  const creative = startCreativeWork(ctx, creativeRelay.creativeRelayTimer);
  relay.start();
  services.webhooks.start();
  const media = startMediaPipeline(ctx);
  const companion = startCompanion(ctx);
  const orders = startCourseOrders(ctx);
  const audioTimer = startCourseAudio(ctx);
  startLabs(ctx);
  const integrations = startIntegrationRunners(ctx);
  const knowledge = startKnowledge(ctx);
  const kits = startKits(ctx);
  const playthroughs = startPlaythroughs(ctx);
  const platform = startPlatformJobs(ctx);
  const freshness = startCourseFreshness(ctx);
  startSignInBackfill(ctx);
  const fitTimer = startBktFit(ctx);
  const reminders = startSecretReminders(ctx);
  const trainings = startTrainings(ctx, consumers.issuer);
  const privacyMail = startPrivacyRequestMail(ctx);
  const waitlists = startLiveWaitlists(ctx);
  const offers = startCourseOffers(ctx);
  startContractNotices(ctx);
  startOrganisationErasures(ctx);
  startTermChanges(ctx);
  startCommissionCorrections(ctx);
  startDsaCount(ctx);
  startOrganisationExports(ctx);
  const premium = startPremium(ctx);
  const orgPlans = startOrganisationPlans(ctx);
  startBetaPlanEnds(ctx);
  const reportTimer = startMonthlyReports(ctx);
  const readersTimer = await startSettingsReaders(ctx);
  const retention = startRetention(ctx, erasure.erasureDeps);
  const hourly = startHourlyTrainings(ctx, trainings);
  const { syncTeams, principals } = startDirectories(ctx);
  const serviceCheck = startServiceCheck(ctx);
  const teamSync = startTeamSync(syncTeams);
  const handles: WorkerHandles = {
    relay,
    media,
    erasure,
    consumers,
    creativeRelay,
    storage,
    noticesTimer,
    relaySessions,
    mediaProxyTimer,
    trash,
    models,
    push,
    addressTimer,
    creative,
    companion,
    orders,
    audioTimer,
    integrations,
    knowledge,
    kits,
    playthroughs,
    platform,
    freshness,
    fitTimer,
    reminders,
    trainings,
    privacyMail,
    waitlists,
    offers,
    premium,
    orgPlans,
    reportTimer,
    readersTimer,
    retention,
    hourly,
    principals,
    serviceCheck,
    teamSync,
  };
  return { relay, media, stop: () => stopWorkers(services, handles) };
}
import { PortalDirectory } from "./cells/portals.js";
import { withBranding } from "./mail/branding.js";
import { configureCalendar } from "./calendar/deliver.js";
import { CommonsStore } from "./commons/store.js";
import { PlatformSearch } from "./commons/search.js";
import { KnowledgeApis } from "./commons/apis.js";
import { KnowledgeProviders } from "./commons/providers.js";
import { PlatformProxies } from "./proxies/platform-proxies.js";
import { Maintenance } from "./ops/maintenance.js";
import { MediaProxy } from "./media/proxy.js";
import { watchRedis } from "./redis-errors.js";
