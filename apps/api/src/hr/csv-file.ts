/** The HR source that reads people from a CSV file, fetched over HTTPS or SFTP, and the CSV parser it uses. */
import { createHash } from "node:crypto";
import {
  peopleColumnIndex,
  peopleDay,
  type HrFieldMappings,
  type HrFileSettings,
  type HrSourceField,
} from "@academy/contracts";
import { Client, type ConnectConfig } from "ssh2";
import { HttpError } from "../errors.js";
import { ProviderError, outboundFetch } from "../integrations/http.js";
import { checkPeople, finishPerson, incomplete, text, today } from "./common.js";
import type { HrPerson, HrSource } from "./source.js";

const NAME = "CSV file";
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_ROWS = 100_000;

/** RFC 4180 with the usual exports in mind: a byte-order mark, quotes, and `,` `;` or tab between fields. */
export function parseCsv(input: string, delimiter: HrFileSettings["delimiter"]): string[][] {
  const textIn = input.replace(/^﻿/, "");
  const firstLine = textIn.slice(0, textIn.search(/\r?\n|$/));
  const sep =
    delimiter !== "auto"
      ? delimiter
      : ([";", "\t", ","] as const)
          .map((d) => [d, firstLine.split(d).length] as const)
          .sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < textIn.length; i++) {
    const c = textIn[i]!;
    if (quoted) {
      if (c === '"' && textIn[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && textIn[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
      if (rows.length > MAX_ROWS + 1)
        throw new HttpError(422, "hr_file_too_large", "The file has more than 100,000 rows.");
    } else field += c;
  }
  if (quoted) throw new HttpError(422, "hr_file_invalid", "The file ends inside a quoted field.");
  row.push(field);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

/** ISO days, or the German/European day.month.year of many exports (a time after it is ignored). */
function day(value: string | null): string | null {
  if (!value) return null;
  const parsed = peopleDay(value);
  if (parsed) return parsed;
  throw new HttpError(409, "hr_mapping_invalid", "An HR field has an invalid date, address or text length.");
}
const ACTIVE = new Set(["active", "aktiv", "1", "true", "yes", "ja", "employed", "beschäftigt"]);
const INACTIVE = new Set(["inactive", "inaktiv", "0", "false", "no", "nein", "left", "ausgetreten", "terminated"]);

/** The host key as administrators compare it (OpenSSH's form). */
export const fingerprint = (key: Buffer) =>
  `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`;

/** Thrown when the SFTP server's key is not the confirmed one; carries the key it showed. */
export class HostKeyError extends HttpError {
  constructor(
    readonly fingerprint: string,
    confirmed: boolean,
  ) {
    super(
      409,
      confirmed ? "hr_sftp_host_changed" : "hr_sftp_host_unconfirmed",
      confirmed
        ? "The SFTP server's host key changed. Check it before confirming the new one."
        : "Confirm the SFTP server's host key.",
      { fingerprint },
    );
  }
}

/** The file's sign-in: a user name and password or token, or an SFTP private key. */
export interface FileCredentials {
  clientId: string;
  clientSecret: string;
  privateKey?: string;
}

function readSftp(settings: HrFileSettings, creds: FileCredentials, address: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    let shown: string | null = null;
    const fail = (err: unknown) => {
      client.end();
      reject(err);
    };
    const config: ConnectConfig = {
      host: address,
      port: settings.port,
      username: creds.clientId,
      readyTimeout: 20_000,
      ...(creds.privateKey
        ? { privateKey: creds.privateKey, ...(creds.clientSecret ? { passphrase: creds.clientSecret } : {}) }
        : { password: creds.clientSecret }),
      // Trust on first use, by an administrator: an unconfirmed or changed key ends the connection.
      hostVerifier: (key: Buffer) => {
        shown = fingerprint(key);
        return shown === settings.hostKey;
      },
    };
    client.on("ready", () =>
      client.sftp((err, sftp) => {
        if (err) return fail(new ProviderError(NAME, 502, err.message));
        sftp.stat(settings.path!, (statErr, stats) => {
          if (statErr) return fail(new ProviderError(NAME, 404, "the file was not found on the SFTP server"));
          if (stats.size > MAX_BYTES)
            return fail(new HttpError(422, "hr_file_too_large", "The file is larger than 20 MB."));
          sftp.readFile(settings.path!, (readErr, data) => {
            client.end();
            if (readErr) return reject(new ProviderError(NAME, 502, readErr.message));
            resolve(data);
          });
        });
      }),
    );
    client.on("error", (err: Error & { level?: string }) => {
      if (shown && shown !== settings.hostKey) return fail(new HostKeyError(shown, !!settings.hostKey));
      fail(new ProviderError(NAME, err.level === "client-authentication" ? 401 : 0, err.message));
    });
    client.connect(config);
  });
}

async function readHttps(settings: HrFileSettings, creds: FileCredentials): Promise<Buffer> {
  const headers: Record<string, string> =
    settings.auth === "basic"
      ? { authorization: `Basic ${Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64")}` }
      : settings.auth === "bearer"
        ? { authorization: `Bearer ${creds.clientSecret}` }
        : {};
  let res: Response;
  try {
    res = await outboundFetch(settings.url!, { headers, redirect: "error", signal: AbortSignal.timeout(60_000) });
  } catch (err) {
    throw new ProviderError(
      NAME,
      0,
      `the file could not be fetched: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!res.ok) throw new ProviderError(NAME, res.status, `the server answered ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES)
    throw new HttpError(422, "hr_file_too_large", "The file is larger than 20 MB.");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new HttpError(422, "hr_file_too_large", "The file is larger than 20 MB.");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/**
 * People from a CSV file (ADR 0061), fetched over HTTPS or SFTP: exports of Workday reports,
 * DATEV, SAP or Excel. The id is the column the connection matches by (email or staff number);
 * a manager is given by id (`managerId`) or by address (`managerEmail`).
 */
export class CsvFile implements HrSource {
  constructor(
    private readonly settings: HrFileSettings,
    private readonly creds: FileCredentials,
    private readonly matchBy: "email" | "employee_number",
    private readonly mappings: HrFieldMappings,
    /** The address to connect to, already checked; for SFTP the host itself. */
    private readonly address: string,
  ) {}

  private async table(): Promise<{ header: string[]; rows: string[][] }> {
    const raw =
      this.settings.transport === "sftp"
        ? await readSftp(this.settings, this.creds, this.address)
        : await readHttps(this.settings, this.creds);
    const decoded = new TextDecoder(this.settings.encoding, { fatal: this.settings.encoding === "utf-8" }).decode(raw);
    const [header, ...rows] = parseCsv(decoded, this.settings.delimiter);
    if (!header) throw new HttpError(422, "hr_file_invalid", "The file is empty.");
    const names = header.map((h) => h.trim());
    if (new Set(names.map((n) => n.toLowerCase())).size !== names.length)
      throw new HttpError(422, "hr_file_invalid", "Two columns have the same name.");
    if (rows.length > MAX_ROWS) throw new HttpError(422, "hr_file_too_large", "The file has more than 100,000 rows.");
    return { header: names, rows };
  }

  async check(): Promise<string> {
    const { header, rows } = await this.table();
    return `${NAME} (${rows.length} rows, ${header.length} columns)`;
  }

  /** The column names, never values. */
  async fields(): Promise<HrSourceField[]> {
    return (await this.table()).header.map((h) => ({ id: h, globalId: null, label: h, type: "column" }));
  }

  async people(): Promise<HrPerson[]> {
    const { header, rows } = await this.table();
    // A field's column: the one chosen for it, else the layout's names (ADR 0068).
    const layout = this.settings.layout ?? "standard";
    const column = peopleColumnIndex(
      header,
      layout,
      Object.fromEntries(Object.entries(this.mappings).map(([f, r]) => [f, r?.key])),
    );
    const idField = this.matchBy === "email" ? "email" : "employeeNumber";
    if (column(idField) === undefined) {
      throw new HttpError(
        422,
        "hr_file_invalid",
        `The file has no ${idField} column${layout === "datev" ? ` (DATEV: ${idField === "email" ? "E-Mail" : "Personalnummer"})` : ""}.`,
      );
    }
    const get = (row: string[], field: string) => {
      const i = column(field);
      return i === undefined ? undefined : text(row[i] ?? "");
    };
    const has = (field: string) => column(field) !== undefined;
    const idByEmail = new Map<string, string>();
    const records = rows.map((row) => {
      const email = get(row, "email")?.toLowerCase() ?? null;
      const id = idField === "email" ? email : (get(row, "employeeNumber") ?? null);
      if (!id) throw new HttpError(422, "hr_file_invalid", `A row has no ${idField}.`);
      if (email) idByEmail.set(email, id);
      return { row, id, email };
    });
    const now = today();
    const people = records.map(({ row, id, email }) => {
      const status = get(row, "status")?.toLowerCase();
      const endDate = has("endDate") ? day(get(row, "endDate") ?? null) : null;
      if (status && !ACTIVE.has(status) && !INACTIVE.has(status))
        throw new HttpError(409, "hr_mapping_invalid", "Map status to ACTIVE or INACTIVE.");
      const first = get(row, "firstName");
      const last = get(row, "lastName");
      const managerById = has("managerId") ? (get(row, "managerId") ?? null) : undefined;
      const managerEmail = has("managerEmail") ? (get(row, "managerEmail")?.toLowerCase() ?? null) : undefined;
      const person: HrPerson = {
        externalId: id,
        email,
        name: get(row, "name") ?? ([first, last].filter(Boolean).join(" ") || null),
        ...(first ? { firstName: first } : {}),
        ...(has("lastName") ? { lastName: last ?? "" } : {}),
        // Without a status column, someone is employed until their last day.
        active: status ? ACTIVE.has(status) : !endDate || endDate >= now,
        endDate,
        fields: Object.fromEntries(
          (["jobTitle", "department", "location", "employeeNumber", "entryDate"] as const)
            .filter(has)
            .map((f) => [f, f === "entryDate" ? day(get(row, f) ?? null) : (get(row, f) ?? null)]),
        ),
        managerExternalId: managerOf(managerById, managerEmail, idByEmail),
      };
      // Columns are already applied; the check of values follows.
      return finishPerson(person, {}, {});
    });
    if (!people.length) throw incomplete(NAME);
    return checkPeople(NAME, people);
  }
}

/** The manager's id: from its id column, else by address among the file's people; undefined without either column. */
function managerOf(
  managerById: string | null | undefined,
  managerEmail: string | null | undefined,
  idByEmail: ReadonlyMap<string, string>,
): string | null | undefined {
  if (managerById !== undefined) return managerById;
  if (managerEmail === undefined) return undefined;
  return managerEmail ? (idByEmail.get(managerEmail) ?? null) : null;
}
