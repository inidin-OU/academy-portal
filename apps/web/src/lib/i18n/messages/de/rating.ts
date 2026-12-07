// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/rating";
import type { Widen } from "../../types";

export default {
  summary: "{average} von 5 Sternen, {count, plural, one {# Bewertung} other {# Bewertungen}}",
  pick: "Ihre Bewertung",
  stars: "{count, plural, one {# Stern} other {# Sterne}}",
  title: "Wie hat Ihnen der Kurs gefallen?",
  hint: "Sie haben ihn abgeschlossen – Ihre Bewertung hilft anderen bei der Auswahl und Ihren Trainern, den Kurs zu verbessern.",
  comment: "Kommentar",
  commentPlaceholder: "Was war gut, was ginge besser? (optional, Ihre Trainer sehen ihn ohne Ihren Namen)",
  save: "Bewertung speichern",
  yours: "Ihre Bewertung",
  change: "Ändern",
  rate: "Kurs bewerten",
  panelTitle: "Bewertungen",
  none: "Noch keine Bewertungen. Lernende können den Kurs bewerten, sobald sie ihn abgeschlossen haben.",
  anonymous: "Kommentare werden ohne Namen angezeigt.",
  who: "Bewertungen stammen ausschließlich von Teilnehmenden, die alle Lektionen abgeschlossen haben.",
} satisfies Widen<typeof en>;
