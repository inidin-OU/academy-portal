import type { Readable } from "node:stream";
import {
  ConnectorManifest,
  type BrowseResult,
  type ConnectorPerson,
  type ConnectorSource,
  type ContentEnvelope,
  type DocumentMeta,
  type DocumentMetaInput,
  type QueryHit,
  type SettingValues,
  type SourceSubscription,
  type TestResult,
} from "@academy/connector-protocol";

export interface Log {
  info(msg: string, extra?: Record<string, unknown>): void;
  warn(msg: string, extra?: Record<string, unknown>): void;
  error(msg: string, extra?: Record<string, unknown>): void;
}

/** What a connector's functions get for one source. */
export interface SourceContext {
  source: ConnectorSource;
  /** The connector's settings: those set in the portal and those set where it runs. */
  settings: SettingValues;
  /** The source's settings, checked against the manifest. */
  sourceSettings: SettingValues;
  log: Log;
}

/** One thing the source reports: an item as it is now, or one that is gone. */
export type Change = { type: "upsert"; item: DocumentMetaInput } | { type: "delete"; externalId: string };

export interface ItemFile {
  stream: Readable;
  /** File name with extension (it decides how the item is read). */
  name: string;
  mime?: string | null;
  size?: number | null;
}

/**
 * A connector: the connection point to one kind of source. It describes itself (manifest), tests
 * its settings, lists what is in the source and reads single items; the SDK does the rest (talking
 * to the portal, scheduling, batching, uploading, reading files with Docling where allowed).
 */
export interface Connector {
  manifest: ConnectorManifest;
  test(settings: SettingValues): Promise<TestResult>;
  /** Lists folders (and files) under `path` for picking a path field; null is the top. */
  browse?(
    settings: SettingValues,
    sourceSettings: SettingValues,
    field: string,
    path: string | null,
  ): Promise<BrowseResult>;
  /**
   * Everything in the source, or, when the manifest says `delta`, what changed since `cursor`.
   * Returns the cursor for next time. Without delta, items not reported are taken as deleted.
   */
  changes(ctx: SourceContext, cursor: string | null): AsyncGenerator<Change, string | null, void>;
  read(ctx: SourceContext, externalId: string): Promise<ItemFile>;
  /**
   * Prepares an item's content itself (code, a transcript, …) instead of sending a document's text
   * or file. Return null to leave the item to the SDK.
   */
  describe?(ctx: SourceContext, item: DocumentMeta): Promise<ContentEnvelope | null>;
  /**
   * For manifests with `notifications`: registers (or renews) the source's change notifications to
   * `url` with `clientState`, and returns the subscription. `current` is the one registered last,
   * if any. The SDK calls it when there is none or it runs out within two days.
   */
  subscribe?(
    ctx: SourceContext,
    request: { url: string; clientState: string; current: SourceSubscription | null },
  ): Promise<SourceSubscription>;
  /** For manifests with `query`: searches the source live (what it holds now, not only what was synced). */
  query?(ctx: SourceContext, q: string, limit: number): Promise<QueryHit[]>;
  /**
   * For manifests with `people` (ADR 0063): everyone in the HR source, with the connector's
   * settings. The SDK uploads the list; the portal decides what changes.
   */
  people?(settings: SettingValues, log: Log): Promise<ConnectorPerson[]>;
}

/** For a connector that only answers `people`: it has no sources to sync. */
export const noDocuments = {
  // eslint-disable-next-line require-yield
  async *changes(): AsyncGenerator<Change, string | null, void> {
    return null;
  },
  async read(): Promise<ItemFile> {
    throw new Error("this connector syncs no documents");
  },
};

/** Checks the manifest once, when the connector is defined. */
export function defineConnector(c: Omit<Connector, "manifest"> & { manifest: unknown }): Connector {
  return { ...c, manifest: ConnectorManifest.parse(c.manifest) };
}
