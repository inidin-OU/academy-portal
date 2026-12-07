/**
 * A small CSV reader for spreadsheet imports (people lists saved from Excel, Numbers,
 * LibreOffice or Google Sheets). Handles quoted fields, doubled quotes inside quotes,
 * commas, semicolons or tabs as separators (guessed from the first line), CRLF/CR/LF
 * line ends and a leading byte-order mark.
 */

import type { Role } from "@academy/contracts";

export type Delimiter = "," | ";" | "\t";

/** Picks the separator that appears most often in the first line (outside quotes). */
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (const ch of text.replace(/^\uFEFF/, "")) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && ch in counts) counts[ch as Delimiter]++;
  }
  const best = (Object.entries(counts) as [Delimiter, number][]).sort((a, b) => b[1] - a[1])[0]!;
  return best[1] > 0 ? best[0] : ",";
}

/** Splits CSV text into rows of fields. Blank lines are dropped. */
export function parseCsv(input: string, delimiter: Delimiter = detectDelimiter(input)): string[][] {
  return parseCsvLines(input, delimiter).map((r) => r.fields);
}

/** Like parseCsv, with the (1-based) line in the file where each row starts. */
export function parseCsvLines(
  input: string,
  delimiter: Delimiter = detectDelimiter(input),
): { fields: string[]; line: number }[] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: { fields: string[]; line: number }[] = [];
  let line = 1;
  let rowStart = 1;
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let fieldQuoted = false;

  const endField = () => {
    row.push(field);
    field = "";
    fieldQuoted = false;
  };
  const endRow = () => {
    endField();
    if (row.some((f) => f.trim() !== "")) rows.push({ fields: row, line: rowStart });
    row = [];
    rowStart = line;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else {
        if (ch === "\n" || (ch === "\r" && text[i + 1] !== "\n")) line++;
        field += ch;
      }
      continue;
    }
    // A quote opens a quoted field only at its start (spaces before it are ignored); elsewhere it's a plain character.
    if (ch === '"' && !fieldQuoted && field.trim() === "") {
      quoted = true;
      fieldQuoted = true;
      field = "";
    } else if (ch === delimiter) endField();
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      line++;
      endRow();
    } else field += ch;
  }
  if (field !== "" || row.length) endRow();
  return rows;
}

// ── People lists ──────────────────────────────────────────────────────────

export interface PersonRow {
  name: string;
  email: string;
  role?: string;
  /** Age group and status (ADR 0216), as written; the server reads keys and usual names. */
  ageGroup?: string;
  status?: string;
}

/** Lower case, no accents, letters and digits only: "E-Mail-Adresse" → "emailadresse". */
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

// Column names in English, German, French, Spanish, Italian and Estonian.
const HEADERS = {
  name: [
    "name",
    "fullname",
    "nameandsurname",
    "nom",
    "nomcomplet",
    "nombre",
    "nombrecompleto",
    "nome",
    "nomecompleto",
    "teilnehmer",
    "person",
    "participant",
    "nimi",
    "taisnimi",
    "osaleja",
  ],
  first: ["firstname", "givenname", "forename", "first", "vorname", "prenom", "nomdepila", "eesnimi"],
  last: [
    "lastname",
    "surname",
    "familyname",
    "last",
    "nachname",
    "familienname",
    "nomdefamille",
    "apellido",
    "apellidos",
    "cognome",
    "perekonnanimi",
    "perenimi",
  ],
  email: [
    "email",
    "mail",
    "emailaddress",
    "emailadresse",
    "mailadresse",
    "adressemail",
    "adresseemail",
    "adresseelectronique",
    "courriel",
    "correo",
    "correoelectronico",
    "direcciondecorreo",
    "direcciondecorreoelectronico",
    "posta",
    "postaelettronica",
    "indirizzoemail",
    "epost",
    "eposti",
    "epostiaadress",
    "meil",
    "meiliaadress",
  ],
  role: ["role", "rolle", "rol", "ruolo", "funktion", "fonction", "funcion", "funzione", "roll"],
  ageGroup: [
    "age",
    "agegroup",
    "alter",
    "altersgruppe",
    "trancheage",
    "tranchedage",
    "edad",
    "grupodeedad",
    "eta",
    "fasciadieta",
    "fasciadeta",
    "vanus",
    "vanuseruhm",
  ],
  status: [
    "status",
    "beschaftigung",
    "beschaeftigung",
    "statut",
    "situacion",
    "estado",
    "stato",
    "posizione",
    "engagement",
    "staatus",
    "olek",
  ],
} as const;
type Column = keyof typeof HEADERS;

function columnOf(header: string): Column | undefined {
  const h = norm(header);
  if (!h) return undefined;
  for (const col of Object.keys(HEADERS) as Column[]) if ((HEADERS[col] as readonly string[]).includes(h)) return col;
  if (h.includes("mail")) return "email";
  return undefined;
}

