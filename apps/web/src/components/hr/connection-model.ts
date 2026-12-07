/** The HR connection's form model: its settings, defaults, and what the chosen system needs (ADR 0039, 0060, 0068). */
import {
  hrDefaultOwnedFields,
  isSelfHostedHr,
  type HrConnectionView,
  type HrField,
  type HrFieldMappings,
  type HrFileSettings,
  type HrIdentityField,
  type HrRestSettings,
} from "@academy/contracts";

export interface Settings {
  ownedFields: HrField[];
  identityOwnedFields: HrIdentityField[];
  matchBy: "email" | "employee_number";
  createPeople: boolean;
  deactivate: boolean;
  teamsFrom: "department" | "location" | null;
  syncHour: number;
  syncTimeZone: string;
  fieldMappings: HrFieldMappings;
  enabled: boolean;
}

/** The connectors this repository ships for HR sources (ADR 0063); others give their own manifest id. */
export const PEOPLE_CONNECTORS = ["academy.people-ldap", "academy.people-csv"] as const;
/** Protocol names, not translated. */
export const TRANSPORTS: Record<HrFileSettings["transport"], string> = { https: "HTTPS", sftp: "SFTP" };
export const emptyFile: HrFileSettings = {
  transport: "https",
  url: null,
  auth: "none",
  host: null,
  port: 22,
  path: null,
  hostKey: null,
  encoding: "utf-8",
  delimiter: "auto",
  layout: "standard",
};
/** DATEV's export is offered as a system of its own: a CSV file with its layout (ADR 0068). */
export type Choice = HrConnectionView["kind"] | "datev";
/** Windows-1252 bytes, as DATEV writes its exports (the characters of the sample only). */
export const cp1252 = (s: string) =>
  new Uint8Array([...s].map((ch) => (ch.charCodeAt(0) < 256 ? ch.charCodeAt(0) : 0x3f)));
/** Example addresses for the address field, by system. */
export const ADDRESS_EXAMPLES: Partial<Record<HrConnectionView["kind"] | "other", string>> = {
  workday: "https://wd3-services1.myworkday.com/ccx/service/customreport2/acme/ISU_Academy/Academy_People",
  successfactors: "https://api55.sapsf.eu",
  other: "https://hr.example.com",
};
export const emptyRest: HrRestSettings = {
  url: "",
  auth: "bearer",
  headerName: null,
  tokenUrl: null,
  scope: null,
  itemsPath: null,
  idPath: "id",
  pagination: { mode: "none", param: "page", sizeParam: null, size: 100, start: 1, nextPath: null },
};

export const defaults: Settings = {
  ownedFields: [...hrDefaultOwnedFields],
  identityOwnedFields: [],
  matchBy: "email",
  createPeople: true,
  deactivate: true,
  teamsFrom: null,
  syncHour: 3,
  syncTimeZone: "",
  fieldMappings: {},
  enabled: true,
};

/** A stored connection's settings, as the form edits them. */
export const settingsOf = (c: HrConnectionView): Settings => {
  const {
    ownedFields,
    identityOwnedFields,
    matchBy,
    createPeople,
    deactivate,
    teamsFrom,
    syncHour,
    syncTimeZone,
    fieldMappings,
    enabled,
  } = c;
  return {
    ownedFields,
    identityOwnedFields,
    matchBy,
    createPeople,
    deactivate,
    teamsFrom,
    syncHour,
    syncTimeZone,
    fieldMappings,
    enabled,
  };
};

type Kind = HrConnectionView["kind"];

/** Whether the chosen way in needs a sign-in. */
export const needsLoginOf = (kind: Kind, rest: HrRestSettings, file: HrFileSettings) =>
  kind === "connector"
    ? false
    : kind === "rest"
      ? rest.auth !== "none"
      : kind !== "file" || file.transport === "sftp" || file.auth !== "none";

/** The texts its sign-in fields are labelled with. */
/** The sign-in fields' texts by the way in: the system's own, a REST sign-in's, an SFTP server's or a file's. */
export type CredentialKey =
  | Exclude<Kind, "connector" | "rest" | "file">
  | Exclude<HrRestSettings["auth"], "header" | "none">
  | "rest_header"
  | "sftp"
  | "basic"
  | "bearer";

export const credentialKeyOf = (kind: Kind, rest: HrRestSettings, file: HrFileSettings): CredentialKey =>
  kind === "connector"
    ? "bearer"
    : kind === "rest"
      ? rest.auth === "header"
        ? "rest_header"
        : rest.auth === "none"
          ? "bearer"
          : rest.auth
      : kind !== "file"
        ? kind
        : file.transport === "sftp"
          ? "sftp"
          : file.auth === "bearer"
            ? "bearer"
            : "basic";

/** What the form saves: the chosen system's own parts only, sign-in only when given. */
export function saveBody(
  f: {
    kind: Kind;
    clientId: string;
    clientSecret: string;
    settings: Settings;
    baseUrl: string;
    database: string;
    privateKey: string;
    rest: HrRestSettings;
    connectorId: string | null;
  },
  fileSettings: HrFileSettings,
) {
  const { kind, clientId, clientSecret, settings, baseUrl, database, privateKey, rest, connectorId } = f;
  const fieldMappings =
    kind === "personio"
      ? settings.fieldMappings
      : Object.fromEntries(Object.entries(settings.fieldMappings).map(([fl, m]) => [fl, { ...m!, by: "id" as const }]));
  return {
    kind,
    ...(clientId && clientSecret ? { clientId: clientId.trim(), clientSecret: clientSecret.trim() } : {}),
    ...settings,
    fieldMappings,
    ...(isSelfHostedHr(kind) ? { baseUrl: baseUrl.trim() } : {}),
    ...(kind === "odoo" || kind === "successfactors" ? { database: database.trim() } : {}),
    ...(kind === "successfactors" && privateKey.trim() ? { privateKey: privateKey.trim() } : {}),
    ...(kind === "file" ? { file: fileSettings, ...(privateKey.trim() ? { privateKey: privateKey.trim() } : {}) } : {}),
    ...(kind === "rest" ? { rest } : {}),
    ...(kind === "connector" ? { connectorId } : {}),
  };
}
