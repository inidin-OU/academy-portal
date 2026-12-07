// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/rating";
import type { Widen } from "../../types";

export default {
  summary: "{average} su 5 stelle, {count, plural, one {# valutazione} other {# valutazioni}}",
  pick: "La Sua valutazione",
  stars: "{count, plural, one {# stella} other {# stelle}}",
  title: "Le è piaciuto il corso?",
  hint: "L’ha completato: la Sua valutazione aiuta gli altri a scegliere e i Suoi formatori a migliorare il corso.",
  comment: "Commento",
  commentPlaceholder:
    "Cosa è andato bene, cosa si può migliorare? (facoltativo, i Suoi formatori lo vedono senza il Suo nome)",
  save: "Salva valutazione",
  yours: "La Sua valutazione",
  change: "Modifica",
  rate: "Valuta il corso",
  panelTitle: "Valutazioni",
  none: "Ancora nessuna valutazione. Gli studenti possono valutare il corso dopo averlo completato.",
  anonymous: "I commenti sono mostrati senza nome.",
  who: "Le valutazioni provengono esclusivamente dai partecipanti che hanno completato tutte le lezioni.",
} satisfies Widen<typeof en>;
