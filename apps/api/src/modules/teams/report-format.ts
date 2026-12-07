import { textLocale, type Locale, type TrainingReport, type TextLocale } from "@academy/contracts";
import type { Mail } from "../../mail/mailer.js";
import { localDay } from "../../time/calendar.js";

const messages = {
  en: {
    overdue: "Overdue trainings",
    expiring: "Expiring evidence",
    compliance: "Training completion",
    none: "Unassigned",
    intro: "Your current training report is attached as a CSV file.",
    openReport: "Open reports",
    fields: [
      "Name",
      "Email",
      "Team",
      "Course",
      "Department",
      "Line manager",
      "Status",
      "Due date",
      "Completed",
      "Valid until",
    ],
    groups: ["Group", "Requirements", "Completed", "Open", "Overdue", "Completion (%)"],
    states: { done: "Completed", open: "Open", overdue: "Overdue" },
  },
  de: {
    overdue: "Überfällige Schulungen",
    expiring: "Ablaufende Nachweise",
    compliance: "Erfüllungsquote",
    none: "Nicht zugeordnet",
    intro: "Ihr aktueller Schulungsbericht ist als CSV-Datei angehängt.",
    openReport: "Berichte öffnen",
    fields: [
      "Name",
      "E-Mail",
      "Team",
      "Kurs",
      "Abteilung",
      "Linienvorgesetzte",
      "Status",
      "Fällig am",
      "Abgeschlossen",
      "Gültig bis",
    ],
    groups: ["Gruppe", "Anforderungen", "Erledigt", "Offen", "Überfällig", "Erfüllungsquote (%)"],
    states: { done: "Erledigt", open: "Offen", overdue: "Überfällig" },
  },
  es: {
    overdue: "Formaciones vencidas",
    expiring: "Certificados próximos a vencer",
    compliance: "Tasa de cumplimiento",
    none: "Sin asignar",
    intro: "Su informe de formación actual se adjunta como archivo CSV.",
    openReport: "Abrir informes",
    fields: [
      "Nombre",
      "Correo",
      "Equipo",
      "Curso",
      "Departamento",
      "Superior jerárquico",
      "Estado",
      "Vencimiento",
      "Completado",
      "Válido hasta",
    ],
    groups: ["Grupo", "Requisitos", "Completados", "Pendientes", "Vencidos", "Cumplimiento (%)"],
    states: { done: "Completado", open: "Pendiente", overdue: "Vencido" },
  },
  fr: {
    overdue: "Formations en retard",
    expiring: "Attestations arrivant à expiration",
    compliance: "Taux de réalisation",
    none: "Non attribué",
    intro: "Votre rapport de formation actuel est joint au format CSV.",
    openReport: "Ouvrir les rapports",
    fields: [
      "Nom",
      "E-mail",
      "Équipe",
      "Formation",
      "Service",
      "Responsable hiérarchique",
      "Statut",
      "Échéance",
      "Terminé le",
      "Valable jusqu’au",
    ],
    groups: ["Groupe", "Exigences", "Terminées", "En cours", "En retard", "Réalisation (%)"],
    states: { done: "Terminé", open: "En cours", overdue: "En retard" },
  },
  it: {
    overdue: "Formazioni scadute",
    expiring: "Attestati in scadenza",
    compliance: "Tasso di completamento",
    none: "Non assegnato",
    intro: "Il rapporto aggiornato sulla formazione è allegato in formato CSV.",
    openReport: "Apri i rapporti",
    fields: [
      "Nome",
      "Email",
      "Team",
      "Corso",
      "Reparto",
      "Responsabile gerarchico",
      "Stato",
      "Scadenza",
      "Completato",
      "Valido fino al",
    ],
    groups: ["Gruppo", "Requisiti", "Completati", "Aperti", "Scaduti", "Completamento (%)"],
    states: { done: "Completato", open: "Aperto", overdue: "Scaduto" },
  },
  et: {
    overdue: "Tähtaja ületanud koolitused",
    expiring: "Aeguvad tõendid",
    compliance: "Lõpetamise määr",
    none: "Määramata",
    intro: "Teie praegune koolitusaruanne on lisatud CSV-failina.",
    openReport: "Ava aruanded",
    fields: [
      "Nimi",
      "E-post",
      "Meeskond",
      "Kursus",
      "Osakond",
      "Vahetu juht",
      "Staatus",
      "Tähtaeg",
      "Lõpetatud",
      "Kehtib kuni",
    ],
    groups: ["Rühm", "Nõuded", "Lõpetatud", "Avatud", "Tähtaeg ületatud", "Lõpetamine (%)"],
    states: { done: "Lõpetatud", open: "Avatud", overdue: "Tähtaeg ületatud" },
  },
} satisfies Record<TextLocale, object>;

/** RFC-style quoting plus protection against spreadsheet formulas in person/course/group names. */
export function reportCsv(report: TrainingReport, locale: Locale = "en"): string {
  const text = messages[textLocale(locale)];
  const cell = (value: string | number | null) => {
    let s = value === null ? "" : String(value);
    if (typeof value === "string" && (/^\s*[=+\-@]/u.test(s) || /^[\t\r\n]/u.test(s))) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  // A person's days in their own zone (ADR 0535 W2, W7): a deadline's 24:00 there names its day.
  const day = (value: string | null, zone: string) => (value ? localDay(zone, new Date(value)) : "");
  const rows: (string | number | null)[][] =
    report.settings.kind === "compliance"
      ? [
          text.groups,
          ...report.groups.map((g) => [
            g.label ?? text.none,
            g.total,
            g.done,
            g.open,
            g.overdue,
            Math.round(g.completionRate * 10000) / 100,
          ]),
        ]
      : [
          text.fields,
          ...report.rows.map((r) => [
            r.name,
            r.email,
            r.team,
            r.course,
            r.department,
            r.manager,
            text.states[r.state],
            day(r.dueAt, r.timeZone),
            day(r.completedAt, r.timeZone),
            day(r.validUntil, r.timeZone),
          ]),
        ];
  return "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function reportMail(
  report: TrainingReport,
  to: string,
  locale: Locale | null,
  subscription: string,
  webUrl: string,
): Mail {
  const text = messages[textLocale(locale ?? "en")];
  const link = `${webUrl}/reports`;
  return {
    to,
    subject: `${subscription}: ${text[report.settings.kind]}`,
    text: `${text.intro}\n${report.generatedAt}\n\n${text.openReport}: ${link}`,
    html: `<p>${escape(text.intro)}</p><p>${escape(report.generatedAt)}</p><p><a href="${escape(link)}">${escape(text.openReport)}</a></p>`,
    attachments: [
      {
        filename: `training-${report.settings.kind}.csv`,
        content: reportCsv(report, locale ?? "en"),
        contentType: "text/csv; charset=utf-8",
      },
    ],
  };
}
