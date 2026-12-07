// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/help";
import type { Widen } from "../../types";

export default {
  title: "Aiuto",
  parts: {
    docs: "Documentazione",
    tickets: "Ticket di supporto",
  },
  subtitle:
    "Le guide per il tuo ruolo, passo dopo passo con immagini: dove trovare ogni elemento e come compilare ciascun modulo.",
  restartWelcome: "Rivedi l’introduzione",
  contents: "Indice",
  enlarge: "Apri l’immagine a grandezza intera",
  sections: "{count, plural, one {# sezione} other {# sezioni}}",
  openAll: "Apri tutto",
  closeAll: "Chiudi tutto",
  aside: {
    tip: "Suggerimento",
    note: "Nota",
    caution: "Attenzione",
    danger: "Pericolo",
  },
  search: "Cerca nella guida",
  searchedIn: "(cercato in: {handbooks})",
  results: "{count, plural, =0 {Nessun risultato} other {# pagine trovate} one {# pagina trovata}}",
  englishOnly: "I manuali sono in inglese.",
  guide: "Guida passo passo nell'aiuto",
  onThisPage: "In questa pagina",
  previous: "Precedente",
  next: "Successivo",
  handbooks: "Manuali",
  loadFailed: "Non è stato possibile caricare la guida. Si prega di ricaricare la pagina.",
  allHandbooks: "Tutti i manuali",
  allHandbooksHint:
    "Il sito della documentazione con tutti i manuali pubblici, compresi quelli relativi ad altri ruoli",
  audiences: {
    learners: "Studenti",
    trainers: "Formatori",
    admins: "Amministratori",
  },
} satisfies Widen<typeof en>;
