import { z } from "zod";
import { ContentPolicy, type ConnectorManifest, type RunReport, type SettingValue } from "@academy/connector-protocol";
import type { KnowledgeDocType, KnowledgeLocation } from "./knowledge-documents";

// ── Knowledge sources: connectors and their sources (ADR 0016) ────────────

export const connectorModes = ["customer", "hosted"] as const;
export const ConnectorMode = z.enum(connectorModes);
export type ConnectorMode = z.infer<typeof ConnectorMode>;

/** Settings as typed in a form; the connector's manifest decides what they must be. */
const Settings = z.record(z.string().max(64), z.unknown());

export interface KnowledgeConnectorView {
  id: string;
  name: string;
  /** customer: runs where the organisation's sources are; hosted: the portal runs it. */
  mode: ConnectorMode;
  /** The manifest id of the connector kind, e.g. `academy.fileshare`. */
  type: string;
  /** What the connector reported about itself (for hosted ones, the bundled manifest). */
  manifest: ConnectorManifest | null;
  version: string | null;
  /** Its channel is open right now. */
  online: boolean;
  lastSeenAt: string | null;
  hostname: string | null;
  /** Portal-set settings without secrets. */
  settings: Record<string, SettingValue>;
  /** Secret settings that are set (their values are never shown again). */
  secretsSet: string[];
  /** Local settings the connector reports as set where it runs. */
  localStatus: Record<string, boolean>;
  /** Required settings that are missing, by the current manifest. */
  missing: string[];
  tokenPrefix: string;
  revoked: boolean;
  sources: number;
  createdAt: string;
}

export const CreateKnowledgeConnector = z.object({
  name: z.string().trim().min(1).max(120),
  mode: ConnectorMode,
  type: z.string().regex(/^[a-z0-9][a-z0-9.-]{2,63}$/),
  settings: Settings.default({}),
});
export type CreateKnowledgeConnector = z.input<typeof CreateKnowledgeConnector>;

/** A secret left empty keeps its value. */
export const UpdateKnowledgeConnector = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  settings: Settings.optional(),
});
export type UpdateKnowledgeConnector = z.infer<typeof UpdateKnowledgeConnector>;

/** The token is shown once: the connector signs in with it. */
export interface KnowledgeConnectorCreated {
  connector: KnowledgeConnectorView;
  token: string;
}

/** A connector kind the portal knows: bundled with it, with or without the portal running it. */
export interface ConnectorCatalogEntry {
  manifest: ConnectorManifest;
  /** The portal can run it itself (cloud sources). */
  hostable: boolean;
  /** Container image for running it at the organisation. */
  image: string | null;
}

export const knowledgeDocumentStatuses = [
  "awaiting_content",
  "pending",
  "processing",
  "quarantined",
  "ready",
  "review",
  "excluded",
  "skipped",
  "failed",
] as const;
export type KnowledgeDocumentStatus = (typeof knowledgeDocumentStatuses)[number];

export interface KnowledgeSourceView {
  id: string;
  connectorId: string;
  name: string;
  settings: Record<string, SettingValue>;
  contentPolicy: ContentPolicy;
  audience: { all: boolean; classIds: string[] };
  /** Topics of the course factory given this source (ADR 0402); empty: every internal topic reads it, no public one. */
  kitTopicIds: string[];
  syncEveryHours: number;
  paused: boolean;
  nextSyncAt: string;
  lastSyncAt: string | null;
  lastRun: RunReport | null;
  counts: Partial<Record<KnowledgeDocumentStatus, number>>;
  createdAt: string;
}

const Audience = z.object({ all: z.boolean(), classIds: z.array(z.uuid()).max(200).default([]) });
/** Topics of the organisation's course factory a source is given to (ADR 0402). */
const KitTopicIds = z.array(z.uuid()).max(200);

export const CreateKnowledgeSource = z.object({
  connectorId: z.uuid(),
  name: z.string().trim().min(1).max(120),
  settings: Settings.default({}),
  contentPolicy: ContentPolicy.default("files_allowed"),
  audience: Audience.default({ all: true, classIds: [] }),
  kitTopicIds: KitTopicIds.default([]),
  syncEveryHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(6),
  paused: z.boolean().default(false),
});
export type CreateKnowledgeSource = z.input<typeof CreateKnowledgeSource>;

