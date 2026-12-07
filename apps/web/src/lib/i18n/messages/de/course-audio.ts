// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/course-audio";
import type { Widen } from "../../types";

export default {
  title: "Hören",
  meta: "{count} Folgen, auch ohne Bildschirm",
  aiVoices: "KI-Stimmen",
  style: "Fassung",
  styles: {
    narrated: "Hörfassung",
    dialog: "Gespräch zwischen zwei Stimmen",
    read: "Vorlesen",
  },
  readInstead:
    "Diese Lektion wird so vorgelesen, wie sie dasteht: Ihr Hörskript hat die Prüfung nicht bestanden, dass es nur sagt, was in der Lektion steht.",
  questions: "Wiederholung: Ja oder Nein?",
  yes: "Ja",
  no: "Nein",
  right: "Richtig.",
  notQuite: "Nicht ganz: Hören Sie noch einmal zu.",
  transcript: "Transkript",
  heard: "gehört",
  hint: "Die Wiedergabe läuft auch bei gesperrtem Bildschirm weiter; über Kopfhörer sowie über den Sperrbildschirm können Sie die Wiedergabe starten, pausieren und überspringen. In der Lern-App wird die Wiedergabe auch offline abgespielt. Ist eine Lektion bis zum Ende angehört worden, gilt sie als abgeschlossen.",
  download: "Alle Folgen herunterladen (ZIP)",
  switchTitle: "Hörfassung für Lernende",
  switchHint: "Mit der KI Ihrer Organisation erstellt, für alle im Kurs",
  make: "Erstellen",
  status: {
    ordered: "wird erstellt",
    ready: "fertig",
    failed: "fehlgeschlagen",
  },
} satisfies Widen<typeof en>;
