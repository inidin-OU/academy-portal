import { z } from "zod";
import { peopleColumnLayouts } from "@academy/connector-protocol";

/** HR systems the platform can read people from (ADR 0039; the open-source ones ADR 0060). */
export const HrKind = z.enum([
  "personio",
  "frappe",
  "orangehrm",
  "odoo",
  "horilla",
  "file",
  "rest",
  "connector",
  "factorial",
  "hibob",
  "workday",
  "successfactors",
]);
export type HrKind = z.infer<typeof HrKind>;
/** Systems at an address of the organisation's own: a self-hosted instance, Workday's report, SuccessFactors' API server (ADR 0070). */
export const hrSelfHosted = [
  "frappe",
  "orangehrm",
  "odoo",
  "horilla",
  "workday",
  "successfactors",
] as const satisfies readonly HrKind[];
export const isSelfHostedHr = (kind: HrKind): kind is (typeof hrSelfHosted)[number] =>
  (hrSelfHosted as readonly string[]).includes(kind);

/**
 * A CSV file fetched on schedule (ADR 0061): over HTTPS or SFTP. Columns are named like the CSV
 * import of employment data, or chosen per field. The SFTP host key is confirmed once, then checked.
 */
export const HrFileSettings = z
  .object({
    transport: z.enum(["https", "sftp"]),
    /** HTTPS: the file's address. */
    url: z.url().nullable().default(null),
    /** HTTPS: how to sign in (the user name or token are the credentials). */
    auth: z.enum(["none", "basic", "bearer"]).default("none"),
    /** SFTP: server, port and the file's path. */
    host: z
      .string()
      .trim()
      .min(1)
      .max(253)
      .regex(/^[A-Za-z0-9.-]+$/)
      .nullable()
      .default(null),
    port: z.number().int().min(1).max(65535).default(22),
    path: z.string().trim().min(1).max(1000).nullable().default(null),
    /** SFTP: the server's host key as confirmed by an administrator ("SHA256:…"). */
    hostKey: z
      .string()
      .regex(/^SHA256:[A-Za-z0-9+/]{43}=?$/)
      .nullable()
      .default(null),
    encoding: z.enum(["utf-8", "windows-1252"]).default("utf-8"),
    delimiter: z.enum(["auto", ",", ";", "\t"]).default("auto"),
    /** Which column names count without a choice (ADR 0068): the academy's own, or a DATEV export's. */
    layout: z.enum(peopleColumnLayouts).default("standard"),
  })
  .strict()
  .refine((f) => f.transport !== "https" || !!f.url, { path: ["url"], message: "Give the file's address." })
  .refine((f) => f.transport !== "sftp" || (!!f.host && !!f.path), {
    path: ["host"],
    message: "Give the SFTP server and the file's path.",
  });
export type HrFileSettings = z.output<typeof HrFileSettings>;
/** A path into JSON: names and array positions joined by dots, as `data.items` or `work.0.email`; `$.` may lead. */
const JsonPath = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .regex(/^(\$\.)?[A-Za-z0-9_@-]+(\.[A-Za-z0-9_@-]+)*$/);

/**
 * Any HR API that lists people as JSON (ADR 0062): its address, how to sign in, how pages follow
 * each other, and where in each item the fields are (through the field mappings, by JSON path).
 */
