// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/search";
import type { Widen } from "../../types";

export default {
  title: "Buscar",
  subtitle: "Encuentre el momento en que se habla de un tema en cualquier vídeo al que tenga acceso.",
  placeholder: "Buscar en lecciones y vídeos…",
  label: "Buscar en lecciones y vídeos",
  start: "Escriba al menos dos letras para empezar a buscar.",
  noResults: "No hay resultados para «{query}». Pruebe con otra palabra o revise la ortografía.",
  playFrom: "Reproducir desde {time}",
} satisfies Widen<typeof en>;
