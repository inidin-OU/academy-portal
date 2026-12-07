// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/mollie";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Mollie",
    about:
      "La piattaforma versa la Sua quota del marketplace sul Suo account Mollie. Lo colleghi una volta: accede a Mollie (o si registra lì) e consente alla piattaforma di instradarvi i pagamenti; Mollie effettua i versamenti sul Suo conto bancario.",
    aboutAgency:
      "La Sua organizzazione vende in proprio: gli acquirenti pagano sul Suo account Mollie e la piattaforma trattiene la sua commissione. Lo colleghi una volta: accede a Mollie (o si registra lì) e consente alla piattaforma di incassare per Suo conto.",
    aboutOwn:
      "Venda con il Suo account Mollie: gli acquirenti pagano su di esso, Mollie versa il denaro sul Suo conto bancario e la piattaforma non applica commissioni. Academy emette le fatture a Suo nome. Lo colleghi una sola volta: acceda a Mollie (o si registri) e autorizzi la piattaforma ad accettare pagamenti per Suo conto.",
    klarna: "Klarna è attivo nel mio account Mollie",
    klarnaHint:
      "Attivi prima Klarna nella Sua dashboard di Mollie. Gli acquirenti indicano poi nome e indirizzo di fatturazione, che Academy trasmette a Mollie senza conservarli.",
    klarnaSaved: "Salvato.",
    subscriptionsHint:
      "Per vendere abbonamenti ai corsi con Mollie, colleghi di nuovo il Suo account: Mollie Le chiederà allora di autorizzare anche clienti, mandati e abbonamenti.",
    platformMissing: "La piattaforma non ha ancora configurato Mollie.",
    connected: "collegato",
    notConnected: "non collegato",
    connect: "Collega con Mollie",
    reconnect: "Ricollega",
    disconnect: "Scollega",
    disconnectConfirm:
      "Scollegare il Suo account Mollie? Le vendite e i pagamenti tramite Mollie si fermano finché non lo ricollega.",
    onboarding: {
      "needs-data": "Mollie ha ancora bisogno di dati da Lei.",
      "in-review": "Mollie sta verificando i Suoi dati.",
      completed: "Mollie ha verificato i Suoi dati.",
    },
    paymentsOn: "Accetta pagamenti: sì",
    paymentsOff: "Accetta pagamenti: non ancora",
    settlementsOn: "Versa sul Suo conto bancario: sì",
    settlementsOff: "Versa sul Suo conto bancario: non ancora",
    checked: "Verificato con Mollie il {date}",
    back: {
      done: "Il Suo account Mollie è collegato.",
      cancelled: "Il collegamento è stato annullato su Mollie.",
      error: "Il collegamento non è riuscito. Riprovi.",
      taken: "Questo account Mollie è già collegato a un’altra organizzazione.",
      inUse:
        "Il Suo account Mollie collegato gestisce ancora gli acquisti dei corsi, pertanto non è ancora possibile sostituirlo con un altro account.",
    },
  },
} satisfies Widen<typeof en>;