export const HrRestSettings = z
  .object({
    /** The list's address, query included. */
    url: z.url(),
    auth: z.enum(["none", "header", "bearer", "basic", "oauth2"]).default("bearer"),
    /** `header`: the header that carries the key, as `X-API-Key`. */
    headerName: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9-]{1,100}$/)
      .nullable()
      .default(null),
    /** `oauth2`: the token address (client credentials) and an optional scope. */
    tokenUrl: z.url().nullable().default(null),
    scope: z.string().trim().max(500).nullable().default(null),
    /** Where the list of people is in each answer; empty: the answer is the list. */
    itemsPath: JsonPath.nullable().default(null),
    /** The person's id in each item. */
    idPath: JsonPath.default("id"),
    pagination: z
      .object({
        mode: z.enum(["none", "page", "offset", "cursor", "next_url"]).default("none"),
        /** `page` / `offset`: the parameter that counts, and the one for the page size. */
        param: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9_.[\]-]{1,60}$/)
          .default("page"),
        sizeParam: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9_.[\]-]{1,60}$/)
          .nullable()
          .default(null),
        size: z.number().int().min(1).max(1000).default(100),
        /** `page`: the number of the first page (0 or 1). */
        start: z.number().int().min(0).max(1).default(1),
        /** `cursor`: where the next cursor is; `next_url`: where the next page's address is. */
        nextPath: JsonPath.nullable().default(null),
      })
      .strict()
      .default({ mode: "none", param: "page", sizeParam: null, size: 100, start: 1, nextPath: null }),
  })
  .strict()
  .refine((r) => r.auth !== "header" || !!r.headerName, {
    path: ["headerName"],
    message: "Name the header that carries the key.",
  })
  .refine((r) => r.auth !== "oauth2" || !!r.tokenUrl, { path: ["tokenUrl"], message: "Give the token address." })
  .refine((r) => (r.pagination.mode !== "cursor" && r.pagination.mode !== "next_url") || !!r.pagination.nextPath, {
    path: ["pagination", "nextPath"],
    message: "Say where the next page is given.",
  });
export type HrRestSettings = z.output<typeof HrRestSettings>;

/** Column names read by default, as in the CSV import of employment data; names are matched without case. */
export const hrFileColumns = [
  "email",
  "firstName",
  "lastName",
  "name",
  "jobTitle",
  "department",
  "location",
  "employeeNumber",
  "entryDate",
  "endDate",
  "status",
  "managerEmail",
  "managerId",
] as const;

/** Employment fields an HR system can lead (the names of `UpdateEmploymentRequest`). */
export const hrFields = ["jobTitle", "department", "location", "employeeNumber", "entryDate", "managerId"] as const;
export const HrField = z.enum(hrFields);
export type HrField = z.infer<typeof HrField>;
export const hrDefaultOwnedFields = hrFields.filter((field) => field !== "employeeNumber");
export const hrIdentityFields = ["firstName", "lastName", "email"] as const;
export const HrIdentityField = z.enum(hrIdentityFields);
export type HrIdentityField = z.infer<typeof HrIdentityField>;
export type IdentityFieldSources = Partial<
  Record<HrIdentityField, { source: "hr" | "manual" | "scim"; updatedAt: string }>
>;
export interface IdentityManagement {
  managedFields: HrIdentityField[];
  fieldSources: IdentityFieldSources;
}

export const hrMappedFields = [...hrFields, ...hrIdentityFields, "status", "endDate"] as const;
export const HrAttributeReference = z
  .object({ by: z.enum(["id", "global_id"]), key: z.string().trim().min(1).max(200) })
  .strict();
export const HrFieldMappings = z.partialRecord(z.enum(hrMappedFields), HrAttributeReference);
export type HrFieldMappings = z.infer<typeof HrFieldMappings>;
export interface HrSourceField {
  id: string;
  globalId: string | null;
  label: string;
  type: string;
}

