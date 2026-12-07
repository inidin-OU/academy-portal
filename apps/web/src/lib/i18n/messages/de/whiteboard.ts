// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/whiteboard";
import type { Widen } from "../../types";

export default {
  title: "Whiteboard",
  subtitle:
    "Skizzieren Sie Ideen, Diagramme und Erklärungen von Hand – zur Vorbereitung oder live im Unterricht. Alle Trainer Ihrer Organisation sehen die Whiteboards; binden Sie eines in einen Kurs ein, sehen es dort auch die Lernenden, ohne es ändern zu können.",
  onlyTeachers: "Whiteboards können nur Trainer nutzen.",
  create: {
    title: "Neues Whiteboard",
    name: "Name",
    placeholder: "z. B. Netzwerktopologie",
    submit: "Anlegen und zeichnen",
    creating: "Wird angelegt …",
  },
  empty: "Noch keine Whiteboards. Geben Sie dem ersten einen Namen und legen Sie los.",
  elements: "{count, plural, =0 {Leer} one {# Element} other {# Elemente}}",
  updated: "geändert {date}",
  by: "von {name}",
  rename: "Umbenennen",
  renameLabel: "Name des Whiteboards",
  delete: "Löschen",
  deleteConfirm: "„{title}“ löschen? Sie können es 30 Tage lang aus dem Papierkorb wiederherstellen.",
  usedIn:
    "{count, plural, =0 {Noch in keinem Kurs} one {In # Kursinhalt verwendet} other {In # Kursinhalten verwendet}}",
  inUse: "Entfernen Sie es zuerst aus dem Kurs, bevor Sie es löschen.",
  fullscreen: {
    page: "Fenster füllen",
    pageExit: "Zurück zur Seite",
    enter: "Vollbild (ganzer Bildschirm)",
    exit: "Vollbild beenden",
  },
  picker: {
    label: "Whiteboard",
    choose: "Whiteboard auswählen",
    none: "Noch keine Whiteboards. Legen Sie zuerst eines unter Unterricht → Whiteboard an.",
    open: "Whiteboards öffnen",
    edit: "Whiteboard bearbeiten",
  },
  editor: {
    back: "← Alle Whiteboards",
    loading: "Whiteboard wird geladen …",
    saving: "Wird gespeichert …",
    saved: "Gespeichert",
    unsaved: "Änderungen noch nicht gespeichert",
    failed: "Speichern fehlgeschlagen. Bei Ihrer nächsten Änderung wird es erneut versucht.",
    welcome: "Zeichnen, schreiben, skizzieren – alles wird laufend gespeichert.",
  },
} satisfies Widen<typeof en>;
