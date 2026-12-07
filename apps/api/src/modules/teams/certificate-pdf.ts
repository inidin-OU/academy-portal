/** The certificate PDF: a template filled with the person's values, laid out and drawn with pdf-lib. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { textLocale, type CertificateTemplateFields, type Locale, type TextLocale } from "@academy/contracts";

const require = createRequire(import.meta.url);
// DejaVu covers Latin, Greek and Cyrillic, so every European name prints as written.
let fonts: { regular: Uint8Array; bold: Uint8Array } | null = null;
const fontFiles = () =>
  (fonts ??= {
    regular: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf")),
    bold: readFileSync(require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf")),
  });

const words = {
  en: {
    title: "Certificate",
    body: "This certifies that\n# {name}\nhas successfully completed\n## {course}",
    completedOn: "Completed on",
    validUntil: "Valid until",
    result: "Result",
    team: "Team",
    verify: "Verify this certificate at {url}",
  },
  de: {
    title: "Zertifikat",
    body: "Hiermit wird bestätigt, dass\n# {name}\nerfolgreich abgeschlossen hat:\n## {course}",
    completedOn: "Abgeschlossen am",
    validUntil: "Gültig bis",
    result: "Ergebnis",
    team: "Team",
    verify: "Dieses Zertifikat prüfen unter {url}",
  },
  fr: {
    title: "Certificat",
    body: "Nous certifions que\n# {name}\na suivi avec succès\n## {course}",
    completedOn: "Terminé le",
    validUntil: "Valable jusqu’au",
    result: "Résultat",
    team: "Équipe",
    verify: "Vérifier ce certificat sur {url}",
  },
  es: {
    title: "Certificado",
    body: "Se certifica que\n# {name}\nha completado con éxito\n## {course}",
    completedOn: "Completado el",
    validUntil: "Válido hasta",
    result: "Resultado",
    team: "Equipo",
    verify: "Verifique este certificado en {url}",
  },
  it: {
    title: "Attestato",
    body: "Si attesta che\n# {name}\nha completato con successo\n## {course}",
    completedOn: "Completato il",
    validUntil: "Valido fino al",
    result: "Risultato",
    team: "Team",
    verify: "Verifica questo attestato su {url}",
  },
  et: {
    title: "Sertifikaat",
    body: "Käesolevaga tõendatakse, et\n# {name}\non edukalt läbinud kursuse\n## {course}",
    completedOn: "Lõpetamise kuupäev",
    validUntil: "Kehtib kuni",
    result: "Tulemus",
    team: "Meeskond",
    verify: "Sertifikaadi ehtsust saab kontrollida aadressil {url}",
  },
} satisfies Record<TextLocale, object>;

/** The values a certificate is filled with: person, course, organisation, days and verification. */
export interface CertificateValues {
  name: string;
  course: string;
  organisation: string;
  team: string;
  completedAt: Date;
  validUntil: Date | null;
  score: number | null;
  certificateId: string;
  verifyUrl: string | null;
  /**
   * The zone its days are named in (ADR 0535, W7): the learner's when the round was completed, kept with it. External
   * evidence, which carries calendar days, completes at the start of its day there.
   */
  zone: string;
}

const hex = (h: string) =>
  rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);

