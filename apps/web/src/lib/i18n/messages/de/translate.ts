// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/translate";
import type { Widen } from "../../types";

export default {
  pageSubtitle: "Texte und Dokumente mit DeepL in andere Sprachen übersetzen.",
  title: "Mit DeepL übersetzen",
  tabs: {
    text: "Text",
    documents: "Dokumente",
  },
  intro:
    "Text einfügen oder eintippen und in einer anderen Sprache erhalten. Dafür werden DeepL-Zeichen Ihrer Organisation verbraucht.",
  usage: "{used} von {limit} Zeichen in diesem Zeitraum verbraucht",
  source: "Von",
  detect: "Sprache erkennen",
  target: "Nach",
  formality: "Anrede",
  text: "Text",
  result: "Übersetzung",
  resultDetected: "Übersetzung (aus {language})",
  go: "Übersetzen",
  busy: "Wird übersetzt …",
  markdown: "Markdown erhalten (Code, Links)",
  count: "{count, plural, one {# Zeichen} other {# Zeichen}}",
  notConnectedTitle: "DeepL ist noch nicht verbunden",
  notConnected: "Ihre Organisation hat DeepL noch nicht verbunden.",
  connect: "DeepL verbinden",
  askAdmin:
    "Bitten Sie einen Administrator, die DeepL-Anbindung unter „Verwalten“ → „Integrationen“ → „KI“ einzurichten.",
  formalities: {
    default: "Standard",
    more: "Förmlich (Sie)",
    less: "Informell (du)",
  },
  lesson: {
    open: "Übersetzen …",
    title: "Diese Lektion mit DeepL übersetzen",
    mode: "Ergebnis",
    copy: "Als neue Lektion am Ende des Moduls",
    replace: "Text dieser Lektion ersetzen",
    hint: "Übersetzt werden Texte, Fragen, Antworten und Erklärungen. Code, Tests und richtige Antworten bleiben unverändert.",
    replaceConfirm:
      "Den Text dieser Lektion durch die Übersetzung ersetzen? Nicht gespeicherte Änderungen in diesem Formular gehen verloren.",
  },
  captions: {
    title: "Untertitel in anderen Sprachen (DeepL)",
    noTranscript:
      "Diese Aufnahme hat noch kein Transkript. Fügen Sie Untertitel hinzu oder warten Sie, bis sie verarbeitet ist.",
    remove: "Untertitel auf {language} entfernen",
    hint: "Das Transkript wird Zeile für Zeile übersetzt und behält seine Zeiten. Lernende wählen die Sprache im Player; wer die Academy in dieser Sprache nutzt, bekommt sie vorausgewählt.",
    go: "Untertitel übersetzen",
    again: "Erneut übersetzen",
    close: "Schließen",
  },
  course: {
    title: "Kurs übersetzen",
    intro:
      "Legt eine Kopie dieses Kurses in einer anderen Sprache als neuen Entwurf an: Titel, Beschreibung, Module, Lektionstexte, Quizfragen und Erklärungen. Videos werden mit Untertiteln in der neuen Sprache kopiert, Präsentationen unverändert übernommen. Die Kopie prüfen und veröffentlichen Sie selbst.",
    go: "Kopie auf {language} anlegen",
    confirm:
      "Den ganzen Kurs mit DeepL in diese Sprache kopieren? Dafür werden DeepL-Zeichen Ihrer Organisation verbraucht.",
    open: "Kopie öffnen",
    statuses: {
      queued: "Wartet",
      running: "Wird übersetzt",
      done: "Fertig",
      failed: "Fehlgeschlagen",
    },
  },
  documents: {
    title: "Dokumente übersetzen",
    intro:
      "PDF-, Word-, PowerPoint-, Excel-, Text- und HTML-Dateien bis 30 MB übersetzt DeepL mit ihrem Layout. Übersetzte PDFs lassen sich als Präsentation speichern.",
    choose: "Datei auswählen …",
    unsupported: "DeepL übersetzt PDF-, Word- (.docx), PowerPoint- (.pptx), Excel- (.xlsx), Text- und HTML-Dateien.",
    tooLarge: "Dokumente dürfen höchstens 30 MB groß sein.",
    remaining: "Noch etwa {seconds} s",
    billed: "{count} Zeichen",
    download: "Herunterladen",
    asPresentation: "Als Präsentation speichern",
    presentationSaved: "Als Präsentation „{title}“ gespeichert.",
    delete: "Löschen",
    deleteConfirm:
      "„{name}“ löschen? Sie können das Dokument 30 Tage lang aus dem Papierkorb wiederherstellen, Administratoren 60 Tage lang.",
    statuses: {
      translating: "Wird übersetzt",
      done: "Fertig",
      failed: "Fehlgeschlagen",
    },
  },
} satisfies Widen<typeof en>;
