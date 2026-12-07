// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/marketplace-seller";
import type { Widen } from "../../types";

export default {
  title: "Dati del venditore",
  complete: "completi",
  incomplete: "incompleti",
  about:
    "Ciò che la piattaforma richiede alla Sua organizzazione per estratti, pagamenti e la sua relazione annuale sui venditori. Il codice fiscale e l’IBAN sono salvati cifrati e mostrati solo con gli ultimi caratteri.",
  missing: "Per i pagamenti manca ancora: {fields}. I pagamenti attendono finché i dati sono completi.",
  fields: {
    legal_name: "ragione sociale",
    address: "indirizzo",
    country: "paese",
    tax_number: "codice fiscale",
    vat_number: "partita IVA",
    registration_number: "numero di registro",
    iban: "IBAN",
  },
  labels: {
    legalName: "Ragione sociale",
    addressLine1: "Indirizzo",
    addressLine2: "Indirizzo (seconda riga)",
    postalCode: "CAP",
    city: "Città",
    country: "Paese (due lettere, p. es. EE)",
    vatNumber: "Partita IVA",
    registrationNumber: "Numero di registro",
    taxNumber: "Codice fiscale",
    iban: "IBAN",
    vatNote: "La Sua posizione IVA, per gli estratti",
  },
  stored: "Salvato: {hint}. Ne inserisca uno nuovo per sostituirlo.",
  vatNoteHint: "Con parole Sue, ad es. se applica l’IVA e secondo quale regola. Compare sugli estratti.",
  save: "Salva i dati del venditore",
  edit: "Modifica dati del venditore",
  saved: "Dati del venditore salvati.",
  selfBillingTitle: "Autofatturazione",
  selfBillingAbout:
    "La piattaforma fattura essa stessa la parte della Sua organizzazione: riceve un estratto invece di emettere una fattura. Serve il Suo consenso; la forma è stabilita dalla legge che Le si applica.",
  agree: "Accettiamo l’autofatturazione",
  agreed: "Consenso salvato.",
  agreedBy: "Accettato da {name} il {date}",
  withdraw: "Ritira il consenso",
  withdrawn: "Consenso ritirato.",
  chargesVat: "Applichiamo l’IVA alle nostre vendite",
  chargesVatHint:
    "Disattivato: le fatture che Academy emette a Suo nome non riportano IVA; spieghi perché nella Sua posizione IVA qui sotto.",
} satisfies Widen<typeof en>;
