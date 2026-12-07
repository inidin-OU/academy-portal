import { z } from "zod";
import { ConnectorManifest, SettingValue } from "./manifest";
import { connectorErrors } from "./errors";

/**
 * The channel: a WebSocket the connector opens to the portal (outbound only, so it works behind
 * firewalls). The portal asks over it (test, browse, fetch) and tells (config changed, sync now);
 * bulk data goes over the data API.
 */

/** Time the portal waits for an answer. */
export const CHANNEL_TIMEOUT_MS = 20_000;
/** The connector pings this often; the portal drops channels silent for three times as long. */
export const CHANNEL_PING_MS = 25_000;

const Values = z.record(z.string(), SettingValue);

export const requestMethods = ["test", "browse", "fetch", "query", "people"] as const;
export type RequestMethod = (typeof requestMethods)[number];

export const TestParams = z.object({ settings: Values.default({}) });
export const BrowseParams = z.object({
  /** The source's settings as typed so far (the source may not exist yet). */
  sourceSettings: Values.default({}),
  /** The path field being picked. */
  field: z.string().max(64),
  /** Where to list; null for the top. */
  path: z.string().max(2048).nullable(),
});
export const FetchParams = z.object({
  sourceId: z.uuid(),
  externalId: z.string().min(1).max(1024),
  /** The connector uploads the original to the data API under this id (connectorPaths.fetchResult). */
  requestId: z.uuid(),
});

/** Everyone in the connector's HR source, for connectors with `people` (ADR 0063). */
export const PeopleParams = z.object({
  /** The connector uploads the list to the data API under this id (connectorPaths.peopleResult). */
  requestId: z.uuid(),
});
export type PeopleParams = z.input<typeof PeopleParams>;

/**
 * A person as the connector knows them, in the platform's words. A field left out is not
 * delivered and stays as it is in the platform; null clears it.
 */
export const ConnectorPerson = z
  .object({
    /** Stable id in the source, e.g. a staff number, an LDAP entry's GUID. */
    externalId: z.string().trim().min(1).max(200),
    email: z.string().trim().max(320).nullable(),
    firstName: z.string().trim().max(60).optional(),
    lastName: z.string().trim().max(60).optional(),
    name: z.string().trim().max(200).nullable().optional(),
    /** Employed now (also on leave). */
    active: z.boolean(),
    /** Last day of employment (YYYY-MM-DD), when known. */
    endDate: z.iso.date().nullable().default(null),
    fields: z
      .object({
        jobTitle: z.string().trim().max(200).nullable(),
        department: z.string().trim().max(200).nullable(),
        location: z.string().trim().max(200).nullable(),
        employeeNumber: z.string().trim().max(100).nullable(),
        entryDate: z.iso.date().nullable(),
      })
      .partial()
      .strict()
      .default({}),
    /** The manager's externalId; null for none, left out when not delivered. */
    managerExternalId: z.string().trim().max(200).nullable().optional(),
  })
  .strict();
export type ConnectorPerson = z.input<typeof ConnectorPerson>;
/** What the connector uploads in answer to `people`. */
export const PeopleUpload = z.object({ people: z.array(ConnectorPerson).max(100_000) }).strict();
export type PeopleUpload = z.input<typeof PeopleUpload>;
export interface PeopleResult {
  uploaded: true;
  count: number;
}

/** A live search in one source, for connectors with `query` (ADR 0020). */
export const QueryParams = z.object({
  sourceId: z.uuid(),
  q: z.string().trim().min(2).max(500),
  limit: z.number().int().min(1).max(50).default(20),
});
export type QueryParams = z.input<typeof QueryParams>;

export interface QueryHit {
  /** The item's id in the source, as in DocumentMeta. */
  externalId: string;
  title: string;
  path: string | null;
  link: string | null;
  /** A short piece of text around the match, if the source gives one. */
  snippet: string | null;
  modifiedAt: string | null;
}
export interface QueryResult {
  hits: QueryHit[];
}

export interface TestResult {
  /** Who or what the connector reached, for the admin (an account, a host, a bucket). */
  account: string | null;
}
export interface BrowseEntry {
  name: string;
  path: string;
  kind: "folder" | "file" | "container";
  hasChildren: boolean;
}
export interface BrowseResult {
  path: string | null;
  entries: BrowseEntry[];
}
export interface FetchResult {
  uploaded: true;
}

// ── Connector → portal ────────────────────────────────────────────────────

export const Hello = z.object({
  op: z.literal("hello"),
  protocol: z.number().int(),
  manifest: ConnectorManifest,
  host: z.string().max(255).nullable().default(null),
  /** Which local settings are set where the connector runs (values never leave it). */
  local: z.record(z.string(), z.boolean()).default({}),
});

export const Status = z.object({
  op: z.literal("status"),
  sources: z
    .array(
      z.object({ id: z.uuid(), state: z.enum(["idle", "syncing", "error"]), message: z.string().max(1000).optional() }),
    )
    .max(1000),
});

export const ChannelResult = z.union([
  z.object({ op: z.literal("result"), id: z.string().max(64), ok: z.literal(true), result: z.unknown() }),
  z.object({
    op: z.literal("result"),
    id: z.string().max(64),
    ok: z.literal(false),
    error: z.object({ code: z.enum(connectorErrors), message: z.string().max(1000) }),
  }),
]);

export const Ping = z.object({ op: z.literal("ping") });

export const ConnectorMessage = z.union([Hello, Status, ChannelResult, Ping]);
export type ConnectorMessage = z.infer<typeof ConnectorMessage>;
export type Hello = z.input<typeof Hello>;

// ── Portal → connector ────────────────────────────────────────────────────

export type PortalMessage =
  | { op: "welcome"; connectorId: string; protocol: number }
  | { op: "request"; id: string; method: RequestMethod; params: unknown }
  | { op: "notify"; event: "configChanged" }
  | { op: "notify"; event: "syncNow"; sourceId: string }
  | { op: "pong" };

/** Close codes the portal uses: the connector should not reconnect on these until its setup changes. */
export const closeCodes = { revoked: 4401, outdated: 4426, invalid: 4422, mismatch: 4409 } as const;
