// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/catalog";
import type { Widen } from "../../types";

export default {
  signIn: "Accedi",
  myCourses: "Vai ai miei corsi",
  headline: "Impari qualcosa di nuovo con {organisation}",
  intro: "Corsi online da seguire al Suo ritmo. Ne scelga uno e inizi oggi stesso.",
  coursesHeading: "I nostri corsi",
  browse: "Scopri i corsi",
  courseCount: "{count, plural, one {# corso} other {# corsi}}",
  empty: "Non ci sono ancora corsi disponibili. Torni a trovarci presto.",
  loading: "Caricamento…",
  notFound: "Non abbiamo trovato questa pagina. Il link potrebbe non essere più valido.",
  loadFailed: "Non è stato possibile caricare questa pagina.",
  tryAgain: "Riprova",
  backHome: "Vai alla pagina iniziale",
  free: "Gratis",
  lessons: "{count, plural, one {# lezione} other {# lezioni}}",
  minutes: "{count} min",
  hours: "{count, plural, one {# ora} other {# ore}}",
  hoursMinutes: "{hours} h {minutes} min",
  viewCourse: "Vedi il corso",
  pageTitle: "Corsi di {organisation}",
  footer: "Corsi online di {organisation}",
  platform: {
    headline: "Corsi e seminari degli enti di formazione",
    intro:
      "Impari online al Suo ritmo, con organizzazioni che conoscono la loro materia. Trovi un corso o scopra gli enti di formazione.",
    findProvider: "Trova un ente",
    providerCount: "{count, plural, one {# ente} other {# enti}}",
    coursesHeading: "Corsi",
    providersHeading: "Enti di formazione",
    searchCourses: "Cerca corsi",
    searchProviders: "Cerca enti",
    noCourseMatch: "Nessun corso corrisponde alla ricerca.",
    noProviderMatch: "Nessun ente corrisponde alla ricerca.",
    noProviders: "Nessun ente ha ancora pubblicato la propria pagina.",
    shown: "{shown} di {total}",
    more: "Mostra altri",
    visit: "Vai all’ente",
    ranking: "Come vengono ordinati corsi e enti formativi in questa pagina",
    rankingTitle: "Classifica nel catalogo",
  },
  rankingPage: {
    intro: "Questi sono i parametri principali che determinano l’ordine dei corsi e dei fornitori nel catalogo:",
    courses:
      "L’elenco dei corsi mostra quelli pubblicati da tutti i fornitori che corrispondono alle parole di ricerca presenti nel titolo, nella descrizione o nel nome del fornitore. Il corso pubblicato più di recente viene visualizzato per primo.",
    providers:
      "L’elenco dei fornitori mostra quelli pubblicati che corrispondono alle parole di ricerca presenti nel loro nome o nello slogan, in ordine alfabetico.",
    home: "Se la pagina iniziale mostra il catalogo di un singolo fornitore e la piattaforma non ne ha impostato uno, viene visualizzato il fornitore con il maggior numero di corsi pubblici.",
    providerPage:
      "Nella pagina dedicata a un fornitore, i corsi sono elencati in ordine cronologico di pubblicazione, i formatori secondo l’ordine stabilito dal fornitore e le sessioni live pubbliche in base alla data di inizio (per le serie, in base alla data della prossima sessione).",
    ratings: "Le valutazioni vengono mostrate accanto a ogni corso ma non influiscono sull’ordine.",
    paid: "Non è possibile pagare per ottenere una posizione migliore e le offerte della piattaforma non sono mai prioritarie rispetto ai corsi dei fornitori.",
    binding:
      "Il testo di riferimento è l’Allegato F dei Termini per le organizzazioni, in inglese. Le modifiche vengono comunicate ai fornitori con almeno 15 giorni di anticipo.",
    terms: "Consulta i Termini per le organizzazioni",
  },
  about: {
    heading: "Chi è {organisation}",
    contact: "Contatti",
    website: "Sito web",
    email: "Email",
    phone: "Telefono",
  },
  checkout: {
    open: "Prenota",
    title: "La Sua prenotazione",
    summary: "Cosa prenota",
    total: "Prezzo totale: {price}",
    totalWithVoucher: "Prezzo totale con il Suo buono: {price}",
  },
  legal: {
    heading: "Note legali",
    title: "Testi legali di {organisation}",
    intro:
      "Questi testi sono di proprietà di {organisation}. Per l’utilizzo dell’Academy stessa, si applicano le sue condizioni d’uso e la sua informativa sulla privacy.",
    none: "{organisation} non ha ancora pubblicato alcun testo legale in questa sede.",
    opensExternal: "Apri la pagina di {organisation}",
    opensTermly: "Apri il testo di {organisation} su Termly",
    opensOwn: "Apri il testo di {organisation}",
    onWebsite: "{organisation} sul sito web",
    updated: "Ultima modifica {date}",
    open: "Apri {document}",
    back: "Torna a {organisation}",
    seller: "Venditore: {organisation}",
    sellerPlatform: "Venduto da Academy per conto di {organisation}",
    trader:
      "{organisation} vende come impresa: si applicano i Suoi diritti di consumatore, compreso il diritto di recesso quando previsto dalla legge. {organisation} è responsabile del corso e di tali diritti; l'Academy gestisce la piattaforma.",
    traderPlatform:
      "Academy vende come impresa, quindi si applicano i Suoi diritti di consumatore, compreso il diritto di recesso quando previsto dalla legge. Academy ne risponde; {organisation} fornisce il corso.",
    traderSession:
      "{organisation} vende come impresa: si applicano i Suoi diritti di consumatore, compreso il diritto di recesso quando previsto dalla legge. {organisation} è responsabile della sessione e di tali diritti; l'Academy gestisce la piattaforma.",
    traderSessionPlatform:
      "Academy vende come impresa, quindi si applicano i Suoi diritti di consumatore, compreso il diritto di recesso quando previsto dalla legge. Academy ne risponde; {organisation} fornisce la sessione.",
    requirements: "Requisiti: browser aggiornato e connessione a Internet. Il corso è fruibile anche da smartphone.",
    contract:
      "Il Suo contratto relativo a questo corso è stipulato con {organisation}. Si applicano le disposizioni ivi contenute:",
    contractPlatform:
      "Il Suo contratto relativo a questo corso è stipulato con l’Academy; si applicano le sue condizioni di vendita e le informazioni sul recesso. Il corso è fornito da {organisation}.",
    requirementsSession:
      "Requisiti: browser aggiornato e connessione a Internet. La sessione è fruibile anche da smartphone.",
    contractSession:
      "Il Suo contratto relativo a questa sessione è stipulato con {organisation}. Si applicano le disposizioni ivi contenute:",
    contractSessionPlatform:
      "Il Suo contratto relativo a questa sessione è stipulato con l’Academy; si applicano le sue condizioni di vendita e le informazioni sul recesso. La sessione è fornita da {organisation}.",
    joining: "Iscrizione a {organisation}: la sua informativa sulla privacy spiega come vengono trattati i Suoi dati.",
    platformTexts:
      "Per l’uso dell’Academy si applicano le condizioni d’uso e l’informativa sulla privacy dell’Academy.",
  },
  waiver: {
    content:
      "Chiedo che l’accesso abbia inizio immediatamente, prima della scadenza del periodo di recesso di 14 giorni. Prendo atto che perderò il mio diritto di recesso non appena avrà inizio l’accesso.",
    service:
      "Chiedo che il servizio abbia inizio prima della scadenza del periodo di recesso di 14 giorni. In caso di recesso, pagherò per quanto fornito fino a quel momento; una volta che il servizio sarà stato fornito per intero, il mio diritto di recesso cesserà.",
    consent:
      "Acconsento espressamente che {seller} inizi la fornitura dei contenuti digitali del corso acquistati prima della scadenza del periodo di recesso di 14 giorni.",
    acknowledge:
      "Prendo atto che perderò il mio diritto di recesso non appena sarà iniziata la fornitura dei contenuti digitali.",
  },
  trainers: {
    heading: "I nostri formatori",
    at: "Formatore presso {organisation}",
    courses: "Corsi di {name}",
    noCourses: "Ancora nessun corso pubblico.",
  },
  course: {
    back: "Tutti i corsi",
    whatsInside: "Contenuti del corso",
    outlineEmpty: "Le lezioni di questo corso sono in preparazione.",
    price: "Prezzo",
    oneTime: "Pagamento unico",
    freeNote: "Iscrizione gratuita. Le serve solo un account.",
    securePayment: "Il pagamento è gestito in modo sicuro da Stripe.",
  },
  register: {
    subtitle: "Le servirà per accedere e seguire i Suoi progressi.",
    name: "Il Suo nome",
    submitPaid: "Iscriviti e paga {price}",
    haveAccount: "Ha già un account?",
    signIn: "Accedi",
    exists: "Ha già un account con questo indirizzo email. Acceda per continuare.",
  },
  access: {
    joinWithAccount:
      "Ha effettuato l’accesso. Continui come studente presso {organisation} con il Suo account: l’organizzazione vede il Suo nome, la Sua email e i Suoi progressi nei suoi corsi, nient’altro.",
    joinButton: "Continua presso {organisation}",
    youHaveIt: "Ha già questo corso.",
    open: "Apri il corso",
    join: "Partecipa gratis",
    joining: "Iscrizione in corso…",
    buy: "Acquista a {price}",
    vatIncluded: "Prezzo totale IVA inclusa.",
    vatByCountry: "Prezzo totale IVA inclusa. L’aliquota dipende dal Suo Paese.",
    vatNone: "Prezzo totale. Il venditore non applica l’IVA.",
    redirecting: "La stiamo portando alla pagina di pagamento…",
    paymentsUnavailable:
      "Il pagamento online non è ancora disponibile. Contatti {organisation} per ottenere questo corso.",
    welcomeTitle: "Ci siamo!",
    welcomeText: "Il Suo corso è pronto. Buono studio!",
    start: "Inizia il corso",
    confirming: "Stiamo confermando il pagamento…",
    confirmingHint: "Di solito bastano pochi secondi. Tenga aperta questa pagina.",
    processingTitle: "Il Suo pagamento è in elaborazione",
    processingText:
      "Alcuni metodi di pagamento richiedono più tempo, a volte qualche giorno. Avrà accesso automaticamente non appena arriverà il pagamento.",
    goHome: "Vai alla mia pagina iniziale",
    cancelled: "Il pagamento è stato annullato e non Le è stato addebitato nulla. Può riprovare quando vuole.",
    paidSignIn: "Grazie per il pagamento! Acceda per aprire il Suo corso.",
  },
  events: {
    heading: "Prossime sessioni dal vivo",
    meta: "{minutes} min · con {host}",
    seatsLeft: "{count, plural, one {Ancora # posto} other {Ancora # posti}}",
    full: "Al completo",
    notFound: "Questa sessione non esiste (più), oppure il link d’invito non è più valido.",
    kicker: "Sessione dal vivo",
    about: "Di cosa si tratta",
    noDescription: "Ancora nessuna descrizione.",
    when: "Quando",
    duration: "Durata",
    minutes: "{count, plural, one {# minuto} other {# minuti}}",
    host: "Guidata da",
    course: "Corso",
    places: "Posti",
    privacy:
      "Partecipa dal browser, senza installare nulla. Immagine e audio passano dal server multimediale dell’organizzazione; è Lei a decidere se accendere la videocamera.",
    ended: "Questa sessione è terminata.",
    registered: "È iscritto. Le abbiamo inviato via email i dettagli e una voce di calendario.",
    joinNow: "Partecipa ora",
    openRoom: "Apri la sala d’attesa",
    cancel: "Annulla la mia iscrizione",
    register: "Iscriviti",
    registerTitle: "Iscriviti",
    registerSubtitle: "Crei il Suo account: con esso partecipa alla sessione e la ritrova più tardi.",
    book: "Prenota con obbligo di pagamento ({price})",
    registerSubmitPaid: "Crea account e paga {price}",
    paymentsUnavailable:
      "Il pagamento online non è ancora disponibile. Contatti {organisation} per prenotare questa sessione.",
    replay: "Registrazione",
    replaySignIn: "Accedi per guardare la registrazione",
    recorded: "Questa sessione viene registrata.",
    seriesDates: "{count, plural, other {Tutte le # date}}",
    seriesOneRegistration: "Un’iscrizione vale per tutte le date.",
    cancelled: "Questa sessione è stata annullata.",
  },
  consent: {
    notice:
      "Con la prenotazione, {organisation} riceve il Suo nome, la Sua email e i Suoi progressi in ciò che prenota; nulla da altre organizzazioni.",
  },
  shared: {
    title: {
      course: "Cosa riceve {organisation} per questo corso",
      event: "Cosa riceve {organisation} per questa sessione dal vivo",
      class: "Cosa riceve {organisation} per questa classe",
    },
    items: {
      identity: "Nome e indirizzo e-mail, data di iscrizione e data dell’ultimo accesso",
      bookings: "Le tue prenotazioni e i tuoi pagamenti",
      progress: "I tuoi progressi nei corsi",
      quizzes: "Le risposte ai quiz, i relativi risultati e le stime delle competenze derivate",
      submissions: "Compiti consegnati, con voti e feedback",
      labs: "Il tuo codice e le esecuzioni negli esercizi di programmazione",
      modules: "I dati provenienti dai pacchetti del corso e dai contenuti esterni, come punteggi e completamento",
      policies: "La tua conferma di aver preso visione delle politiche del corso",
      live: "La Sua iscrizione e la Sua partecipazione alle sessioni dal vivo, i Suoi messaggi in chat e, se ha attivato i sottotitoli, ciò che dice",
      class: "In classe: formatori e compagni vedono nome e foto; i formatori vedono anche i tuoi invii",
      mentoring:
        "Se hai un mentore: compiti, tappe e titolo dello spazio di mentoring, oltre agli argomenti trattati negli incontri (messaggi, file e note restano privati tra te e il mentore).",
      certificate: "Il Suo certificato al termine del corso",
      rating: "Una valutazione o un commento che ha fornito",
      forwarding: "{organisation} trasmette iscrizioni, completamenti e certificati ai propri sistemi",
    },
    notShared:
      "Non condivisi: le tue conversazioni con l’assistente didattico basato sull’IA, le informazioni che fornisci su di te e la frequenza di utilizzo, i tuoi dati di accesso, le tue note e i tuoi messaggi privati, nonché le tue attività di apprendimento con altre organizzazioni.",
  },
} satisfies Widen<typeof en>;
