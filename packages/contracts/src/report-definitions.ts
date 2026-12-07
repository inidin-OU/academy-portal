import { z } from "zod";
import type { TextLocale } from "./languages";

/** Saved reports (ADR 0052): a data source, its columns, filters, grouping, schedule and recipients. */
export const reportSources = ["rounds", "progress", "attendance", "evidence"] as const;
export type ReportSource = (typeof reportSources)[number];

const person = ["name", "email", "department", "location", "manager"] as const;
export const reportColumns = {
  rounds: [...person, "team", "course", "state", "dueAt", "completedAt", "validUntil"],
  progress: [...person, "course", "enrolledAt", "dueAt", "progress", "state", "completedAt"],
  attendance: [...person, "session", "course", "startsAt", "state", "minutes"],
  evidence: [...person, "title", "provider", "completedOn", "validUntil", "passed", "state"],
} as const satisfies Record<ReportSource, readonly string[]>;
export type ReportColumn = (typeof reportColumns)[ReportSource][number];

export const reportGroupings = {
  rounds: ["team", "course", "department", "location", "manager", "state"],
  progress: ["course", "department", "location", "manager", "state"],
  attendance: ["session", "course", "department", "location", "manager", "state"],
  evidence: ["provider", "department", "location", "manager", "state"],
} as const satisfies Record<ReportSource, readonly ReportColumn[]>;

export const reportStates = {
  rounds: ["done", "open", "overdue"],
  progress: ["not_started", "in_progress", "completed", "overdue"],
  attendance: ["present", "absent", "excused"],
  evidence: ["submitted", "approved", "rejected"],
} as const satisfies Record<ReportSource, readonly string[]>;
export type ReportState = (typeof reportStates)[ReportSource][number];
/** The state a group's rate counts: what "done" means for each source. */
export const reportSuccess = {
  rounds: "done",
  progress: "completed",
  attendance: "present",
  evidence: "approved",
} as const satisfies Record<ReportSource, ReportState>;

export const ReportFilters = z
  .object({
    teamId: z.uuid().optional(),
    courseId: z.uuid().optional(),
    department: z.string().trim().min(1).max(200).optional(),
    location: z.string().trim().min(1).max(200).optional(),
    managerId: z.uuid().optional(),
    states: z.array(z.string().min(1).max(40)).max(10).optional(),
    /** On the source's main date: due date of a round, enrolment or first step, the session's start, the evidence's completion. */
    from: z.iso.date().optional(),
    until: z.iso.date().optional(),
    /** Rounds and evidence only: validity ends within this many days from now. */
    expiringWithinDays: z.number().int().min(1).max(365).optional(),
  })
  .strict();
export type ReportFilters = z.infer<typeof ReportFilters>;

export const ReportSpec = z
  .object({
    source: z.enum(reportSources),
    columns: z.array(z.string()).min(1).max(20),
    filters: ReportFilters.default({}),
    groupBy: z.string().nullable().default(null),
  })
  .strict()
  .superRefine((v, ctx) => {
    const columns: readonly string[] = reportColumns[v.source];
    v.columns.forEach((c, i) => {
      if (!columns.includes(c))
        ctx.addIssue({ code: "custom", message: `unknown column for ${v.source}`, path: ["columns", i] });
    });
    if (new Set(v.columns).size !== v.columns.length)
      ctx.addIssue({ code: "custom", message: "columns repeat", path: ["columns"] });
    if (v.groupBy !== null && !(reportGroupings[v.source] as readonly string[]).includes(v.groupBy))
      ctx.addIssue({ code: "custom", message: `cannot group ${v.source} by this`, path: ["groupBy"] });
    const states: readonly string[] = reportStates[v.source];
    v.filters.states?.forEach((s, i) => {
      if (!states.includes(s))
        ctx.addIssue({ code: "custom", message: `unknown state for ${v.source}`, path: ["filters", "states", i] });
    });
    if (v.filters.from && v.filters.until && v.filters.from > v.filters.until)
      ctx.addIssue({ code: "custom", message: "from must not be after until", path: ["filters", "until"] });
    if (v.filters.expiringWithinDays && v.source !== "rounds" && v.source !== "evidence")
      ctx.addIssue({
        code: "custom",
        message: "only rounds and evidence expire",
        path: ["filters", "expiringWithinDays"],
      });
    if (v.filters.teamId && v.source !== "rounds" && v.source !== "progress")
      ctx.addIssue({ code: "custom", message: "teams filter rounds and progress", path: ["filters", "teamId"] });
  });
