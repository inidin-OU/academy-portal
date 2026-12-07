// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/adyen";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Adyen",
    about:
      "La piattaforma versa la Sua quota del marketplace tramite Adyen sul Suo conto bancario. Apra il Suo account su Adyen una sola volta: Academy avvia la procedura con i Suoi dati di venditore e Lei la completa sulla pagina di onboarding di Adyen, dove Adyen verifica la Sua organizzazione e il relativo conto bancario.",
    aboutAgency:
      "La Sua organizzazione vende in proprio: gli acquirenti pagano tramite Adyen, la Sua quota va direttamente sul Suo conto di saldo presso Adyen e la piattaforma trattiene la sua commissione; i versamenti vanno sul Suo conto bancario. Apra il Suo account su Adyen una sola volta: Academy avvia la procedura con i Suoi dati di venditore e Lei la completa sulla pagina di onboarding di Adyen.",
    platformMissing: "La piattaforma non ha ancora configurato Adyen.",
    connected: "aperto",
    notConnected: "non aperto",
    sellerMissing: "Adyen ha bisogno prima dei Suoi dati di venditore: {fields}. Li inserisca in Dati del venditore.",
    start: "Apri l’account su Adyen",
    continue: "Continua su Adyen",
    paymentsOn: "Accetta pagamenti: sì",
    paymentsOff: "Accetta pagamenti: non ancora",
    payoutsOn: "Versa sul Suo conto bancario: sì",
    payoutsOff: "Versa sul Suo conto bancario: non ancora",
    verification: "verifica: {status}",
    problems: "Adyen richiede ancora: {problems}",
    ready: "Pronto: pagamenti e versamenti passano tramite Adyen.",
    checked: "Verificato con Adyen il {date}",
    back: "Di ritorno da Adyen. Lo stato qui sotto viene riletto da Adyen.",
    disconnect: "Dimentica l’account",
    disconnectConfirm:
      "Dimenticare il Suo account Adyen in Academy? Le vendite e i pagamenti tramite Adyen si fermano finché non viene riaperto. L’account e il suo saldo restano su Adyen.",
  },
  own: {
    title: "Adyen (il Suo account)",
    about:
      "Venda tramite il Suo account commerciante Adyen: gli acquirenti La pagano direttamente sulla pagina di pagamento di Adyen, la piattaforma non applica commissioni e l’Academy emette le fatture a Suo nome. Con Adyen non sono disponibili pacchetti di corsi, abbonamenti e pagamento in fattura.",
    notConnected: "Non connesso",
    notReady: "Non ancora pronto",
    ready: "pronto",
    test: "Test Adyen",
    merchant: "Account commerciante: {name}",
    key: "Chiave API che termina con {hint}",
    checked: "Verificato con Adyen il {date}",
    webhookTitle: "Webhook nella Sua Area Clienti",
    webhookHow:
      "Nella Sua Area Clienti Adyen, alla voce Sviluppatori → Webhook, crei un webhook standard con questo indirizzo e gli eventi {events}. Generi lì la relativa chiave HMAC e la inserisca qui di seguito. Successivamente, invii una notifica di prova dalla pagina del webhook.",
    webhookUrl: "Indirizzo del webhook",
    webhookChecked: "Ultimo webhook firmato ricevuto il {date}.",
    webhookWaiting:
      "Non è ancora pervenuto alcun webhook firmato. Finché non ne riceverà uno, non potrà effettuare vendite con Adyen.",
    webhookRefresh: "Aggiorna",
    klarna: "Klarna è attivo nel mio account Adyen",
    klarnaHint: "Attivi prima Klarna su Adyen. Gli acquirenti lo vedranno poi sulla pagina di pagamento di Adyen.",
    credentialsHint:
      "Può recuperare l’account commerciante e la chiave API (con ruolo Checkout) nella Sua Area Clienti, alla voce Sviluppatori → Credenziali API. I dati vengono memorizzati in forma crittografata e inseriti solo in questa sezione.",
    merchantAccount: "Account commerciante",
    apiKey: "Chiave API",
    hmacKey: "Chiave HMAC del webhook",
    useLive: "È un account di produzione (live)",
    livePrefix: "Prefisso URL di produzione",
    livePrefixHint:
      "Lo trova nella Sua Area Clienti alla voce Sviluppatori → URL API, ad esempio 1797a841fbb37ca7-SuaAzienda.",
    save: "Verifica e salva",
    cancel: "Annulla",
    change: "Modifica credenziali",
    connect: "Inserisci le credenziali",
    disconnect: "Dimentica l’account",
    disconnectConfirm:
      "Rimuovere il Suo account Adyen da Academy? Le credenziali vengono eliminate da Academy e i nuovi acquisti vengono di nuovo pagati tramite Stripe. L’account stesso resta su Adyen. I suoi webhook non vengono più accettati, quindi i rimborsi che effettuerà lì in seguito non arriveranno più ad Academy.",
  },
} satisfies Widen<typeof en>;
