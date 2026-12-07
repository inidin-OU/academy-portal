/** The HR sync's shapes: what it is given, the connection and run rows, the comparison's state and a list line. */
import type { Redis } from "ioredis";
import type {
  HrField,
  HrIdentityField,
  HrFieldMappings,
  HrFileSettings,
  HrKind,
  HrRestSettings,
  HrRunCounts,
  HrRunItemView,
  HrRunView,
} from "@academy/contracts";
import type { Mailer } from "../../mail/mailer.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { Sql, Tx } from "../../db/client.js";
import type { ConnectorRelay } from "../../knowledge/relay.js";
import type { HrPerson, HrSource } from "../source.js";

/** The keyring field that seals a connection's credentials. */
export const F_HR_CREDENTIALS = "hr_connections.credentials";

/** The services an HR run uses; tests give a clock and a source of their own. */
export interface HrDeps {
  sql: Sql;
  keyring: Keyring;
  identities: IdentityDirectory;
  redis: Redis;
  config: Config;
  mailer?: Mailer;
  log?: { error(obj: unknown, msg?: string): void };
  clock?: () => Date;
  /** The organisation's connectors' channels, for a local connector (ADR 0063). */
  connectors?: ConnectorRelay;
  /** Tests give their own source; otherwise the connection's kind decides. */
  source?: (connection: ConnectionRow, credentials: HrCredentials) => HrSource;
}
/** Sealed per connection; OrangeHRM adds the refresh token from its authorisation. */
export interface HrCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken?: string;
  privateKey?: string;
}

/** An organisation's HR connection as stored, with its last local sync day as text. */
export interface ConnectionRow {
  id: string;
  tenantId: string;
  revision: number;
  kind: HrKind;
  credentials: string;
  database: string | null;
  oauthAuthorizedAt: Date | null;
  fileSettings: HrFileSettings | null;
  restSettings: HrRestSettings | null;
  connectorId: string | null;
  ownedFields: HrField[];
  identityOwnedFields: HrIdentityField[];
  matchBy: "email" | "employee_number";
  createPeople: boolean;
  deactivate: boolean;
  teamsFrom: "department" | "location" | null;
  confirmedAt: Date | null;
  enabled: boolean;
  baseUrl: string | null;
  fieldMappings: HrFieldMappings;
  syncTimeZone: string;
  syncHour: number;
  lastSyncDay: string | null;
  hookRequestedSeq: string;
  hookProcessedSeq: string;
  hookRevision: number;
  hookRetryAt: Date | null;
}

/** How a run was asked for: a preview or an apply, by whom, and the preview an apply confirms. */
export type RunOptions = {
  mode: "preview" | "apply";
  trigger: "schedule" | "manual" | "webhook";
  actorId?: string | null;
  previewRunId?: string;
};

/** One line of a run's list (hr_run_items): what happened, or would happen, to one person. */
export interface Item {
  externalId: string;
  email: string | null;
  userId: string | null;
  action: HrRunItemView["action"];
  fields: string[];
  message: string | null;
}

/** The columns of a person here that a run compares with the HR system. */
export interface UserRow {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  employeeNumber: string | null;
  suspendedAt: Date | null;
  jobTitle: string | null;
  department: string | null;
  location: string | null;
  entryDate: string | null;
  managerId: string | null;
}

/** A person's link to the HR system: their id there, their account here and the runs they were missing from. */
export interface LinkRow {
  externalId: string;
  userId: string;
  missing: number;
  suspendedByHr: boolean;
}

/** What a run hands the comparison: the connection, the people read, the run and the local day. */
export interface CompareRun {
  tenantId: string;
  c: ConnectionRow;
  people: HrPerson[];
  runId: string;
  opts: RunOptions;
  /** Filled with the accounts suspended here; the caller revokes their tokens after the commit. */
  suspended: string[];
  day: string;
  identities: Pick<IdentityDirectory, "hash">;
}

/**
 * The comparison's state, shared by its steps: the people left after erasures, who is here, the indexes to find
 * them, and the list of items in the order they are written.
 */
export interface CompareCtx extends CompareRun {
  tx: Tx;
  write: boolean;
  total: number;
  suppressed: number;
  links: Map<string, LinkRow>;
  /** Grows with the people created in the first step. */
  byId: Map<string, UserRow>;
  byEmail: Map<string, UserRow>;
  byNumber: Map<string, UserRow>;
  numberCounts: Map<string, number>;
  proven: Set<string>;
  items: Item[];
  idOf: Map<string, string>;
  createdHere: Set<string>;
  org: { name: string } | undefined;
}

/** A run as stored in hr_runs. */
export interface RunRow {
  id: string;
  mode: HrRunView["mode"];
  trigger: HrRunView["trigger"];
  status: HrRunView["status"];
  counts: Partial<HrRunCounts>;
  error: string | null;
  errorCode: string | null;
  startedAt: Date;
  finishedAt: Date | null;
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

/** A stored run as the API shows it, with its times as ISO strings. */
export const toRun = (r: RunRow): HrRunView => ({
  id: r.id,
  mode: r.mode,
  trigger: r.trigger,
  status: r.status,
  counts: r.counts,
  error: r.error,
  errorCode: r.errorCode,
  startedAt: r.startedAt.toISOString(),
  finishedAt: iso(r.finishedAt),
});