export const SaveHrConnectionRequest = z
  .object({
    kind: HrKind,
    /**
     * The system's credentials; without them the stored ones stay. Personio and OrangeHRM: OAuth client id
     * and secret; Frappe HRMS: API key and secret; Odoo: login and API key; Horilla: user name and password.
     */
    clientId: z.string().trim().min(1).max(200).optional(),
    clientSecret: z.string().trim().min(1).max(500).optional(),
    /** Odoo: the database's name. SAP SuccessFactors: the company ID. */
    database: z.string().trim().min(1).max(200).nullable().optional(),
    /** File import: where and how the CSV is fetched. */
    file: HrFileSettings.nullable().optional(),
    /** Local connector (ADR 0063): which of the organisation's connectors delivers the people. */
    connectorId: z.uuid().nullable().optional(),
    /** REST source: the API's address, sign-in, pages and id. */
    rest: HrRestSettings.nullable().optional(),
    /** File import over SFTP: a private key (OpenSSH or PEM) instead of a password. SAP SuccessFactors: the key that signs the assertion (PEM). */
    privateKey: z.string().trim().min(1).max(20000).optional(),
    ownedFields: z
      .array(HrField)
      .max(hrFields.length)
      .default([...hrDefaultOwnedFields]),
    identityOwnedFields: z.array(HrIdentityField).max(3).default([]),
    matchBy: z.enum(["email", "employee_number"]).default("email"),
    createPeople: z.boolean().default(true),
    deactivate: z.boolean().default(true),
    teamsFrom: z.enum(["department", "location"]).nullable().default(null),
    syncHour: z.number().int().min(0).max(23).default(3),
    /** None (or empty): the organisation's zone when the connection is saved (ADR 0535). */
    syncTimeZone: z.string().trim().max(100).optional(),
    fieldMappings: HrFieldMappings.default({}),
    enabled: z.boolean().default(true),
    /** Self-hosted systems: the instance's address (https, reachable from the internet). Personio: a test system's address, outside production only. */
    baseUrl: z.url().nullable().optional(),
  })
  .strict()
  .refine((v) => !isSelfHostedHr(v.kind) || !!v.baseUrl, {
    path: ["baseUrl"],
    message: "Give the address of your HR system.",
  })
  .refine((v) => v.kind !== "odoo" || !!v.database, { path: ["database"], message: "Give the Odoo database name." })
  .refine((v) => v.kind !== "successfactors" || !!v.database, {
    path: ["database"],
    message: "Give the SuccessFactors company ID.",
  })
  .refine((v) => v.kind !== "file" || !!v.file, { path: ["file"], message: "Say where the file is fetched from." })
  .refine((v) => v.kind !== "rest" || !!v.rest, { path: ["rest"], message: "Give the API's address." })
  .refine((v) => v.kind !== "connector" || !!v.connectorId, {
    path: ["connectorId"],
    message: "Create the connector first.",
  })
  .refine(
    (v) =>
      (v.matchBy !== "employee_number" && !v.ownedFields.includes("employeeNumber")) ||
      !!v.fieldMappings.employeeNumber,
    { path: ["fieldMappings", "employeeNumber"], message: "Choose the employee-number source attribute." },
  );
export type SaveHrConnectionRequest = z.input<typeof SaveHrConnectionRequest>;

export const RunHrSyncRequest = z.object({ previewRunId: z.uuid().optional() }).strict();
/** A connector for the HR connection (ADR 0063): its kind is the id in its manifest, e.g. `academy.people-ldap`. */
export const CreateHrConnectorRequest = z
  .object({
    name: z.string().trim().min(1).max(120),
    type: z.string().regex(/^[a-z0-9][a-z0-9.-]{2,63}$/),
  })
  .strict();
export type CreateHrConnectorRequest = z.infer<typeof CreateHrConnectorRequest>;
/** Personio: company id and signing secret. Frappe HRMS, Factorial (challenge) and HiBob: the secret only. */
export const SaveHrWebhookRequest = z
  .object({
    companyId: z.string().trim().min(1).max(200).optional(),
    signingSecret: z.string().regex(/^[0-9a-zA-Z+/=_.-]{16,200}$/),
  })
  .strict();
export type SaveHrWebhookRequest = z.infer<typeof SaveHrWebhookRequest>;

export interface HrConnectionView {
  revision: number;
  kind: HrKind;
  credentialsHint: string;
  ownedFields: HrField[];
  identityOwnedFields: HrIdentityField[];
  identityUpdatesPending?: number;
  matchBy: "email" | "employee_number";
  createPeople: boolean;
  deactivate: boolean;
  teamsFrom: "department" | "location" | null;
  syncHour: number;
  syncTimeZone: string;
  fieldMappings: HrFieldMappings;
  enabled: boolean;
  /** Self-hosted systems: the instance; Odoo: its database. */
  baseUrl: string | null;
  database: string | null;
  /** File import: transport, address and format (no secrets). */
  file: HrFileSettings | null;
  /** REST source: address, sign-in, pages and id (no secrets). */
  rest: HrRestSettings | null;
  /** Local connector: which one, whether it is connected and answers `people`. */
  connector: { id: string; name: string; type: string; online: boolean; people: boolean } | null;
  /** OrangeHRM: the administrator still has to allow access once in OrangeHRM. */
  needsAuthorization: boolean;
  /** OrangeHRM: the redirect address to register with the OAuth client. */
  oauthRedirectUrl: string | null;
  /** Runs apply only after an administrator confirmed a preview once. */
  confirmedAt: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  /** Public address; authenticated by the signature, never a URL bearer secret. */
  hookUrl: string | null;
  webhook: {
    configured: boolean;
    companyId: string | null;
    needsSetup: boolean;
    pending: boolean;
    lastReceivedAt: string | null;
  };
}