/** Word wrap within a width; a single word longer than the line is kept whole. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}
/** How a line is set: font, size and colour (dark slate unless given). */
interface TextStyle {
  font: PDFFont;
  size: number;
  color?: ReturnType<typeof rgb>;
}
function centered(page: PDFPage, text: string, y: number, { font, size, color = rgb(0.06, 0.09, 0.16) }: TextStyle) {
  page.drawText(text, { x: (page.getWidth() - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color });
}

/** The certificate as a PDF from its template, in the person's language (ADR 0055). */
export async function renderCertificatePdf(
  template: CertificateTemplateFields,
  v: CertificateValues,
  locale: Locale,
): Promise<Uint8Array> {
  const text = words[textLocale(locale)];
  const day = (d: Date) => d.toLocaleDateString(locale, { dateStyle: "long", timeZone: v.zone });
  const fill = (s: string) =>
    s.replace(
      /\{(\w+)\}/g,
      (_, k: string) =>
        (
          ({
            name: v.name,
            course: v.course,
            organisation: v.organisation,
            team: v.team,
            completedOn: day(v.completedAt),
            validUntil: v.validUntil ? day(v.validUntil) : "",
            score: v.score === null ? "" : `${Math.round(v.score * 100)} %`,
            certificateId: v.certificateId,
          }) as Record<string, string>
        )[k] ?? "",
    );

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const files = fontFiles();
  const regular = await doc.embedFont(files.regular, { subset: true });
  const bold = await doc.embedFont(files.bold, { subset: true });
  doc.setTitle(`${template.title || text.title}: ${v.course}`);
  doc.setAuthor(v.organisation);
  doc.setCreationDate(v.completedAt);
  const [w, h] = template.orientation === "landscape" ? [842, 595] : [595, 842];
  const page = doc.addPage([w, h]);
  const accent = hex(template.accent);
  const muted = rgb(0.39, 0.45, 0.55);
  page.drawRectangle({ x: 24, y: 24, width: w - 48, height: h - 48, borderColor: accent, borderWidth: 3 });
  page.drawRectangle({ x: 32, y: 32, width: w - 64, height: h - 64, borderColor: accent, borderWidth: 0.75 });

  const inner = w - 160;
  let y = h - 110;
  centered(page, (template.title || text.title).toLocaleUpperCase(locale), y, { font: bold, size: 16, color: accent });
  y -= 50;
  for (const raw of (template.body.trim() || text.body).split(/\r?\n/)) {
    const big = raw.startsWith("# "),
      medium = raw.startsWith("## ");
    const [font, size, color] = big
      ? [bold, 28, rgb(0.06, 0.09, 0.16)]
      : medium
        ? [bold, 20, accent]
        : [regular, 12, muted];
    const content = fill(raw.replace(/^#{1,2} /, ""));
    for (const line of wrap(content, font, size, inner)) {
      centered(page, line, y, { font, size, color });
      y -= size * 1.45;
    }
    y -= 6;
  }

  // Facts of the round, two columns, centred as a block.
  const facts: [string, string][] = [[text.completedOn, day(v.completedAt)]];
  if (v.validUntil) facts.push([text.validUntil, day(v.validUntil)]);
  if (v.score !== null) facts.push([text.result, `${Math.round(v.score * 100)} %`]);
  if (v.team) facts.push([text.team, v.team]);
  y -= 14;
  const labelWidth = Math.max(...facts.map(([l]) => regular.widthOfTextAtSize(l, 10)));
  const valueWidth = Math.max(...facts.map(([, value]) => bold.widthOfTextAtSize(value, 10)));
  const left = (w - (labelWidth + 24 + valueWidth)) / 2;
  for (const [label, value] of facts) {
    page.drawText(label, { x: left, y, size: 10, font: regular, color: muted });
    page.drawText(value, { x: left + labelWidth + 24, y, size: 10, font: bold, color: rgb(0.06, 0.09, 0.16) });
    y -= 16;
  }

  // Signature, organisation and how to verify, from the bottom up.
  let bottom = 56;
  if (v.verifyUrl) {
    for (const line of wrap(text.verify.replace("{url}", v.verifyUrl), regular, 7, inner).reverse()) {
      centered(page, line, bottom, { font: regular, size: 7, color: muted });
      bottom += 10;
    }
    bottom += 8;
  }
  centered(page, v.organisation, bottom, { font: bold, size: 13 });
  bottom += 30;
  if (template.signerName || template.signerRole) {
    if (template.signerRole) {
      centered(page, template.signerRole, bottom, { font: regular, size: 9, color: muted });
      bottom += 13;
    }
    if (template.signerName) {
      centered(page, template.signerName, bottom, { font: regular, size: 11 });
      bottom += 15;
    }
    page.drawLine({
      start: { x: w / 2 - 110, y: bottom },
      end: { x: w / 2 + 110, y: bottom },
      thickness: 0.75,
      color: muted,
    });
  }
  return doc.save();
}
