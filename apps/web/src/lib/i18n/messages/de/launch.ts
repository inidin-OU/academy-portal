// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/launch";
import type { Widen } from "../../types";

export default {
  openingCourse: "Ihr Kurs wird geöffnet …",
  openingActivity: "Ihre Aktivität wird geöffnet …",
  courseFailed: "Der Kurs konnte nicht geöffnet werden",
  activityFailed: "Die Aktivität konnte nicht geöffnet werden",
  incomplete: "Dieser Link ist unvollständig oder abgelaufen. Öffnen Sie die Aktivität erneut über Ihre Lernplattform.",
  deepLinkTitle: "Kurs zu Ihrer Lernplattform hinzufügen",
  loadingCourses: "Kurse werden geladen …",
  noCourses: "Es gibt noch keine veröffentlichten Kurse.",
  addCourse: "Hinzufügen",
  adding: "Wird hinzugefügt …",
  fromLms: "Sie haben dies über Ihre Lernplattform geöffnet.",
  exit: "Fertig – zurück",
  exiting: "Zurück …",
  lmsNotHere: "Dieser Teil steht nicht zur Verfügung, wenn Sie den Kurs über Ihre Lernplattform öffnen.",
  lmsStartAgain: "Öffnen Sie den Kurs erneut über Ihre Lernplattform.",
  lmsConfirmTitle: "Sind Sie das?",
  lmsConfirmHint:
    "Diese Lernplattform ist mit einem Academy-Konto verknüpft. Wir haben dessen Inhaber gefragt: sobald er in der Academy bestätigt, öffnet sich der Kurs mit dem eigenen Fortschritt. Ohne Antwort öffnet er sich in fünf Minuten als Gast.",
  lmsLinkHint:
    "Sie haben ein Academy-Konto? Verknüpfen Sie diese Lernplattform damit: Code hier holen und in der Academy unter Mein Konto → Sicherheit → Lernplattformen eingeben.",
  lmsLinkButton: "Code zum Verknüpfen holen",
  lmsLinkCode: "Ihr Code (15 Minuten gültig):",
} satisfies Widen<typeof en>;