export type ReportSpecInput = z.input<typeof ReportSpec>;
export type ReportSpec = z.output<typeof ReportSpec>;

export const reportCadences = ["none", "weekly", "monthly"] as const;
export const SaveReportDefinitionRequest = z
  .object({
    name: z.string().trim().min(1).max(120),
    spec: ReportSpec,
    /** Others who report in the organisation may open and run it, each seeing only what they may see. */
    shared: z.boolean().default(false),
    cadence: z.enum(reportCadences).default("none"),
    recipientIds: z.array(z.uuid()).max(20).default([]),
  })
  .strict()
  .refine((v) => v.cadence === "none" || v.recipientIds.length > 0, {
    message: "a schedule needs recipients",
    path: ["recipientIds"],
  });
export type SaveReportDefinitionRequest = z.input<typeof SaveReportDefinitionRequest>;

export interface ReportDefinitionView {
  id: string;
  name: string;
  spec: ReportSpec;
  shared: boolean;
  owner: { id: string; name: string };
  mine: boolean;
  cadence: (typeof reportCadences)[number];
  recipients: { id: string; name: string }[];
  nextRunAt: string | null;
  lastSentAt: string | null;
  lastError: "delivery_failed" | "access_revoked" | "recipient_skipped" | null;
}

export type ReportValue = string | number | boolean | null;
export interface ReportGroup {
  key: string;
  label: string | null;
  total: number;
  counts: Record<string, number>;
  /** 0..1: share in the source's success state (`reportSuccess`). */
  rate: number;
}
export interface ReportResult {
  generatedAt: string;
  spec: ReportSpec;
  rows: Record<string, ReportValue>[];
  groups: ReportGroup[];
  total: number;
  counts: Record<string, number>;
}
export interface ReportOptions {
  teams: { id: string; name: string }[];
  courses: { id: string; name: string }[];
  departments: string[];
  locations: string[];
  managers: { id: string; name: string }[];
  /** People who may receive a scheduled report: those who report in the organisation. */
  recipients: { id: string; name: string }[];
}

/** The fixed reports of ADR 0030 as starting points. */
export const reportTemplates = [
  {
    key: "overdue",
    spec: {
      source: "rounds",
      columns: ["name", "email", "team", "course", "manager", "state", "dueAt"],
      filters: { states: ["overdue"] },
      groupBy: null,
    },
  },
  {
    key: "expiring",
    spec: {
      source: "rounds",
      columns: ["name", "email", "team", "course", "validUntil"],
      filters: { expiringWithinDays: 30 },
      groupBy: null,
    },
  },
  {
    key: "compliance",
    spec: { source: "rounds", columns: ["name", "team", "course", "state"], filters: {}, groupBy: "team" },
  },
] as const satisfies readonly { key: string; spec: ReportSpec }[];

/** Column and state names, shared by the web app and the CSV of scheduled mails. */
export const reportLabels: Record<
  TextLocale,
  {
    columns: Record<ReportColumn, string>;
    states: Record<ReportState, string>;
    sources: Record<ReportSource, string>;
    none: string;
    total: string;
    rate: string;
    yes: string;
    no: string;
  }
