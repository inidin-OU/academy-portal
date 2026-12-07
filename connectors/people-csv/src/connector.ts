/** Implements the source operations and field mappings declared by this connector. */
import { readFile, stat } from "node:fs/promises";
import { ConnectorError, type ConnectorPerson, type SettingValues } from "@academy/connector-protocol";
import { peopleColumnIndex, peopleDay, type PeopleColumnLayout } from "@academy/connector-protocol";
import { defineConnector, noDocuments, type Connector } from "@academy/connector-sdk";
import manifest from "../manifest.json" with { type: "json" };

const MAX_BYTES = 20 * 1024 * 1024;

/** RFC 4180 with the usual exports in mind: a byte-order mark, quotes, and `,` `;` or tab between fields (from the first row). */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const sep = ([";", "\t", ","] as const)
    .map((d) => [d, firstLine.split(d).length] as const)
    .sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  if (quoted) throw new ConnectorError("source_unreachable", "the file ends inside a quoted field");
  row.push(field);
  if (row.some((v) => v.trim())) rows.push(row);
  return rows;
}

const day = (v: string | null): string | null => {
  if (!v) return null;
  const parsed = peopleDay(v);
  if (parsed) return parsed;
  throw new ConnectorError("source_unreachable", `"${v.slice(0, 30)}" is not a date`);
};
const ACTIVE = new Set(["active", "aktiv", "1", "true", "yes", "ja"]);
const INACTIVE = new Set(["inactive", "inaktiv", "0", "false", "no", "nein", "left", "ausgetreten"]);

/** Rows to people with the layout's column names (case does not matter; ADR 0068 for DATEV). */
export function toPeople(
  rows: string[][],
  idColumn: "email" | "employeeNumber",
  now = new Date().toISOString().slice(0, 10),
  layout: PeopleColumnLayout = "standard",
): ConnectorPerson[] {
  const [header, ...body] = rows;
  if (!header) throw new ConnectorError("source_unreachable", "the file is empty");
  const column = peopleColumnIndex(header, layout);
  if (column(idColumn) === undefined)
    throw new ConnectorError(
      "settings_invalid",
      `the file has no ${idColumn} column${layout === "datev" ? ` (DATEV: ${idColumn === "email" ? "E-Mail" : "Personalnummer"})` : ""}`,
    );
  const get = (row: string[], col: string) => {
    const i = column(col);
    return i === undefined ? undefined : row[i]?.trim() || null;
  };
  const has = (col: string) => column(col) !== undefined;
  const idByEmail = new Map<string, string>();
  for (const row of body) {
    const email = get(row, "email")?.toLowerCase();
    const id = idColumn === "email" ? email : get(row, "employeeNumber");
    if (email && id) idByEmail.set(email, id);
  }
  const namesOf = (row: string[]) => {
    const first = get(row, "firstName");
    return {
      ...(first ? { firstName: first } : {}),
      ...(has("lastName") ? { lastName: get(row, "lastName") ?? "" } : {}),
      ...(has("name") ? { name: get(row, "name") ?? null } : {}),
    };
  };
  const managerOf = (row: string[]) => {
    const managerEmail = get(row, "managerEmail")?.toLowerCase();
    return has("managerId")
      ? { managerExternalId: get(row, "managerId") ?? null }
      : has("managerEmail")
        ? { managerExternalId: managerEmail ? (idByEmail.get(managerEmail) ?? null) : null }
        : {};
  };
  const seen = new Set<string>();
  return body.map((row) => {
    const email = get(row, "email")?.toLowerCase() ?? null;
    const externalId = idColumn === "email" ? email : (get(row, "employeeNumber") ?? null);
    if (!externalId) throw new ConnectorError("source_unreachable", `a row has no ${idColumn}`);
    if (seen.has(externalId)) throw new ConnectorError("source_unreachable", `${idColumn} ${externalId} appears twice`);
    seen.add(externalId);
    const status = get(row, "status")?.toLowerCase();
    if (status && !ACTIVE.has(status) && !INACTIVE.has(status))
      throw new ConnectorError("source_unreachable", `unknown status "${status}"`);
    const endDate = has("endDate") ? day(get(row, "endDate") ?? null) : null;
    const person: ConnectorPerson = {
      externalId,
      email,
      ...namesOf(row),
      active: status ? ACTIVE.has(status) : !endDate || endDate >= now,
      endDate,
      fields: Object.fromEntries(
        (["jobTitle", "department", "location", "employeeNumber", "entryDate"] as const)
          .filter(has)
          .map((f) => [f, f === "entryDate" ? day(get(row, f) ?? null) : (get(row, f) ?? null)]),
      ),
      ...managerOf(row),
    };
    return person;
  });
}

async function read(settings: SettingValues): Promise<string[][]> {
  const path = String(settings.file ?? "");
  if (!path) throw new ConnectorError("settings_invalid", "the CSV file is not set");
  const info = await stat(path).catch(() => {
    throw new ConnectorError("source_unreachable", `${path} can't be read from here`);
  });
  if (info.size > MAX_BYTES) throw new ConnectorError("too_large", "the file is larger than 20 MB");
  const bytes = await readFile(path);
  const encoding = settings.encoding === "windows-1252" ? "windows-1252" : "utf-8";
  return parseCsv(new TextDecoder(encoding, { fatal: encoding === "utf-8" }).decode(bytes));
}

export const peopleCsv: Connector = defineConnector({
  manifest,
  ...noDocuments,
  async test(settings) {
    const rows = await read(settings);
    return { account: `${String(settings.file)} (${Math.max(0, rows.length - 1)} rows)` };
  },
  async people(settings, log) {
    const people = toPeople(
      await read(settings),
      settings.idColumn === "employeeNumber" ? "employeeNumber" : "email",
      undefined,
      settings.layout === "datev" ? "datev" : "standard",
    );
    log.info(`read ${people.length} people from ${String(settings.file)}`);
    return people;
  },
});
