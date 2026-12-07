// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/help";
import type { Widen } from "../../types";

export default {
  title: "Hilfe",
  parts: {
    docs: "Dokumentation",
    tickets: "Support-Tickets",
  },
  subtitle:
    "Die Handbücher für Ihre Rollen, Schritt für Schritt mit Abbildungen: Was befindet sich wo und wie füllt man die einzelnen Formulare aus?",
  restartWelcome: "Einführung erneut anzeigen",
  contents: "Inhalt",
  enlarge: "Bild in voller Größe öffnen",
  sections: "{count, plural, one {# Abschnitt} other {# Abschnitte}}",
  openAll: "Alle öffnen",
  closeAll: "Alle schließen",
  aside: {
    tip: "Tipp",
    note: "Hinweis",
    caution: "Achtung",
    danger: "Gefahr",
  },
  search: "In der Hilfe suchen",
  searchedIn: "(durchsucht: {handbooks})",
  results: "{count, plural, =0 {Nichts gefunden} one {# Seite gefunden} other {# Seiten gefunden}}",
  englishOnly: "Die Handbücher gibt es nur auf Englisch.",
  guide: "Schritt-für-Schritt-Anleitung in der Hilfe",
  onThisPage: "Auf dieser Seite",
  previous: "Zurück",
  next: "Weiter",
  handbooks: "Handbücher",
  loadFailed: "Die Hilfe ließ sich nicht laden. Bitte laden Sie die Seite neu.",
  allHandbooks: "Alle Handbücher",
  allHandbooksHint: "Die Doku-Seite mit allen öffentlichen Handbüchern, auch denen anderer Rollen",
  audiences: {
    learners: "Lernende",
    trainers: "Trainer",
    admins: "Administratoren",
  },
} satisfies Widen<typeof en>;
