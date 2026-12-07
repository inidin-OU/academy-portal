// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/mangopay";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Mangopay",
    about:
      "La piattaforma versa la Sua quota del marketplace tramite Mangopay sul Suo conto bancario. Apra il Suo account su Mangopay una volta: si autentica lì, Mangopay verifica la Sua organizzazione e Lei conferma il Suo conto bancario.",
    aboutAgency:
      "La Sua organizzazione vende in proprio: gli acquirenti pagano tramite Mangopay, la piattaforma trattiene la sua commissione e la Sua quota va sul Suo conto bancario. Apra il Suo account su Mangopay una volta: si autentica lì, Mangopay verifica la Sua organizzazione e Lei conferma il Suo conto bancario.",
    platformMissing: "La piattaforma non ha ancora configurato Mangopay.",
    connected: "aperto",
    notConnected: "non aperto",
    sellerMissing:
      "Mangopay ha bisogno prima dei Suoi dati di venditore: {fields}. Li inserisca in Dati del venditore.",
    form: {
      title: "Apri l’account su Mangopay",
      intro:
        "Mangopay apre l’account della Sua organizzazione con i Suoi dati di venditore e il rappresentante legale dell’organizzazione. I dati del rappresentante vanno solo a Mangopay; Academy non li conserva. Con l’apertura accetta le condizioni di Mangopay.",
      type: "Tipo di organizzazione",
      types: {
        BUSINESS: "Società",
        ORGANIZATION: "Associazione o fondazione",
        SOLETRADER: "Ditta individuale",
        PARTNERSHIP: "Società di persone",
      },
      firstName: "Nome del rappresentante",
      lastName: "Cognome del rappresentante",
      email: "Email del rappresentante",
      birthday: "Data di nascita",
      nationality: "Cittadinanza (due lettere, ad es. IT)",
      residence: "Paese di residenza (due lettere)",
      submit: "Apri l’account e autenticati",
    },
    steps: {
      authenticate: "Autenticati su Mangopay",
      verify: "Fai verificare l’organizzazione",
      recipient: "Conferma il conto bancario",
    },
    stepsAbout: {
      authenticate: "Il rappresentante conferma la propria identità su Mangopay (il link vale dieci minuti).",
      verify:
        "Mangopay verifica l’organizzazione e i suoi documenti sulle proprie pagine; può richiedere alcuni giorni.",
      recipient:
        "L’IBAN dei Suoi dati di venditore diventa il conto su cui Mangopay effettua i pagamenti; lo conferma su Mangopay.",
    },
    user: {
      ACTIVE: "Autenticato: sì",
      PENDING_USER_ACTION: "Autenticato: non ancora",
    },
    verifiedOn: "Verificato: sì",
    verifiedOff: "Verificato: non ancora",
    verification: "Verifica: {status}",
    recipientOn: "Conto bancario confermato: sì",
    recipientOff: "Conto bancario confermato: non ancora",
    ready: "Pronto: pagamenti e accrediti passano da Mangopay.",
    checked: "Verificato con Mangopay il {date}",
    back: "Di ritorno da Mangopay. Lo stato qui sotto viene riletto da Mangopay.",
    disconnect: "Dimentica l’account",
    disconnectConfirm:
      "Dimenticare il Suo account Mangopay in Academy? Le vendite e i pagamenti tramite Mangopay si fermano finché non viene riaperto. L’account e ciò che c’è nel suo wallet restano su Mangopay.",
  },
} satisfies Widen<typeof en>;
