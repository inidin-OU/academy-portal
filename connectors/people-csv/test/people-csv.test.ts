import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConnectorManifest, PeopleUpload } from "@academy/connector-protocol";
import { parseCsv, peopleCsv, toPeople } from "../src/connector";

let dir: string;
const quiet = { info() {}, warn() {}, error() {} };
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "people-csv-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("people from a local CSV file", () => {
  it("has a manifest that answers people with local settings only", () => {
    const m = ConnectorManifest.parse(peopleCsv.manifest);
    expect(m.capabilities.people).toBe(true);
    expect(m.settings.every((s) => s.scope === "local")).toBe(true);
  });

  it("reads a DATEV-style export: Windows encoding, `;`, German dates and status, managers by address", async () => {
    const text =
      "email;firstName;lastName;department;entryDate;endDate;status;managerEmail\r\n" +
      "jo@ex.de;Jö;Müller;Lohn;01.02.2020;;aktiv;\r\n" +
      "ul@ex.de;Ul;Weiß;Lohn;15.08.2022;;aktiv;jo@ex.de\r\n" +
      "al@ex.de;Al;Alt;Lohn;01.01.2010;31.12.2023;ausgetreten;\r\n";
    const bytes = Buffer.from([...text].map((c) => ({ ö: 0xf6, ü: 0xfc, ß: 0xdf })[c] ?? c.charCodeAt(0)));
    const file = join(dir, "export.csv");
    await writeFile(file, bytes);
    const people = await peopleCsv.people!({ file, idColumn: "email", encoding: "windows-1252" }, quiet);
    expect(people).toHaveLength(3);
    expect(people[0]).toMatchObject({
      externalId: "jo@ex.de",
      firstName: "Jö",
      lastName: "Müller",
      active: true,
      fields: { department: "Lohn", entryDate: "2020-02-01" },
    });
    expect(people[1]!.managerExternalId).toBe("jo@ex.de");
    expect(people[2]).toMatchObject({ active: false, endDate: "2023-12-31" });
    expect(PeopleUpload.parse({ people }).people).toHaveLength(3);
    expect((await peopleCsv.test({ file, idColumn: "email", encoding: "windows-1252" })).account).toContain("3 rows");
  });

  it("uses staff numbers as ids, and refuses duplicates and unknown status words", () => {
    const rows = parseCsv("employeeNumber,email,managerId\n1,a@x.de,\n2,b@x.de,1\n");
    expect(toPeople(rows, "employeeNumber").map((p) => [p.externalId, p.managerExternalId])).toEqual([
      ["1", null],
      ["2", "1"],
    ]);
    expect(() => toPeople(parseCsv("employeeNumber\n1\n1\n"), "employeeNumber")).toThrow(/twice/);
    expect(() => toPeople(parseCsv("email,status\na@x.de,maybe\n"), "email")).toThrow(/status/);
    expect(() => toPeople(parseCsv("name\nA\n"), "email")).toThrow(/no email column/);
  });

  it("reads a DATEV master-data export with German column names (ADR 0068)", () => {
    const rows = parseCsv(
      "Personalnummer;Vorname;Name;E-Mail;Tätigkeit;Abteilung;Eintrittsdatum;Austrittsdatum;Personalnummer Vorgesetzter\r\n" +
        "00012;Jörg;Müller;jm@ex.de;Einkäufer;Einkauf;01.02.2020 00:00:00;;\r\n00013;Ute;Weiß;;Assistenz;Einkauf;15.08.2022;31.12.2023;00012\r\n",
    );
    const people = toPeople(rows, "employeeNumber", "2026-10-27", "datev");
    expect(people[0]).toMatchObject({
      externalId: "00012",
      email: "jm@ex.de",
      firstName: "Jörg",
      lastName: "Müller",
      active: true,
      fields: { jobTitle: "Einkäufer", department: "Einkauf", employeeNumber: "00012", entryDate: "2020-02-01" },
    });
    expect(people[0]).not.toHaveProperty("name");
    expect(people[1]).toMatchObject({ email: null, active: false, endDate: "2023-12-31", managerExternalId: "00012" });
    expect(() => toPeople(rows, "email", "2026-10-27")).toThrow(/no email column/);
    expect(() => toPeople(parseCsv("Vorname\nA\n"), "employeeNumber", undefined, "datev")).toThrow(
      /DATEV: Personalnummer/,
    );
  });
});
