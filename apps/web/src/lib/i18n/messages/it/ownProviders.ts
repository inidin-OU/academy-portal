// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/ownProviders";
import type { Widen } from "../../types";

export default {
  title: "Fornitore per il Suo account",
  hint: "I nuovi acquisti vengono pagati tramite questo fornitore. I pacchetti di corsi e gli abbonamenti richiedono Stripe o Mollie, mentre il pagamento tramite fattura richiede Stripe.",
  saved: "Fornitore salvato.",
  choose: "Scelga un fornitore",
  providers: {
    stripe: "Stripe",
    mollie: "Mollie",
    viva: "Viva",
    adyen: "Adyen",
  },
  tax: {
    title: "Aliquote fiscali per le Sue fatture",
    about:
      "Academy emette le fatture relative alle Sue vendite a Suo nome. A tali fatture si applicano le seguenti aliquote, in base al Paese dell’acquirente e al tipo di vendita; * indica qualsiasi altro caso. I prezzi sono al lordo: l’imposta corrisponde alla quota del prezzo rappresentata dall’aliquota. In assenza di aliquote personalizzate, si applicano quelle della piattaforma.",
    none: "Nessuna aliquota propria: si applicano quelle della piattaforma.",
    country: "Paese",
    kind: "Tipo",
    kinds: {
      any: "Tutti",
      course: "Corsi",
      live: "Sessioni dal vivo",
      mentoring: "Mentoring",
    },
    rate: "Aliquota (%)",
    note: "Nota in fattura",
    add: "Aggiungi un'aliquota",
    remove: "Rimuovi",
    save: "Salva aliquote",
    saved: "Aliquote salvate.",
  },
} satisfies Widen<typeof en>;
