// The connector protocol's documents, sources, configuration and the data API's HTTP paths (ADR 0016).
import { z } from "zod";
import { ContentType } from "./manifest";

/** Items one metadata call may carry, and deletions one call may report. */
export const MAX_BATCH = 500;
export const MAX_DELETE_BATCH = 1000;

/**
 * Who a source lets read an item: a person, a group, or everyone (in the organisation, or anyone with
 * a link). `system` says where the id comes from, so the portal can match it with the people it
 * knows: `email` (an address), `domain`, `entra` (object ids), `ad` (Windows SIDs), `google` (group
 * addresses), `sharepoint` (site groups), `confluence` (group names), or a connector's own.
 */
export const Principal = z.object({
  kind: z.enum(["user", "group", "everyone"]),
  system: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  id: z.string().min(1).max(500),
  name: z.string().max(300).optional(),
  /** A person's or group's address, if the source knows it (matched as `email` too). */
  email: z.string().max(320).optional(),
});
export type Principal = z.infer<typeof Principal>;

/** A label on an item (a sensitivity label, a Drive label, a page label). Administrators decide which ones restrict access. */
export const AccessLabel = z.object({
  system: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  id: z.string().min(1).max(500),
  name: z.string().max(300).optional(),
});
export type AccessLabel = z.infer<typeof AccessLabel>;

/** What the source says about who may read an item: anyone among `readers`, cleared for each label. */
export const DocumentAccess = z.object({
  readers: z.array(Principal).max(500),
  labels: z.array(AccessLabel).max(20).default([]),
});
export type DocumentAccess = z.infer<typeof DocumentAccess>;

/** What a connector reports about one item of a source. The original stays in the source. */
export const DocumentMeta = z.object({
  /** Stable id of the item in its source (a drive item id, an object key, a path). */
  externalId: z.string().min(1).max(1024),
  contentType: ContentType.default("document"),
  /** Where the item lies in the source, for people and for include/exclude rules. */
  path: z.string().max(2048),
  title: z.string().trim().min(1).max(500),
  /** Where people open the original: a web URL or a UNC path. */
  link: z.string().max(2048).nullable().default(null),
  mime: z.string().max(200).nullable().default(null),
  size: z.number().int().min(0).nullable().default(null),
  modifiedAt: z.iso.datetime({ offset: true }).nullable().default(null),
  /** Changes whenever the item's content does (an ETag, a cTag, size and modification time). */
  etag: z.string().min(1).max(256),
  /** The item has permissions of its own in the source (null: the connector can't tell). */
  restricted: z.boolean().nullable().default(null),
  /**
   * Who may read the item, for connectors with `permissions` (ADR 0020). Left out: unchanged in the
   * portal; null: unknown (the source's audience applies).
   */
  access: DocumentAccess.nullable().optional(),
});
export type DocumentMeta = z.infer<typeof DocumentMeta>;
export type DocumentMetaInput = z.input<typeof DocumentMeta>;

export const UpsertDocuments = z.object({ documents: z.array(DocumentMeta).min(1).max(MAX_BATCH) });
export type UpsertDocuments = z.infer<typeof UpsertDocuments>;

export interface UpsertResult {
  /** Items whose content the portal wants: new ones and those whose etag changed. */
  needContent: string[];
  /** Items the portal won't take, e.g. too large or of a content type it doesn't process yet. */
  skipped: { externalId: string; reason: "too_large" | "content_type_unsupported" | "file_type_unsupported" }[];
}

export const DeleteDocuments = z.object({
  externalIds: z.array(z.string().min(1).max(1024)).min(1).max(MAX_DELETE_BATCH),
});
export type DeleteDocuments = z.infer<typeof DeleteDocuments>;

/** A page of what the portal already holds for a source, so a connector without delta can find deletions. */
export interface KnownDocuments {
  documents: { externalId: string; etag: string }[];
  /** Pass as `after` for the next page; null on the last one. */
  next: string | null;
}

/** A connector's cursor for a source (e.g. a delta link). The portal keeps it encrypted. */
export const SourceState = z.object({ cursor: z.string().max(65_536).nullable() });
export type SourceState = z.infer<typeof SourceState>;

