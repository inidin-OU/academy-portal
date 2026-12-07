// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/evaluations";
import type { Widen } from "../../types";

export default {
  title: "Kursevaluationen",
  answer: "Antwort",
  questionCount: "{count, plural, other {# Fragen} one {# Frage}}",
  noForms: "Noch keine Fragebögen.",
  noRounds: "Es gibt noch keine Runden.",
  noResults:
    "Öffnen Sie die Ergebnisse einer abgeschlossenen Runde unter „Runden“ oder vergleichen Sie oben die Runden eines Fragebogens.",
  closed: "Geschlossen",
  answersCount: "{count, plural, other {# Antworten} one {# Antwort}}",
  intro: "Geben Sie nach dem Lernen Rückmeldung. Trainer verbessern damit Kurse und Termine.",
  mine: "Ihre Einladungen",
  none: "Es warten keine Fragebögen auf Sie.",
  privacy:
    "Ihre Antworten werden ohne Verbindung zu Ihrem Konto gespeichert. Ergebnisse erscheinen erst nach Schließen der Runde und ab {count} Antworten. Abgesendete Antworten können nicht geändert oder zur Löschung zugeordnet werden.",
  textHint: "Freiwillig. Bitte keine Namen oder Angaben, die Sie oder andere Personen erkennbar machen.",
  scaleHint: "1 = niedrigste Bewertung, 5 = höchste Bewertung.",
  choose: "Bitte auswählen …",
  submit: "Anonyme Rückmeldung absenden",
  forms: "Wiederverwendbare Fragebögen",
  versionHint: "Bearbeiten erzeugt eine neue Version. Bestehende Runden behalten ihre ursprünglichen Fragen.",
  version: "Version {version}",
  revise: "Neue Version bearbeiten",
  formTitle: "Titel des Fragebogens",
  question: "Frage {index}",
  kind: "Antworttyp",
  scale: "Skala 1–5",
  text: "Freitext",
  remove: "Entfernen",
  add: "Frage hinzufügen",
  saveVersion: "Neue Version speichern",
  createForm: "Fragebogen erstellen",
  cancel: "Abbrechen",
  saved: "Gespeichert.",
  openRound: "Evaluationsrunde öffnen",
  roundHint:
    "Einladungen erscheinen im Portal nach neuen Kursabschlüssen oder bestätigter Teilnahme. Frühere Abschlüsse werden nicht einbezogen. Jede Person antwortet einmal pro Runde. Die Mindestanzahl lässt sich nicht ändern.",
  target: "Bezug",
  course: "Kurs",
  session: "Termin",
  minimum: "Mindestanzahl Antworten (mindestens 5)",
  rounds: "Evaluationsrunden",
  open: "Offen",
  results: "Ergebnisse",
  closeWarning:
    "Das Schließen ist endgültig. Danach sind keine Antworten mehr möglich. Bei zu wenigen Antworten bleiben Ergebnisse verborgen.",
  confirmClose: "Endgültig schließen",
  close: "Runde schließen",
  compare: "Runden vergleichen",
  compareHint:
    "Vergleichen Sie bis zu 20 zuletzt geschlossene Runden derselben Fragebogenversion. Beginn und Ende legen die Vergleichszeiträume fest.",
  period: "Zeitraum",
  responses: "Antworten",
  insufficient: "Zu wenige Antworten",
  ready: "Verfügbar",
  textHidden: "Zu wenige ausgefüllte Antworten, um diese Freitextfrage anzuzeigen.",
  truncated: "Es werden die ersten 200 Kommentare in alphabetischer Reihenfolge angezeigt.",
  pending:
    "{count, plural, one {# Fragebogen wartet auf Ihre Rückmeldung} other {# Fragebögen warten auf Ihre Rückmeldung}}",
} satisfies Widen<typeof en>;
