import { expireUploads, noticeHeldUploads } from "../knowledge/uploads.js";
import { pictureDescriber, recordingTranscriber } from "../knowledge/describe.js";
import { decorationMemory } from "../knowledge/picture-memory.js";
import { KnowledgeAnalyser } from "../knowledge/analyse.js";
import { KnowledgeJobRunner } from "../knowledge/topics.js";
import { compareDocument } from "../knowledge/compare.js";
import { LessonRevisionRunner, notifyCourseAuthors, scanCourseSources } from "../knowledge/freshness.js";
import { KnowledgeEmbedder } from "../knowledge/embed.js";
import type { JobContext } from "./context.js";
import { inRegionOf } from "../ai/region.js";

/** Organisations' knowledge: what the intake describes and hears, the analyser, its jobs and the embedder. */
export function startKnowledge({ services, log, config }: JobContext) {
  // Pictures in organisations' documents are described by their own model (ADR 0398); a logo it called
  // decoration once isn't sent again for that organisation (ADR 0541).
  services.intake.describePicturesWith(pictureDescriber(services.ai, log, decorationMemory(services.redis)));
  // Recordings in organisations' knowledge sources, heard by their own speech recognition only (ADR 0399).
  services.intake.transcribeRecordingsWith(recordingTranscriber(services.speech));
  // People in passages are found locally first, without budget (ADR 0470): services.names.
  const knowledge = new KnowledgeAnalyser({ ...services, gateway: services.ai, log });
  knowledge.start(config.knowledge.workers);
  const knowledgeJobs = new KnowledgeJobRunner({
    sql: services.sql,
    keyring: services.keyring,
    gateway: services.ai,
    log,
  });
  if (config.knowledge.workers > 0) knowledgeJobs.start();
  const embedder = new KnowledgeEmbedder({
    sql: services.sql,
    keyring: services.keyring,
    gateway: services.ai,
    vectors: services.vectors,
    embeddings: services.embeddings,
    log,
    // Near-duplicates and contradiction candidates, once a document has its vector.
    onEmbedded: (tenantId, documentId) =>
      inRegionOf(services.sql, tenantId, () => compareDocument(services.sql, tenantId, documentId)),
  });
  if (config.knowledge.workers > 0) embedder.start();
  return { knowledge, knowledgeJobs, embedder };
}

/** Courses drafted from knowledge stay current, and uploads that are due go; both every ten minutes. */
export function startCourseFreshness({ services, log, config }: JobContext) {
  // Courses drafted from knowledge stay current (ADR 0019): lessons whose sources changed are flagged
  // and their authors told; revisions are drafted on request.
  const revisions = new LessonRevisionRunner({
    sql: services.sql,
    keyring: services.keyring,
    gateway: services.ai,
    vectors: services.vectors,
    embeddings: services.embeddings,
    log,
  });
  if (config.knowledge.workers > 0) revisions.start();
  const freshness = () =>
    void scanCourseSources(services.sql)
      .then(() =>
        notifyCourseAuthors({
          sql: services.sql,
          mailer: services.mailer,
          hub: services.hub,
          webUrl: config.webUrl,
          log,
        }),
      )
      .catch((err) => log.error({ err }, "course freshness check failed"));
  const freshnessTimer = setInterval(freshness, 10 * 60_000);
  freshnessTimer.unref();
  // Uploads (ADR 0400): trainers' uploads left undecided and text licensed for analysis only go when due; administrators hear of waiting uploads once a day.
  const uploadsDue = () =>
    void expireUploads({ sql: services.sql, mailer: services.mailer, webUrl: config.webUrl, log })
      .then(() => noticeHeldUploads({ sql: services.sql, mailer: services.mailer, webUrl: config.webUrl, log }))
      .catch((err) => log.error({ err }, "knowledge uploads check failed"));
  const uploadsTimer = setInterval(uploadsDue, 10 * 60_000);
  uploadsTimer.unref();
  return { revisions, freshnessTimer, uploadsTimer };
}