// Role names people are likely to type, in the six languages.
const ROLES: Record<Role, string[]> = {
  student: [
    "learner",
    "student",
    "pupil",
    "participant",
    "lernende",
    "lernender",
    "lernenderin",
    "schuler",
    "schulerin",
    "teilnehmer",
    "teilnehmerin",
    "apprenant",
    "apprenante",
    "eleve",
    "etudiant",
    "etudiante",
    "estudiante",
    "alumno",
    "alumna",
    "aprendiz",
    "participante",
    "studente",
    "studentessa",
    "allievo",
    "allieva",
    "partecipante",
    "oppija",
    "opilane",
    "uliopilane",
    "osaleja",
  ],
  trainer: [
    "instructor",
    "teacher",
    "trainer",
    "tutor",
    "lehrkraft",
    "lehrer",
    "lehrerin",
    "dozent",
    "dozentin",
    "trainerin",
    "ausbilder",
    "ausbilderin",
    "formateur",
    "formatrice",
    "enseignant",
    "enseignante",
    "professeur",
    "professeure",
    "docente",
    "profesor",
    "profesora",
    "formador",
    "formadora",
    "insegnante",
    "formatore",
    "formatrice",
    "professore",
    "professoressa",
    "koolitaja",
    "opetaja",
    "juhendaja",
    "lektor",
  ],
  org_admin: [
    "admin",
    "administrator",
    "administratorin",
    "administrateur",
    "administratrice",
    "administrador",
    "administradora",
    "amministratore",
    "amministratrice",
    "administraator",
    "haldur",
  ],
  global_admin: [
    "globaladmin",
    "globaladministrator",
    "owner",
    "globaleradministrator",
    "globaleadministratorin",
    "administrateurglobal",
    "administradorglobal",
    "amministratoreglobale",
    "globaalneadministraator",
    "peaadministraator",
    "omanik",
  ],
  accounting: [
    "accounting",
    "accountant",
    "finance",
    "buchhaltung",
    "buchhalter",
    "buchhalterin",
    "comptabilite",
    "comptable",
    "contabilidad",
    "contable",
    "contabilita",
    "contabile",
    "raamatupidamine",
    "raamatupidaja",
  ],
  hr: [
    "hr",
    "humanresources",
    "personal",
    "personalabteilung",
    "personalwesen",
    "rh",
    "ressourceshumaines",
    "rrhh",
    "recursoshumanos",
    "risorseumane",
    "personaliosakond",
    "personalitootaja",
  ],
  mentor: ["mentor", "mentorin", "mentore", "mentora", "coach"],
  mentee: ["mentee", "mentoree", "mentorizado", "mentorizada", "coachee", "juhendatav", "mentii"],
};

/**
 * Maps typed roles ("Lehrkraft", "Teacher + Mentor", "élève") to role codes, joined by ";" for the
 * server; unknown text is kept so the server can flag it.
 */
export function normaliseRole(value: string): string | undefined {
  const parts = value
    .split(/[;|/+,]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return undefined;
  return parts
    .map((part) => {
      // French "mentoré" (mentee) and Italian "mentore" (mentor) only differ by the accent.
      if (/^mentoré(e)?$/i.test(part)) return "mentee";
      const v = norm(part);
      for (const [role, names] of Object.entries(ROLES)) if (names.includes(v)) return role;
      return part;
    })
    .join(";");
}

export interface PeopleSheet {
  rows: PersonRow[];
  /** The line in the file each row came from (1-based, counting the header), for messages. */
  lines: number[];
  /** Whether the first line was recognised as column names. */
  header: boolean;
}

/**
 * Reads a people list: a header row with name/email/role columns (in any of the five
 * languages, or first and last name in separate columns), or, without recognisable
 * column names, the columns name, email, role in that order.
 */
export function readPeople(text: string): PeopleSheet {
  const parsed = parseCsvLines(text);
  const table = parsed.map((r) => r.fields);
  if (!table.length) return { rows: [], lines: [], header: false };
  const first = table[0]!;
  const cols = first.map(columnOf);
  const header = cols.includes("email") || cols.includes("name") || (cols.includes("first") && cols.includes("last"));
  const at = (c: Column) => cols.indexOf(c);
  const idx = header
    ? {
        name: at("name"),
        first: at("first"),
        last: at("last"),
        email: at("email"),
        role: at("role"),
        ageGroup: at("ageGroup"),
        status: at("status"),
      }
    : { name: 0, first: -1, last: -1, email: 1, role: 2, ageGroup: 3, status: 4 };
  const data = header ? parsed.slice(1) : parsed;
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
  const rows: PersonRow[] = [];
  const lines: number[] = [];
  data.forEach(({ fields: r, line }) => {
    const name = [cell(r, idx.first), cell(r, idx.name), cell(r, idx.last)].filter(Boolean).join(" ");
    const email = cell(r, idx.email);
    if (!name && !email) return;
    const role = normaliseRole(cell(r, idx.role));
    const ageGroup = cell(r, idx.ageGroup),
      status = cell(r, idx.status);
    rows.push({
      name,
      email,
      ...(role ? { role } : {}),
      ...(ageGroup ? { ageGroup } : {}),
      ...(status ? { status } : {}),
    });
    lines.push(line);
  });
  return { rows, lines, header };
}

/**
 * A cell a spreadsheet would read as a formula (=, +, -, @, or a tab or line break first) gets a
 * leading apostrophe, as the API's own CSV files do (modules/teams/report-format.ts); a plain
 * number stays as it is. Names come from people themselves.
 */
export const formulaSafe = (v: string) =>
  /^[-+]?\d+([.,]\d+)?$/.test(v) || !(/^\s*[=+\-@]/.test(v) || /^[\t\r\n]/.test(v)) ? v : `'${v}`;

const quote = (raw: string, d: Delimiter) => {
  const v = formulaSafe(raw);
  return /["\r\n]/.test(v) || v.includes(d) ? `"${v.replace(/"/g, '""')}"` : v;
};

/** Builds CSV text (with a byte-order mark, so Excel reads accents correctly). */
export function toCsv(rows: string[][], delimiter: Delimiter = ","): string {
  return "\uFEFF" + rows.map((r) => r.map((v) => quote(v, delimiter)).join(delimiter)).join("\r\n") + "\r\n";
}