> = {
  en: {
    columns: {
      name: "Name",
      email: "Email",
      department: "Department",
      location: "Location",
      manager: "Line manager",
      team: "Team",
      course: "Course",
      state: "Status",
      dueAt: "Due date",
      completedAt: "Completed",
      validUntil: "Valid until",
      enrolledAt: "Enrolled or started",
      progress: "Progress (%)",
      session: "Session",
      startsAt: "Starts",
      minutes: "Minutes",
      title: "Training",
      provider: "Provider",
      completedOn: "Completed on",
      passed: "Passed",
    },
    states: {
      done: "Completed",
      open: "Open",
      overdue: "Overdue",
      not_started: "Not started",
      in_progress: "In progress",
      completed: "Completed",
      present: "Present",
      absent: "Absent",
      excused: "Excused",
      submitted: "Waiting for review",
      approved: "Approved",
      rejected: "Rejected",
    },
    sources: {
      rounds: "Training rounds",
      progress: "Course progress",
      attendance: "Attendance",
      evidence: "External evidence",
    },
    none: "Unassigned",
    total: "Total",
    rate: "Rate (%)",
    yes: "Yes",
    no: "No",
  },
  de: {
    columns: {
      name: "Name",
      email: "E-Mail",
      department: "Abteilung",
      location: "Standort",
      manager: "Linienvorgesetzte",
      team: "Team",
      course: "Kurs",
      state: "Status",
      dueAt: "Fällig am",
      completedAt: "Abgeschlossen",
      validUntil: "Gültig bis",
      enrolledAt: "Eingeschrieben oder begonnen",
      progress: "Fortschritt (%)",
      session: "Termin",
      startsAt: "Beginn",
      minutes: "Minuten",
      title: "Schulung",
      provider: "Anbieter",
      completedOn: "Abgeschlossen am",
      passed: "Bestanden",
    },
    states: {
      done: "Erledigt",
      open: "Offen",
      overdue: "Überfällig",
      not_started: "Nicht begonnen",
      in_progress: "In Bearbeitung",
      completed: "Abgeschlossen",
      present: "Anwesend",
      absent: "Abwesend",
      excused: "Entschuldigt",
      submitted: "Wartet auf Prüfung",
      approved: "Anerkannt",
      rejected: "Abgelehnt",
    },
    sources: {
      rounds: "Schulungsrunden",
      progress: "Kursfortschritt",
      attendance: "Anwesenheit",
      evidence: "Externe Nachweise",
    },
    none: "Nicht zugeordnet",
    total: "Gesamt",
    rate: "Quote (%)",
    yes: "Ja",
    no: "Nein",
  },
  fr: {
    columns: {
      name: "Nom",
      email: "E-mail",
      department: "Service",
      location: "Site",
      manager: "Responsable hiérarchique",
      team: "Équipe",
      course: "Formation",
      state: "Statut",
      dueAt: "Échéance",
      completedAt: "Terminé le",
      validUntil: "Valable jusqu’au",
      enrolledAt: "Inscrit ou commencé le",
      progress: "Progression (%)",
      session: "Session",
      startsAt: "Début",
      minutes: "Minutes",
      title: "Formation",
      provider: "Organisme",
      completedOn: "Réalisée le",
      passed: "Réussi",
    },
    states: {
      done: "Terminé",
      open: "En cours",
      overdue: "En retard",
      not_started: "Pas commencé",
      in_progress: "En cours",
      completed: "Terminé",
      present: "Présent",
      absent: "Absent",
      excused: "Excusé",
      submitted: "En attente de vérification",
      approved: "Reconnu",
      rejected: "Refusé",
    },
    sources: {
      rounds: "Sessions de formation obligatoires",
      progress: "Progression des formations",
      attendance: "Présence",
      evidence: "Attestations externes",
    },
    none: "Non attribué",
    total: "Total",
    rate: "Taux (%)",
    yes: "Oui",
    no: "Non",
  },
  es: {
    columns: {
      name: "Nombre",
      email: "Correo",
      department: "Departamento",
      location: "Sede",
      manager: "Superior jerárquico",
      team: "Equipo",
      course: "Curso",
      state: "Estado",
      dueAt: "Vencimiento",
      completedAt: "Completado",
      validUntil: "Válido hasta",
      enrolledAt: "Inscripción o inicio",
      progress: "Progreso (%)",
      session: "Sesión",
      startsAt: "Inicio",
      minutes: "Minutos",
      title: "Formación",
      provider: "Proveedor",
      completedOn: "Completada el",
      passed: "Superado",
    },
    states: {
      done: "Completado",
      open: "Pendiente",
      overdue: "Vencido",
      not_started: "Sin empezar",
      in_progress: "En curso",
      completed: "Completado",
      present: "Presente",
      absent: "Ausente",
      excused: "Justificado",
      submitted: "Pendiente de revisión",
      approved: "Reconocido",
      rejected: "Rechazado",
    },
    sources: {
      rounds: "Rondas de formación",
      progress: "Progreso de cursos",
      attendance: "Asistencia",
      evidence: "Certificados externos",
    },
    none: "Sin asignar",
    total: "Total",
    rate: "Tasa (%)",
    yes: "Sí",
    no: "No",
  },
  it: {
    columns: {
      name: "Nome",
      email: "Email",
      department: "Reparto",
      location: "Sede",
      manager: "Responsabile gerarchico",
      team: "Team",
      course: "Corso",
      state: "Stato",
      dueAt: "Scadenza",
      completedAt: "Completato",
      validUntil: "Valido fino al",
      enrolledAt: "Iscrizione o inizio",
      progress: "Avanzamento (%)",
      session: "Sessione",
      startsAt: "Inizio",
      minutes: "Minuti",
      title: "Formazione",
      provider: "Ente",
      completedOn: "Completata il",
      passed: "Superato",
    },
    states: {
      done: "Completato",
      open: "Aperto",
      overdue: "Scaduto",
      not_started: "Non iniziato",
      in_progress: "In corso",
      completed: "Completato",
      present: "Presente",
      absent: "Assente",
      excused: "Giustificato",
      submitted: "In attesa di verifica",
      approved: "Riconosciuto",
      rejected: "Respinto",
    },
    sources: {
      rounds: "Cicli di formazione",
      progress: "Avanzamento corsi",
      attendance: "Presenze",
      evidence: "Attestati esterni",
    },
    none: "Non assegnato",
    total: "Totale",
    rate: "Quota (%)",
    yes: "Sì",
    no: "No",
  },
  et: {
    columns: {
      name: "Nimi",
      email: "E-post",
      department: "Osakond",
      location: "Asukoht",
      manager: "Vahetu juht",
      team: "Meeskond",
      course: "Kursus",
      state: "Staatus",
      dueAt: "Tähtaeg",
      completedAt: "Lõpetatud",
      validUntil: "Kehtib kuni",
      enrolledAt: "Registreerumine või alustamine",
      progress: "Edenemine (%)",
      session: "Otsetund",
      startsAt: "Algus",
      minutes: "Minutid",
      title: "Koolitus",
      provider: "Pakkuja",
      completedOn: "Lõpetamise kuupäev",
      passed: "Sooritatud",
    },
    states: {
      done: "Lõpetatud",
      open: "Avatud",
      overdue: "Tähtaeg ületatud",
      not_started: "Alustamata",
      in_progress: "Pooleli",
      completed: "Lõpetatud",
      present: "Kohal",
      absent: "Puudus",
      excused: "Puudus mõjuval põhjusel",
      submitted: "Ootab ülevaatamist",
      approved: "Kinnitatud",
      rejected: "Tagasi lükatud",
    },
    sources: {
      rounds: "Koolitusvoorud",
      progress: "Kursuste edenemine",
      attendance: "Kohalolek",
      evidence: "Välised tõendid",
    },
    none: "Määramata",
    total: "Kokku",
    rate: "Määr (%)",
    yes: "Jah",
    no: "Ei",
  },
};