export const UpdateKnowledgeSource = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  settings: Settings.optional(),
  contentPolicy: ContentPolicy.optional(),
  audience: Audience.optional(),
  kitTopicIds: KitTopicIds.optional(),
  syncEveryHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .optional(),
  paused: z.boolean().optional(),
});
export type UpdateKnowledgeSource = z.infer<typeof UpdateKnowledgeSource>;

// ── Uploaded files (ADR 0400): upload areas, the rights question, quarantine ──

/**
 * What the person who uploads says the material is, and so how long its text stays: their own, or
 * licensed for keeping, until the organisation deletes it; licensed for analysis only, at most 90 days.
 */
export const knowledgeUploadOrigins = ["licensed_analysis", "own", "licensed_permanent"] as const;
export const KnowledgeUploadOrigin = z.enum(knowledgeUploadOrigins);
export type KnowledgeUploadOrigin = z.infer<typeof KnowledgeUploadOrigin>;
/** How long text licensed for analysis only stays, at most (days). */
export const ANALYSIS_ONLY_DAYS = 90;
/** How long a trainer's upload waits for an administrator before it is deleted (days). */
export const QUARANTINE_DAYS = 30;

/** An upload area: a knowledge source whose documents people upload, with its audience (ADR 0020). */
export interface KnowledgeUploadAreaView {
  id: string;
  name: string;
  audience: { all: boolean; classIds: string[] };
  /** Topics of the course factory given this area (ADR 0402). */
  kitTopicIds: string[];
  counts: Partial<Record<KnowledgeDocumentStatus, number>>;
  createdAt: string;
}

export const SaveKnowledgeUploadArea = z.object({
  name: z.string().trim().min(1).max(120),
  audience: Audience.default({ all: true, classIds: [] }),
  kitTopicIds: KitTopicIds.default([]),
});
export type SaveKnowledgeUploadArea = z.input<typeof SaveKnowledgeUploadArea>;

/** A file's place in its upload: folders below the chosen one, then its name ("Policies/2026/Travel.pdf"). */
const UploadPath = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((p) => !p.split(/[\\/]/).some((part) => part === ".." || part === "."), "no relative parts")
  .transform((p) =>
    p
      .split(/[\\/]+/)
      .filter(Boolean)
      .join("/"),
  );

/**
 * One file of an upload, announced before its bytes: where it goes, what it is, and the rights the
 * person declares. Keeping it (own, licensed_permanent) takes the ticked confirmation as they saw it;
 * a licence for keeping takes what proves it, in words.
 */
export const StartKnowledgeUpload = z
  .object({
    areaId: z.uuid(),
    path: UploadPath,
    size: z.number().int().min(0),
    origin: KnowledgeUploadOrigin.default("licensed_analysis"),
    confirmed: z.boolean().default(false),
    declaration: z.string().trim().max(2000).optional(),
    licenceProof: z.string().trim().max(2000).optional(),
    /** The whole batch this file belongs to, checked against the platform's limits per batch. */
    batch: z.object({ files: z.number().int().min(1), bytes: z.number().int().min(0) }).optional(),
    /**
     * The person confirms that the organisation may use the content of this PDF although it restricts
     * copying (ADR 0534): sent again after the file was refused as copy-protected.
     */
    copyProtected: z.boolean().default(false),
  })
  .refine((b) => b.origin === "licensed_analysis" || (b.confirmed && Boolean(b.declaration)), {
    message: "keeping the text needs the confirmation",
    path: ["confirmed"],
  })
  .refine((b) => b.origin !== "licensed_permanent" || Boolean(b.licenceProof), {
    message: "a licence for keeping needs its proof",
    path: ["licenceProof"],
  });
export type StartKnowledgeUpload = z.input<typeof StartKnowledgeUpload>;

/** An uploaded document as the people who upload and the administrators see it. */
export interface KnowledgeUploadView {
  id: string;
  areaId: string;
  areaName: string;
  title: string;
  path: string;
  size: number | null;
  status: KnowledgeDocumentStatus;
  statusReason: string | null;
  origin: KnowledgeUploadOrigin | null;
  licenceProof: string | null;
  /** Waiting for an administrator (a trainer's upload). */
  held: boolean;
  uploadedBy: string | null;
  uploadedAt: string | null;
  /** When its text is deleted: text licensed for analysis only, or an upload waiting too long. */
  expiresAt: string | null;
  /** A PDF that restricts copying, read after its rights were confirmed (ADR 0534). */
  copyProtected: boolean;
}

