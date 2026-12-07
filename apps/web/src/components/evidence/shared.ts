/**
 * What the evidence page and its parts share: the columns of a training-history CSV, the empty add form, the proof
 * file as an upload, and turning CSV text into import rows. Plain values and functions, no React.
 */
import { parseCsv } from "@/lib/csv";

/** The columns a training-history CSV may have; externalId and email are required. */
export const columns = [
  "externalId",
  "email",
  "title",
  "provider",
  "completedOn",
  "validUntil",
  "passed",
  "score",
  "requirementId",
  "courseId",
];
/** The add form when nothing is typed yet. */
export const emptyForm = {
  userId: "",
  title: "",
  provider: "",
  completedOn: "",
  validUntil: "",
  passed: true,
  score: "",
  source: "",
};
/** The form of the add window. */
export type EvidenceForm = typeof emptyForm;
/** The class of every table cell on the evidence page. */
export const cell = "px-3 py-2 text-left align-top";

/** The proof file as its name and Base64 content, for the upload. */
export async function attachment(file: File) {
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]!);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  return { name: file.name, contentBase64: data };
}

/**
 * The rows of a training-history CSV, or null when its header is not usable (no externalId or email, an unknown or
 * repeated column). A row with the wrong number of cells becomes an empty row, which the import reports.
 */
export function csvRows(csvText: string): Record<string, unknown>[] | null {
  const [header, ...rows] = parseCsv(csvText);
  if (
    !header ||
    !header.includes("externalId") ||
    !header.includes("email") ||
    header.some((h) => !columns.includes(h)) ||
    new Set(header).size !== header.length
  ) {
    return null;
  }
  return rows.map((cells) => {
    if (cells.length !== header.length) return {};
    const row: Record<string, unknown> = {};
    header.forEach((key, i) => {
      const value = cells[i]!.trim();
      if (!value) return;
      row[key] =
        key === "score"
          ? Number.isFinite(Number(value))
            ? Number(value)
            : value
          : key === "passed"
            ? value === "true"
              ? true
              : value === "false"
                ? false
                : value
            : value;
    });
    return row;
  });
}
