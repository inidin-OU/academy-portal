/**
 * Column names of people exports (ADR 0068), shared by the HR file import and the local CSV
 * connector. "standard" is the academy's own sample file. "datev" reads the German names of a
 * master-data export from DATEV Lohn und Gehalt or LODAS (Daten-Analyse-System), whose fields
 * each payroll office chooses itself; there "Name" is the surname.
 */
export const peopleColumnLayouts = ["standard", "datev"] as const;
export type PeopleColumnLayout = (typeof peopleColumnLayouts)[number];

export const peopleColumnFields = [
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
export type PeopleColumnField = (typeof peopleColumnFields)[number];

/** In order of preference; the first name of each is the one in the DATEV sample file. */
export const datevPeopleColumns: Record<PeopleColumnField, readonly string[]> = {
  employeeNumber: ["Personalnummer", "PNR", "Pers.-Nr.", "Personal-Nr.", "PersNr"],
  firstName: ["Vorname"],
  lastName: ["Familienname", "Nachname", "Name"],
  name: [],
  email: ["E-Mail", "E-Mail-Adresse", "Email", "E-Mail Mitarbeiter", "Email Mitarbeiter", "E-Mail geschäftlich"],
  jobTitle: ["Tätigkeit", "Ausgeübte Tätigkeit", "Berufsbezeichnung", "Tätigkeitsbezeichnung", "Stellenbezeichnung"],
  department: ["Abteilung", "Abteilungsbezeichnung"],
  location: ["Betriebsstätte", "Standort", "Arbeitsort"],
  entryDate: ["Eintrittsdatum", "Eintritt", "Erstes Eintrittsdatum", "Beschäftigungsbeginn"],
  endDate: ["Austrittsdatum", "Austritt", "Beschäftigungsende"],
  status: ["Status"],
  managerEmail: ["E-Mail Vorgesetzter", "E-Mail Vorgesetzte", "Vorgesetzter E-Mail"],
  managerId: ["Personalnummer Vorgesetzter", "PNR Vorgesetzter"],
};

/** The columns of the DATEV sample file. */
export const datevSampleColumns = (
  [
    "employeeNumber",
    "firstName",
    "lastName",
    "email",
    "jobTitle",
    "department",
    "location",
    "entryDate",
    "endDate",
    "managerEmail",
  ] as const
).map((f) => datevPeopleColumns[f][0]!);

/** Case, umlauts, spaces and punctuation do not count: "Pers.-Nr." is "persnr", "Tätigkeit" "taetigkeit". */
const loose = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");

/**
 * Where a field is in this header row: the column chosen for it, else the layout's names. In the
 * DATEV layout the academy's own names still work, except `name`, which DATEV uses for the surname.
 */
export function peopleColumnIndex(
  header: readonly string[],
  layout: PeopleColumnLayout,
  chosen: Partial<Record<string, string>> = {},
) {
  const exact = new Map<string, number>();
  const near = new Map<string, number>();
  header.forEach((h, i) => {
    if (!exact.has(h.trim().toLowerCase())) exact.set(h.trim().toLowerCase(), i);
    if (!near.has(loose(h))) near.set(loose(h), i);
  });
  return (field: string): number | undefined => {
    const pick = chosen[field];
    if (pick) return exact.get(pick.trim().toLowerCase());
    if (layout === "datev") {
      for (const name of datevPeopleColumns[field as PeopleColumnField] ?? []) {
        const i = near.get(loose(name));
        if (i !== undefined) return i;
      }
      if (field === "name") return undefined;
    }
    return exact.get(field.toLowerCase());
  };
}

/** A day as YYYY-MM-DD from ISO or the German day.month.year, with or without a time after it. */
export function peopleDay(value: string): string | null {
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const eu = value.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/);
  if (eu) return `${eu[3]}-${eu[2]!.padStart(2, "0")}-${eu[1]!.padStart(2, "0")}`;
  return null;
}
