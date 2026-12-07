// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/trash";
import type { Widen } from "../../types";

export default {
  title: "Papierkorb",
  intro:
    "Gelöschte Inhalte bleiben 30 Tage hier. Sie können sie wiederherstellen oder endgültig löschen; nach 30 Tagen werden sie automatisch entfernt.",
  adminIntro:
    "Inhalte der Organisation, die jemand gelöscht hat, verbleiben hier 60 Tage lang. Sie können sie wiederherstellen oder endgültig löschen; nach 60 Tagen werden sie einschließlich ihrer Dateien und Kopien bei den Anbietern dauerhaft gelöscht.",
  personalHint:
    "Ihre eigenen Notizen, Dokumente, Karteikartensätze, Beiträge, Creative Space-Entwürfe, Laborprojekte, Git-Repositorys sowie alles, was Sie in einem Mentoring-Arbeitsbereich gelöscht haben, befinden sich lediglich in Ihrem Papierkorb. Konten landen niemals im Papierkorb: Das Löschen eines Kontos wird sofort wirksam.",
  empty: "Der Papierkorb ist leer.",
  what: "Was",
  deletedBy: "Gelöscht von",
  deletedAt: "Gelöscht",
  left: "Verbleibende Zeit",
  daysLeft: "{count, plural, =0 {Letzter Tag} other {# Tage} one {# Tag}}",
  you: "Sie",
  unknown: "Unbekannt",
  restore: "Wiederherstellen",
  deleteNow: "Jetzt löschen",
  restored: "„{title}“ befindet sich wieder an seinem ursprünglichen Ort.",
  deleted: "„{title}“ wurde endgültig gelöscht.",
  confirmDelete: "„{title}“ jetzt endgültig löschen? Es kann danach nicht wiederhergestellt werden.",
  untitled: "Ohne Titel",
  organisationScope: "Organisation",
  personalScope: "Nur Ihre",
  kinds: {
    presentation: "Präsentation",
    video: "Aufzeichnung",
    whiteboard: "Whiteboard",
    diagram: "Diagramm",
    question_bank: "Fragenkatalog",
    slide_design: "Folienmaster",
    note: "Notiz",
    pro_document: "Dokument",
    pro_deck: "Karteikarten",
    community_post: "Beitrag",
    learning_object: "Lektion",
    course_module: "Kursabschnitt",
    course_file: "Kursunterlage",
    collab_doc: "Geteiltes Dokument",
    mentoring_file: "Mentoring-Datei",
    live_file: "Datei zur Live-Sitzung",
    translation_document: "Übersetztes Dokument",
    lab_project: "Laborprojekt",
    git_repo: "Git-Repository",
    creative_draft: "Creative-Space-Entwurf",
    course: "Kurs",
  },
} satisfies Widen<typeof en>;