/** A held upload as an administrator decides it: the text it was read into, passage by passage. */
export interface KnowledgeHeldUploadView extends KnowledgeUploadView {
  declaration: string | null;
  passages: { heading: string; text: string }[];
  /** More passages than shown. */
  more: boolean;
}

export const DecideKnowledgeUpload = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(1000).optional(),
});
export type DecideKnowledgeUpload = z.infer<typeof DecideKnowledgeUpload>;

// ── Topics and the knowledge map ──────────────────────────────────────────

export interface KnowledgeTopicView {
  id: string;
  name: string;
  description: string;
  parentId: string | null;
  /** proposed by the analysis until administrators confirm the structure. */
  status: "proposed" | "confirmed";
  /** The skill a confirmed topic is (lessons and adaptive learning use skills). */
  skillId: string | null;
  documents: number;
}

export interface KnowledgeJobView {
  kind: "taxonomy" | "classify";
  status: "queued" | "running" | "done" | "failed";
  updatedAt: string;
}

export interface KnowledgeTopicList {
  topics: KnowledgeTopicView[];
  /** The latest proposal and filing jobs. */
  jobs: KnowledgeJobView[];
}

const TopicName = z.string().trim().min(2).max(80);

export const CreateKnowledgeTopic = z.object({
  name: TopicName,
  description: z.string().trim().max(400).default(""),
  parentId: z.uuid().nullable().default(null),
});
export type CreateKnowledgeTopic = z.input<typeof CreateKnowledgeTopic>;

/** `mergeInto` moves the topic's documents to another topic and removes it. */
export const UpdateKnowledgeTopic = z.object({
  name: TopicName.optional(),
  description: z.string().trim().max(400).optional(),
  parentId: z.uuid().nullable().optional(),
  mergeInto: z.uuid().optional(),
});
export type UpdateKnowledgeTopic = z.infer<typeof UpdateKnowledgeTopic>;

/** Without ids: every proposed topic. */
export const ConfirmKnowledgeTopics = z.object({ topicIds: z.array(z.uuid()).max(500).optional() });
export type ConfirmKnowledgeTopics = z.infer<typeof ConfirmKnowledgeTopics>;

export interface KnowledgeMapTopic {
  id: string;
  name: string;
  parentId: string | null;
  status: "proposed" | "confirmed";
  documents: number;
  /** Documents per type. */
  types: Partial<Record<KnowledgeDocType, number>>;
  /** Documents with a high training value. */
  highValue: number;
  /** Documents past their validity or not changed for two years. */
  stale: number;
  /** Documents waiting for an administrator. */
  review: number;
  /** Open contradictions between its documents. */
  conflicts: number;
  sources: string[];
}

export interface KnowledgeMap {
  totals: Partial<Record<KnowledgeDocumentStatus, number>> & { documents: number };
  topics: KnowledgeMapTopic[];
  /** Analysed documents under no topic. */
  unfiled: number;
  /** AI use for knowledge sources this month (UTC). */
  usage: { tokens: number; calls: number };
}

// ── Search, near-duplicates and contradictions (ADR 0017) ─────────────────

export interface KnowledgeSearchHit {
  chunkId: string;
  documentId: string;
  title: string;
  path: string;
  link: string | null;
  /** The headings above the passage. */
  heading: string;
  text: string;
  score: number;
  /** Found by its words, by its meaning, or both. */
  matchedBy: "text" | "vector" | "both";
  /** What its uploader declared it is (ADR 0400); null for a connector's document. */
  origin?: KnowledgeUploadOrigin | null;
  /** The source the passage comes from, so hits of several sources can be told apart. */
  sourceId?: string;
  sourceName?: string;
  /**
   * Of a document searched only (ADR 0495): live, the passage carries its names, read just now from
   * the source; hidden, they stay removed (the source doesn't say who may read it, or it didn't answer).
   */
  names?: "live" | "hidden";
  /** Where the passage stands in its original: pages, slide, sheet and rows (ADR 0511); null where the format says nothing. */
  location?: KnowledgeLocation | null;
  /** Its document was read in part (ADR 0511): an answer must not take it as complete. */
  partial?: boolean;
}

