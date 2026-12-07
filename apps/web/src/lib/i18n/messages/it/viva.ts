// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/viva";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Viva",
    about:
      "La piattaforma Le versa la Sua quota del marketplace tramite Viva: un ciclo di pagamento la trasferisce sul Suo account presso Viva, che la versa poi sul Suo conto bancario. Apra il Suo account su Viva una sola volta: Academy avvia la procedura con i Suoi dati di venditore e Lei la completa sulla pagina di Viva, dove Viva verifica la Sua organizzazione.",
    aboutAgency:
      "La Sua organizzazione vende in proprio: gli acquirenti La pagano tramite Viva, e Viva trattiene da ogni pagamento la commissione della piattaforma e la versa alla piattaforma. Apra il Suo account esercente su Viva una sola volta, tramite l’invito della piattaforma; Viva verifica lì la Sua organizzazione.",
    platformMissing: "La piattaforma non ha ancora configurato Viva per questo.",
    connected: "aperto",
    notConnected: "non aperto",
    kindMismatch:
      "Questo account Viva è stato aperto per l’altro modello di vendita. Lo rimuova da Academy con “Dimentica l’account”, poi apra di nuovo l’account.",
    sellerMissing: "Viva ha bisogno prima dei Suoi dati di venditore: {fields}. Li inserisca in Dati del venditore.",
    start: "Apri l’account su Viva",
    continue: "Continua su Viva",
    verifiedOn: "Verificato da Viva: sì",
    verifiedOff: "Verificato da Viva: non ancora",
    paymentsOn: "Accetta pagamenti: sì",
    paymentsOff: "Accetta pagamenti: non ancora",
    demo: "Demo di Viva: la pagina di invito lì non funziona. Si registri nella demo e inserisca l’ID dell’account collegato {id}.",
    checked: "Verificato con Viva il {date}",
    ready: "Pronto: la Sua quota viene versata tramite Viva.",
    readyAgency: "Pronto: gli acquirenti La pagano tramite Viva.",
    back: "Di ritorno da Viva. Lo stato qui sotto viene riletto da Viva.",
    disconnect: "Dimentica l’account",
    disconnectConfirm:
      "Dimenticare il Suo account Viva in Academy? Le vendite e i pagamenti tramite Viva si fermano finché non viene riaperto. L’account e il suo saldo restano su Viva.",
  },
  own: {
    title: "Viva (il Suo account)",
    about:
      "Venda con il Suo account commerciante Viva: gli acquirenti La pagano direttamente, la piattaforma non applica commissioni e Academy emette le fatture a Suo nome. Inserisca le credenziali del Suo account una sola volta; Academy le verifica con Viva e configura la propria fonte di pagamento nel Suo account. Con Viva non sono disponibili pacchetti di corsi, abbonamenti e pagamento su fattura.",
    notConnected: "Non connesso",
    notReady: "non ancora disponibile",
    ready: "pronto",
    demo: "Demo di Viva",
    merchant: "ID commerciante: {id}",
    client: "Cliente Smart Checkout: {id} (segreto {hint})",
    sourceOn: "Fonte di pagamento nel Suo account Viva: configurata",
    sourceOff: "Fonte di pagamento nel Suo account Viva: non ancora configurata",
    checked: "Verificato con Viva il {date}",
    webhookTitle: "Webhook nella Sua dashboard Viva",
    webhookHow:
      "Nel Suo pannello di controllo di Viva, alla voce Impostazioni → Accesso API → Webhook, crei un webhook con questo indirizzo per ciascuno di questi eventi: {events}. Viva verifica l’indirizzo al momento del salvataggio.",
    webhookUrl: "Indirizzo del webhook",
    webhookChecked: "Viva ha verificato l’indirizzo il {date}.",
    webhookWaiting:
      "Viva non ha ancora verificato l’indirizzo. Finché ciò non avverrà, non potrà effettuare vendite tramite Viva.",
    webhookRefresh: "Aggiorna",
    klarna: "Klarna è attivo nel mio account Viva",
    klarnaHint: "Attivi prima Klarna su Viva. Gli acquirenti lo vedranno poi sulla pagina di pagamento di Viva.",
    credentialsHint:
      "Trova questi dati nella Sua dashboard Viva alla voce Impostazioni → Accesso API. Sono memorizzati in forma crittografata e si inseriscono solo qui.",
    merchantId: "ID commerciante",
    apiKey: "Chiave API",
    clientId: "ID cliente Smart Checkout",
    clientSecret: "Segreto del cliente Smart Checkout",
    useDemo: "Si tratta di un account nella versione demo di Viva (per prove)",
    save: "Verifica e salva",
    cancel: "Annulla",
    change: "Modifica delle credenziali",
    connect: "Inserisci le credenziali",
    disconnect: "Dimentica l’account",
    disconnectConfirm:
      "Rimuovere il Suo account Viva da Academy? Le credenziali vengono eliminate da Academy e i nuovi acquisti vengono di nuovo pagati tramite Stripe. L’account stesso resta su Viva. I rimborsi che effettuerà lì in seguito non arriveranno più ad Academy.",
  },
} satisfies Widen<typeof en>;
