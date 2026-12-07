// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/rating";
import type { Widen } from "../../types";

export default {
  summary: "{average} de 5 estrellas, {count, plural, one {# valoración} other {# valoraciones}}",
  pick: "Su valoración",
  stars: "{count, plural, one {# estrella} other {# estrellas}}",
  title: "¿Qué le ha parecido el curso?",
  hint: "Lo ha terminado: su valoración ayuda a otros a elegir y a sus formadores a mejorar el curso.",
  comment: "Comentario",
  commentPlaceholder: "¿Qué estuvo bien y qué se podría mejorar? (opcional, sus formadores lo ven sin su nombre)",
  save: "Guardar valoración",
  yours: "Su valoración",
  change: "Cambiar",
  rate: "Valora el curso",
  panelTitle: "Valoraciones",
  none: "Todavía no hay valoraciones. Los estudiantes pueden valorar el curso al terminarlo.",
  anonymous: "Los comentarios se muestran sin nombre.",
  who: "Las valoraciones proceden únicamente de participantes que hayan completado todas las lecciones.",
} satisfies Widen<typeof en>;