export interface HrRunCounts {
  people: number;
  suppressed: number;
  create: number;
  update: number;
  deactivate: number;
  reactivate: number;
  unchanged: number;
  skip: number;
  error: number;
}

export interface HrRunView {
  id: string;
  mode: "preview" | "apply";
  trigger: "schedule" | "manual" | "webhook";
  status: "running" | "succeeded" | "failed";
  counts: Partial<HrRunCounts>;
  error: string | null;
  errorCode: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface HrRunItemView {
  externalId: string;
  email: string | null;
  userId: string | null;
  action: "create" | "update" | "deactivate" | "reactivate" | "unchanged" | "skip" | "error";
  fields: string[];
  message: string | null;
}

/** HR systems the platform writes evidence back to (ADR 0074). */
export const hrEvidenceKinds = [
  "personio",
  "factorial",
  "hibob",
  "odoo",
  "frappe",
] as const satisfies readonly HrKind[];
export const supportsHrEvidence = (kind: HrKind): kind is (typeof hrEvidenceKinds)[number] =>
  (hrEvidenceKinds as readonly string[]).includes(kind);
/** HiBob: the custom table and which of its columns take what. */
export const HrEvidenceColumns = z
  .object({
    course: z.string().trim().min(1).max(100),
    completedAt: z.string().trim().min(1).max(100),
    validUntil: z.string().trim().min(1).max(100).nullable().default(null),
    score: z.string().trim().min(1).max(100).nullable().default(null),
  })
  .strict();
/**
 * Which completed trainings go back to the HR system, and where they land there. Personio: a
 * document category for the certificate; HiBob: a custom table; Factorial: the person shown as
 * author of uploaded certificates (none: no PDF); Odoo and Frappe HRMS need nothing.
 */
export const SaveHrEvidenceRequest = z
  .object({
    enabled: z.boolean(),
    /** The certificate as PDF too, where the system keeps documents. */
    pdf: z.boolean().default(true),
    /** Only required (mandatory) trainings, not recommended ones. */
    mandatoryOnly: z.boolean().default(false),
    personioCategoryId: z
      .string()
      .trim()
      .regex(/^\d{1,12}$/)
      .nullable()
      .default(null),
    hibobTableId: z.string().trim().min(1).max(100).nullable().default(null),
    hibobColumns: HrEvidenceColumns.nullable().default(null),
    factorialAuthorEmail: z.email().max(320).nullable().default(null),
  })
  .strict();
export type SaveHrEvidenceRequest = z.input<typeof SaveHrEvidenceRequest>;
export type HrEvidenceSettings = z.output<typeof SaveHrEvidenceRequest> & { since: string };
export interface HrEvidenceItemView {
  recordId: string;
  person: string;
  course: string;
  completedAt: string;
  status: "pending" | "sent" | "failed";
  attempts: number;
  error: string | null;
  sentAt: string | null;
}
export interface HrEvidenceView {
  /** The connected system, if any. */
  kind: HrKind | null;
  /** The connected system writes evidence; false for the others. */
  supported: boolean;
  settings: HrEvidenceSettings | null;
  counts: { pending: number; sent: number; failed: number };
  /** The latest deliveries, failed ones first. */
  items: HrEvidenceItemView[];
}
/** Where evidence can go in the connected system: Personio's document categories, HiBob's custom tables. */
export interface HrEvidenceTargets {
  categories: { id: string; name: string }[];
  tables: { id: string; name: string; columns: { id: string; name: string; type: string }[] }[];
}
