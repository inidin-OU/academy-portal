// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/search";
import type { Widen } from "../../types";

export default {
  title: "Suche",
  subtitle: "Finden Sie die Stelle, an der ein Thema in einem Ihrer Videos vorkommt.",
  placeholder: "Lektionen und Videos durchsuchen …",
  label: "Lektionen und Videos durchsuchen",
  start: "Geben Sie mindestens zwei Buchstaben ein, um die Suche zu starten.",
  noResults: "Keine Treffer für „{query}“. Versuchen Sie ein anderes Wort oder prüfen Sie die Schreibweise.",
  playFrom: "Ab {time} abspielen",
} satisfies Widen<typeof en>;