/** One sync run, as the connector saw it. */
export const RunReport = z.object({
  startedAt: z.iso.datetime({ offset: true }),
  finishedAt: z.iso.datetime({ offset: true }),
  status: z.enum(["ok", "partial", "failed"]),
  seen: z.number().int().min(0),
  changed: z.number().int().min(0),
  deleted: z.number().int().min(0),
  failed: z.number().int().min(0),
  errors: z
    .array(z.object({ externalId: z.string().max(1024).optional(), message: z.string().max(1000) }))
    .max(50)
    .default([]),
});
export type RunReport = z.infer<typeof RunReport>;

/** What a source holds back from the network: only extracted text, or files the portal reads itself. */
export const contentPolicies = ["markdown_only", "files_allowed"] as const;
export const ContentPolicy = z.enum(contentPolicies);
export type ContentPolicy = z.infer<typeof ContentPolicy>;

/** A source as its connector gets it from the portal. */
export interface ConnectorSource {
  id: string;
  name: string;
  settings: Record<string, unknown>;
  contentPolicy: ContentPolicy;
  /** Seconds between scheduled syncs. */
  syncEvery: number;
  paused: boolean;
  /** Someone asked for a sync now (the channel also says so, when it is open). */
  syncRequested: boolean;
  lastSyncAt: string | null;
  /**
   * Where the source should send change notifications, for connectors with `notifications` when the
   * portal is reachable from the internet: the portal answers the source's handshake and checks
   * `clientState` on every notification. `subscription` is what the connector registered last.
   */
  notify?: { url: string; clientState: string; subscription: SourceSubscription | null } | null;
}

/** PUT /v1/connector/sources/:id/subscription: the change subscription the connector registered (null: none). */
export const SourceSubscription = z.object({
  id: z.string().min(1).max(500),
  expiresAt: z.iso.datetime({ offset: true }),
});
export type SourceSubscription = z.infer<typeof SourceSubscription>;

export interface ConnectorLimits {
  maxFileBytes: number;
  maxMarkdownBytes: number;
  batchSize: number;
  /** File extensions the portal reads itself (lower case, no dot), for sources with files_allowed. */
  fileTypes: string[];
}

/** GET /v1/connector/config */
export interface ConnectorConfig {
  protocol: number;
  connector: { id: string; name: string; mode: "customer" | "hosted"; type: string };
  /** Portal-set connector settings; for a connector the portal runs, secrets too. */
  settings: Record<string, unknown>;
  sources: ConnectorSource[];
  limits: ConnectorLimits;
}

/** The HTTP paths of the data API, relative to the portal's API URL. */
export const connectorPaths = {
  config: "/v1/connector/config",
  /** The portal's connector host: which hosted connectors to run. */
  hosted: "/v1/connector/hosted",
  /** The portal's connector host: its outgoing handshakes' key exchange (the portal's ADR 0628). */
  tlsHandshakes: "/v1/connector/tls-handshakes",
  channel: "/v1/connector/channel",
  state: (sourceId: string) => `/v1/connector/sources/${sourceId}/state`,
  documents: (sourceId: string) => `/v1/connector/sources/${sourceId}/documents`,
  deleteDocuments: (sourceId: string) => `/v1/connector/sources/${sourceId}/documents/delete`,
  content: (sourceId: string, externalId: string) =>
    `/v1/connector/sources/${sourceId}/documents/${encodeURIComponent(externalId)}/content`,
  /** A file in parts (ADR 0475): POST size and SHA-256, PUT `?offset=` each part, GET where it stands. */
  contentParts: (sourceId: string, externalId: string) =>
    `/v1/connector/sources/${sourceId}/documents/${encodeURIComponent(externalId)}/content/parts`,
  runs: (sourceId: string) => `/v1/connector/sources/${sourceId}/runs`,
  subscription: (sourceId: string) => `/v1/connector/sources/${sourceId}/subscription`,
  fetchResult: (requestId: string) => `/v1/connector/fetch/${requestId}`,
  /** The answer to `people` (ADR 0063). */
  peopleResult: (requestId: string) => `/v1/connector/people/${requestId}`,
} as const;
