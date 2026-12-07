// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/retention";
import type { Widen } from "../../types";

export default {
  title: "Aufbewahrungsfristen",
  intro:
    "Legen Sie die Fristen Ihrer Organisation fest. Automatisch gelöscht wird erst, wenn Sie eine Vorschau bestätigen und die Bereinigung aktivieren.",
  rules: "Aufbewahrungsregeln",
  active: "Automatische Bereinigung aktiv",
  paused: "Automatische Bereinigung pausiert",
  schedule:
    "Täglich nach 03:00 Uhr in der Zeitzone der Plattform. Ein Lauf bearbeitet bis zu 200 Einträge je Datenquelle; weitere folgen in späteren Läufen. Leere Felder bedeuten unbefristete Aufbewahrung.",
  keep: "Keine Frist",
  enable: "Automatische Bereinigung aktivieren",
  preview: "Vorschau",
  pause: "Jetzt pausieren",
  previewExpires: "Vorschau gültig bis {date}.",
  category: "Datenkategorie",
  eligible: "Bereinigbar",
  protected: "Geschützt",
  hold: "Sperre",
  held: "Gesperrt",
  protectionHint:
    "Aktive oder weiterhin benötigte Nachweise, referenzierte Aufzeichnungen und offene Belegprüfungen bleiben geschützt. Die Zahlen sind eine Momentaufnahme; Abhängigkeiten und Sperren werden beim Bereinigen erneut geprüft.",
  confirm: "Ich habe Zahlen und Fristen geprüft und gebe die unwiderrufliche Bereinigung nach diesen Regeln frei.",
  save: "Bestätigen und speichern",
  saved: "Gespeichert.",
  holds: "Aufbewahrungssperren",
  holdHint:
    "Sperren schützen eine ganze Datenkategorie oder alle Kategorien vor automatischer Bereinigung und deren Dateiwarteschlange. Sie ersetzen keine gesonderten Kontrollen für Kontolöschung, Organisationslöschung oder Schlüsselvernichtung.",
  all: "Alle Kategorien",
  reason: "Begründung oder Aktenzeichen",
  addHold: "Sperre anlegen",
  noHolds: "Bislang keine rechtliche Aufbewahrungspflicht.",
  released: "Aufgehoben am {date}",
  releaseWarning: "Nach dem Aufheben können aktive Aufbewahrungsregeln die betroffenen abgelaufenen Daten löschen.",
  confirmRelease: "Sperre aufheben",
  cancel: "Abbrechen",
  release: "Aufheben prüfen",
  runs: "Bereinigungsverlauf",
  pendingFiles: "{count, plural, one {# Dateilöschung steht aus} other {# Dateilöschungen stehen aus}}",
  runConfirm:
    "Jetzt einen Lauf mit den bereits bestätigten Regeln starten. Bereinigbare Daten werden unwiderruflich entfernt.",
  run: "Jetzt bereinigen",
  done: "Bereinigung abgeschlossen.",
  noRuns: "Noch keine Bereinigungsläufe.",
  date: "Datum",
  liveRecordings: "Aufzeichnungen von Live-Sitzungen",
  liveRecordingsHint:
    "Wie lange die Aufzeichnung einer Live-Sitzung nach der Sitzung gespeichert wird. Teilnehmende sehen diese Angabe, bevor sie der Aufzeichnung zustimmen; danach wird die Aufzeichnung täglich nach 03:00 Uhr in der Zeitzone der Plattform gelöscht, auch wenn die oben genannten Regeln deaktiviert sind (eine Sperre bewahrt sie auf). Bereits geplante Sitzungen behalten ihre Aufbewahrungsfrist. Aufzeichnungen, die vor der Einführung von Aufbewahrungsfristen erstellt wurden, haben keine, bis ihr Gastgeber eine festlegt.",
  liveRecordingsDays: "Tage nach der Sitzung",
  liveRecordingsSave: "Frist speichern",
  categories: {
    records: "Geschlossene Schulungsrunden",
    attemptContents: "Antwortinhalte von Quizversuchen",
    recordings: "Unbenutzte Liveaufzeichnungen",
    chat: "Livechats",
    externalEvidence: "Abgelaufene externe Belege",
    usageLogs: "Nutzungs- und Lernprotokolle",
  },
  hints: {
    records:
      "Tage seit Abschluss. Offene Runden, noch gültige befristete Nachweise und der letzte Abschluss einer aktiven Anforderung bleiben erhalten.",
    attemptContents:
      "Tage seit dem Versuch. Antworten und beendete oder abgelaufene Fragenkopien werden entfernt; Ergebnis und Versuchszähler bleiben erhalten.",
    recordings:
      "Tage seit Aufzeichnung und Terminende. Aktuelle Kursverwendung und historische Kursversionen schützen die Aufzeichnung.",
    chat: "Tage nach beendeten Livechats. Gespräche mit dem KI-Lernbegleiter gehören nur der Person und fallen nicht unter diese Regel; Postfachnachrichten auch nicht.",
    externalEvidence:
      "Tage seit Erstellung. Gelöscht werden nur abgelehnte, nicht bestandene oder abgelaufene Belege ohne verknüpfte Schulungsrunde.",
    usageLogs:
      "KI-Nutzung, xAPI-Protokolle und die Detailprotokolle abgeschlossener cmi5-, Tin-Can- und H5P-Registrierungen (ihr Abschluss bleibt; offene bleiben erhalten); mindestens 32 Tage für den laufenden Budgetzeitraum. Das unveränderliche Sicherheits-Audit bleibt erhalten.",
  },
} satisfies Widen<typeof en>;
