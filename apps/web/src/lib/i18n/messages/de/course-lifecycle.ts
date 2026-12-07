// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/course-lifecycle";
import type { Widen } from "../../types";

export default {
  part: "Status",
  notYours:
    "Nur wer den Kurs erstellt hat oder die Organisation verwaltet, darf ihn deaktivieren, archivieren oder löschen.",
  admin: {
    intro:
      "Alle Kurse der Organisation: deaktivieren (pausieren), archivieren oder löschen. Trainer tun das für ihre eigenen Kurse im Kursstudio.",
    empty: "Noch keine Kurse.",
  },
  meta: {
    published: "Aktiv",
    draft: "Entwurf",
    deactivated: "Deaktiviert",
    archived: "Archiviert",
  },
  state: {
    active: "Der Kurs ist aktiv: im Katalog, wie du es eingestellt hast, und offen für neue Lernende.",
    draft: "Der Kurs ist ein Entwurf: Nur Trainer sehen ihn.",
    deactivated:
      "Deaktiviert seit {date}: nicht im Katalog und in Angeboten, niemand Neues kann zugewiesen werden oder sich einschreiben. Wer schon dabei ist, lernt weiter.",
    archived: "Archiviert: Lernende können ihn nicht mehr öffnen. Zertifikate, Nachweise und Notizen bleiben.",
    moderation: "Durch eine Moderationsentscheidung archiviert: Er kann nicht wiederhergestellt werden.",
  },
  deactivate: {
    title: "Deaktivieren (pausieren)",
    text: "Der Kurs verschwindet aus Katalog und Angeboten; niemand Neues kann zugewiesen werden, sich einschreiben oder ihn kaufen. Wer schon dabei ist, lernt weiter. Mit einem Klick reaktivierst du ihn.",
    button: "Deaktivieren",
    confirm:
      "„{title}“ deaktivieren? Wer schon dabei ist, lernt weiter; niemand Neues kommt hinzu, bis du ihn reaktivierst.",
    onlyPublished: "Nur ein veröffentlichter Kurs kann deaktiviert werden.",
  },
  reactivate: {
    title: "Reaktivieren",
    text: "Der Kurs ist pausiert. Reaktiviert ist er wieder offen für neue Lernende und wieder im Katalog, falls er dort gelistet ist.",
    button: "Reaktivieren",
  },
  archive: {
    title: "Archivieren",
    text: "Verschiebt den Kurs aus der Hauptliste in den Reiter „Archiv“. Lernende können ihn nicht mehr öffnen; Zertifikate, Nachweise und Notizen bleiben. Dort kannst du ihn wiederherstellen.",
    button: "Archivieren",
    confirmTitle: "„{title}“ archivieren?",
    confirmIntro: "Der Kurs kommt ins Archiv. Von dort kannst du ihn jederzeit wiederherstellen.",
    learners:
      "{count, plural, =0 {Niemand lernt darin.} one {# Person hat darin gelernt: Sie kann ihn nicht mehr öffnen.} other {# Personen haben darin gelernt: Sie können ihn nicht mehr öffnen.}}",
  },
  unarchive: {
    title: "Aus dem Archiv wiederherstellen",
    text: "Holt den Kurs so zurück, wie er war: veröffentlicht oder Entwurf, und weiter deaktiviert, falls er es war.",
    button: "Wiederherstellen",
  },
  delete: {
    title: "Löschen",
    text: "Verschiebt den Kurs in den Papierkorb: Er verschwindet sofort für alle. Aus dem Papierkorb kannst du ihn 30 Tage lang wiederherstellen (Administratoren 60); danach wird er mit allem, was er enthält, endgültig gelöscht.",
    button: "Kurs löschen",
    confirmTitle: "„{title}“ löschen?",
    confirmIntro:
      "Der Kurs kommt jetzt in den Papierkorb. Wird er endgültig gelöscht, verschwindet, was links steht; was rechts steht, bleibt.",
  },
  blocked: "Das geht noch nicht. Beende zuerst:",
  blockers: {
    training: "Eine Pflichtschulung verlangt ihn (Teams)",
    program: "Ein Programm enthält ihn",
    linked: "Andere Kurse zeigen ihn als Vertiefung oder Wahl",
    offer: "Ein Marktplatz-Angebot verkauft ihn",
    live: "Live-Termine gehören zu ihm",
    pending_order: "Ein Kauf ist noch nicht bezahlt",
  },
  goes: {
    title: "Was verschwindet",
    lessons: "{count, plural, one {# Lektion} other {# Lektionen}} mit Abschnitten, Vertiefungen und Versionen",
    files: "{count, plural, one {# Datei oder Bild} other {# Dateien und Bilder}}, die Hörfassung",
    learners: "Fortschritt, Antworten und Notizen von {count, plural, one {# Person} other {# Personen}}",
    classes: "Zuweisungen an {count, plural, one {# Klasse} other {# Klassen}}, alle Einschreibungen",
    versions: "{count, plural, one {# veröffentlichte Version} other {# veröffentlichte Versionen}}",
  },
  stays: {
    title: "Was bleibt",
    trainingRecords:
      "{count, plural, one {# Runde} other {# Runden}} der Pflichtschulung mit ihren Zertifikaten (mit dem Kurstitel)",
    badges: "{count, plural, one {# Badge} other {# Badges}}, die Lernende erworben haben",
    orders: "{count, plural, one {# Kauf} other {# Käufe}} mit Rechnungen (für die Buchhaltung)",
  },
  archiveTab: {
    label: "Archiv",
    intro: "Archivierte Kurse: Lernende können sie nicht öffnen. Stelle einen wieder her oder lösche ihn.",
    empty: "Keine archivierten Kurse.",
    wasPublished: "Veröffentlicht am {date}",
    wasDraft: "Entwurf",
    moderation: "Durch eine Moderationsentscheidung entfernt",
  },
} satisfies Widen<typeof en>;