export interface KnowledgeSearchResult {
  hits: KnowledgeSearchHit[];
  /** hybrid: words and meaning; text: words only (no pgvector or no embeddings set up). */
  mode: "hybrid" | "text";
}

export const KnowledgeSearchQuery = z.object({
  q: z.string().trim().min(2).max(500),
  topic: z.uuid().optional(),
  /** Only the passages of this source's documents. */
  source: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  /**
   * Looking something up (the documents list's search), not choosing material for a course: also
   * documents searched only, with their names read live from the source (ADR 0495).
   */
  lookup: z.enum(["true", "false"]).optional(),
});
export type KnowledgeSearchQuery = z.input<typeof KnowledgeSearchQuery>;

export const knowledgeConflictStatuses = ["open", "resolved", "dismissed"] as const;
export type KnowledgeConflictStatus = (typeof knowledgeConflictStatuses)[number];

export interface KnowledgeConflictView {
  id: string;
  status: KnowledgeConflictStatus;
  similarity: number;
  documents: { id: string; title: string; link: string | null; modifiedAt: string | null; version: string | null }[];
  /** What contradicts, in a sentence or two. */
  summary: string;
  /** The points on which the documents differ. */
  aspects: string[];
  createdAt: string;
}

export const KnowledgeConflictDecision = z.object({ status: z.enum(["resolved", "dismissed", "open"]) });
export type KnowledgeConflictDecision = z.infer<typeof KnowledgeConflictDecision>;

// ── Courses from the organisation's knowledge (ADR 0017) ─────────────────

/** A confirmed topic trainers can make a course from. */
export interface KnowledgeTopicChoice {
  id: string;
  name: string;
  parentId: string | null;
  /** Its documents in the knowledge (released ones). */
  documents: number;
}

/** Where a lesson of a drafted course came from. */
export interface CourseSourceView {
  learningObjectId: string;
  documents: {
    /** Null once the document left its source. */
    id: string | null;
    title: string;
    link: string | null;
    /** The document changed since the lesson was written. */
    changed: boolean;
    /** It is no longer in the knowledge (removed at the source, or left out). */
    gone: boolean;
  }[];
}

// ── Keeping courses drafted from knowledge current (ADR 0019) ────────────

export const courseSourceAlertKinds = ["changed", "gone"] as const;
export type CourseSourceAlertKind = (typeof courseSourceAlertKinds)[number];

/** A lesson whose source document changed or disappeared since the lesson was written. */
export interface CourseSourceAlertView {
  id: string;
  learningObjectId: string;
  lessonTitle: string;
  /** null id: the document is no longer in the knowledge. */
  document: { id: string | null; title: string; link: string | null };
  kind: CourseSourceAlertKind;
  createdAt: string;
}

export const lessonRevisionStatuses = ["queued", "running", "ready", "applied", "dismissed", "failed"] as const;

/** A lesson drafted again from its sources' current content, for the author to apply or dismiss. */
export interface LessonRevisionView {
  id: string;
  learningObjectId: string;
  status: (typeof lessonRevisionStatuses)[number];
  /** The revised text, once ready. */
  body: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CourseFreshness {
  /** Open alerts only. */
  alerts: CourseSourceAlertView[];
  /** Revisions being made or waiting for review. */
  revisions: LessonRevisionView[];
}

/** A course with lessons whose sources changed, for the course list. */
export interface OutdatedCourse {
  courseId: string;
  title: string;
  lessons: number;
  since: string;
}

// ── Permissions from the sources (ADR 0020) ───────────────────────────────

export const knowledgePrincipalKinds = ["user", "group", "label", "everyone"] as const;
export type KnowledgePrincipalKind = (typeof knowledgePrincipalKinds)[number];

/** A group, label or "everyone" a source names, with what administrators made of it. */
export interface KnowledgePrincipalView {
  id: string;
  kind: KnowledgePrincipalKind;
  /** Where its id comes from: entra, ad, google, sharepoint, confluence, purview, email, domain, … */
  system: string;
  externalId: string;
  name: string | null;
  /** Labels: whether the label restricts who may read. */
  accessRelevant: boolean;
  /** Ready documents it is named on. */
  documents: number;
  /** Teams whose members count as in the group, or cleared for the label. */
  teams: { id: string; name: string }[];
}

export const UpdateKnowledgePrincipal = z.object({
  accessRelevant: z.boolean().optional(),
  teamIds: z.array(z.uuid()).max(100).optional(),
});
export type UpdateKnowledgePrincipal = z.infer<typeof UpdateKnowledgePrincipal>;

/** What a trainer may see beyond their own permissions. */
export interface KnowledgeTrainerScopeView {
  userId: string;
  name: string;
  email: string;
  all: boolean;
  principals: { id: string; kind: KnowledgePrincipalKind; system: string; name: string | null }[];
}

export const TrainerScopeRequest = z.object({
  all: z.boolean(),
  principalIds: z.array(z.uuid()).max(200).default([]),
});
export type TrainerScopeRequest = z.input<typeof TrainerScopeRequest>;

/** Who a person is in the sources, and how much of the knowledge that opens. */
export interface KnowledgePersonAccess {
  resolvedAt: string | null;
  principals: {
    kind: string;
    system: string;
    externalId: string;
    via: "email" | "directory" | "team" | "mapping";
    name: string | null;
  }[];
  /** Ready documents the person may read, and those they see as a trainer (with their areas). */
  documents: number;
  asTrainer: number;
  total: number;
}

/** A document's permissions as its source reported them. */
export interface KnowledgeDocumentAccess {
  /** False: the source didn't say; its audience applies. */
  known: boolean;
  readers: { kind: KnowledgePrincipalKind; system: string; name: string | null }[];
  labels: { name: string | null; restricts: boolean }[];
}

/** Who a course drafted from knowledge may be given to, by the permissions of its sources (ADR 0020). */
export interface CourseKnowledgeAudience {
  /** Everyone in the organisation may read every source. */
  openToAll: boolean;
  /** People in the organisation who may read every source, of all. */
  people: number;
  total: number;
  /** Per source document: who its source lets read it (unknown: the source's audience). */
  documents: {
    title: string;
    known: boolean;
    readers: { kind: KnowledgePrincipalKind; system: string; name: string | null }[];
    labels: string[];
    /** The source is open to chosen classes only. */
    classes: string[];
  }[];
}

/** Which topics or documents a course would be drafted from, to see who could take it. */
export const CourseAudiencePreview = z.object({
  topicIds: z.array(z.uuid()).max(10).default([]),
  documentIds: z.array(z.uuid()).max(40).default([]),
});
export type CourseAudiencePreview = z.input<typeof CourseAudiencePreview>;

// ── Live search in the sources (ADR 0020) ─────────────────────────────────

export const LiveSearchRequest = z.object({
  q: z.string().trim().min(2).max(500),
  limit: z.number().int().min(1).max(50).default(10),
  /** One source only; all that can search live when left out. */
  sourceId: z.uuid().optional(),
});
export type LiveSearchRequest = z.input<typeof LiveSearchRequest>;

/** What each source found live, and whether the portal has it yet. */
export interface LiveSearchResult {
  sources: {
    sourceId: string;
    name: string;
    hits: {
      externalId: string;
      title: string;
      path: string | null;
      link: string | null;
      snippet: string | null;
      modifiedAt: string | null;
      /** The portal's copy, if it has the item (null: not synced yet, or left out by the source's patterns). */
      document: { id: string; status: KnowledgeDocumentStatus } | null;
    }[];
    /** Why the source couldn't search (offline, refused, …). */
    error: string | null;
    /** The connector's own words when it said no, e.g. what Microsoft answered (null otherwise). */
    detail: string | null;
  }[];
}

// ── Allowance, switch and limits (ADR 0022) ────────────────────────────────

/** What an organisation may hold of its knowledge sources. */
export interface KnowledgeLimits {
  documents: number;
  storageMb: number;
  /** Files the portal reads (PDF, Office …) per day; Markdown sent by connectors doesn't count. */
  fileReadsPerDay: number;
}

export interface KnowledgeUsage {
  documents: number;
  storageBytes: number;
  fileReadsToday: number;
}

/** GET /v1/knowledge/settings: whether the platform allows knowledge sources, whether they are on, and the limits. */
export interface KnowledgeSettingsView {
  allowed: boolean;
  active: boolean;
  limits: KnowledgeLimits;
  usage: KnowledgeUsage;
}

/** PUT /v1/knowledge/settings: the organisation's administrators switch knowledge sources on or off (once allowed). */
export const KnowledgeActivationRequest = z.object({ active: z.boolean() });
export type KnowledgeActivationRequest = z.infer<typeof KnowledgeActivationRequest>;
