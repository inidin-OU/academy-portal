// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/consents";
import type { Widen } from "../../types";

export default {
  texts: {
    keep_recordings:
      "Conservare le mie registrazioni delle attività orali nei corsi di lingua per 30 giorni, così posso riascoltarle. Sono crittografate con la mia chiave personale: solo io posso riprodurle, i miei insegnanti e la mia organizzazione non le ascoltano mai. Posso revocare questa autorizzazione in qualsiasi momento; le registrazioni conservate verranno quindi cancellate.",
    photo_public:
      "Mostrare la mia foto del profilo sulle pagine pubbliche di {organisation}, come il mio profilo di formatore e la pagina del corso, dove può essere vista anche da chi non ha effettuato l’accesso. Posso revocare questa autorizzazione in qualsiasi momento; la foto verrà quindi spostata in un nuovo indirizzo privato e le pagine pubbliche smetteranno di mostrarla.",
    trainer_listing:
      "{organisation} potrebbe mostrarmi sulla sua pagina pubblica del corso, con una mia pagina profilo pubblica: il mio nome, titolo, biografia e corsi pubblici, nonché la mia foto se l’ho resa pubblica. Chiunque su Internet può vederla. Posso revocare questo consenso in qualsiasi momento; la voce e la pagina verranno quindi rimosse.",
    organisation_offers:
      "{organisation} può inviarmi via e-mail le proprie offerte, come buoni sconto e nuovi corsi. Le e-mail relative alle mie prenotazioni, ai pagamenti e alle sessioni vengono inviate comunque. Posso revocare questo consenso in qualsiasi momento alla voce Il mio account → I miei dati, oppure tramite il link di annullamento dell’iscrizione presente in ogni e-mail, senza effettuare l’accesso.",
    course_recommendations:
      "Inviatemi un’e-mail quando il mio assistente di apprendimento ha novità per me: nuovi corsi in linea con ciò che desidero imparare, compresi corsi di altre organizzazioni presenti nel catalogo pubblico, e promemoria relativi al mio percorso di apprendimento. Al massimo un’e-mail al giorno; l’e-mail indica solo che ci sono novità, senza specificarne il contenuto. Posso revocare questa autorizzazione in qualsiasi momento alla voce Il mio account → I miei dati, oppure tramite il link di annullamento dell’iscrizione presente in ogni e-mail, senza effettuare l’accesso.",
  },
  kinds: {
    keep_recordings: "Conservazione delle mie registrazioni vocali",
    photo_public: "La mia foto sulle pagine pubbliche",
    trainer_listing: "La mia presenza sulla pagina pubblica del corso",
    organisation_offers: "Offerte via e-mail",
    course_recommendations: "Notizie dal mio compagno di studio via e-mail",
  },
  title: "I tuoi consensi",
  hint: "Puoi revocare ogni consenso in qualsiasi momento, con la stessa facilità con cui lo hai concesso.",
  given: "Concesso il {date}",
  notGiven: "Non concesso",
  give: "Acconsento",
  withdraw: "Revoca",
  withdrawConfirm: "Desidera revocare questo consenso? L'autorizzazione cesserà immediatamente.",
  suspended:
    "Disattivato su {date}: ha effettuato questa scelta prima che i consensi venissero registrati con il relativo testo, e le parole su cui ha acconsentito non risultano registrate. Se lo desidera, acconsenta al testo sopra riportato.",
  confirmCurrent: "Conferma con questo testo",
  newVersion:
    "Il testo è cambiato da quando ha prestato il consenso. Lo legga e presti nuovamente il consenso, oppure lo revochi.",
  none: "Non hai ancora nulla da accettare qui.",
  foldMeta: "{given} concesso · {open} non concesso",
  history: "Cronologia dei tuoi consensi",
  historyLine: "{kind}, {organisation}: concesso il {given} ({via}), versione testuale {version}",
  historyWithdrawn: "revocato il {date}",
  historyUnproven: "Disattivato su {date}, poiché il testo non era stato registrato",
  historyUnsubscribed: "disiscrizione tramite il link contenuto in un’e-mail in data {date}",
  via: {
    account: "Nel Suo account",
    booking: "al momento della prenotazione",
    learning: "nella sezione «Il mio percorso di apprendimento»",
    migration: "trasferiti",
  },
  restriction: {
    title: "Limitare il trattamento dei Suoi dati",
    hint: "Ai sensi dell’art. 18 del GDPR, puoi chiedere la limitazione del trattamento dei tuoi dati, ad esempio mentre ne verifichiamo l’esattezza. Scegli l’ambito di applicazione. Per tali fini i tuoi dati vengono conservati ma non utilizzati oltre, senza eccezioni a meno che la tua organizzazione (o, per un account sulla piattaforma, noi) non ne registri una per un motivo consentito dalla legge.",
    change: "Modifica l’ambito",
    notCovered:
      "Accesso all'account, download dei dati, cancellazione dell'account, contratti, pagamenti e fatture non sono inclusi. Per limitare questi aspetti, invia una richiesta dati tramite il modulo qui sotto.",
    purposesLabel: "Cosa copre la limitazione",
    purposes: {
      ai: {
        title: "Trattamento tramite IA",
        hint: "Nessun sistema di intelligenza artificiale elabora ciò che scrivi, dici o consegni, né le informazioni che ti riguardano: il compagno di apprendimento, gli esercizi, i test di valutazione iniziale, i feedback sulla tua lingua, i dettati e la lettura ad alta voce.",
      },
      evaluation: {
        title: "Valutazione e profilazione del Suo percorso di apprendimento",
        hint: "Nessuna valutazione del livello di padronanza delle competenze, nessun percorso adattivo, nessuna analisi del corso, nessuna stima o previsione su di Lei destinata agli insegnanti, nessun consiglio, nessuna registrazione dei video che guarda, nessun rapporto Pro.",
      },
      reminders: {
        title: "Promemoria e notifiche relativi ai Suoi dati di formazione",
        hint: "Nessun promemoria sui corsi obbligatori (né ai suoi responsabili), nessun avviso dal compagno di apprendimento e nessuna email automatica su di Lei.",
      },
      coursework: {
        title: "I tuoi compiti del corso",
        hint: "I tuoi progressi, le risposte ai quiz, i compiti consegnati e le relative valutazioni, così come i lavori per i laboratori e per il Creative Space, non vengono elaborati e non vengono conservate registrazioni vocali. Non puoi consegnare lavori finché questa restrizione è attiva.",
      },
      communications: {
        title: "I tuoi messaggi",
        hint: "Non invii messaggi né domande agli insegnanti e non ricevi e-mail di notifica. I messaggi che ricevi da altri vengono conservati.",
      },
    },
    ground: "Perché limitare il trattamento?",
    grounds: {
      accuracy:
        "I miei dati sono errati e desidero che il trattamento sia limitato fino a quando non saranno verificati",
      unlawful: "Il trattamento è illecito e preferisco limitarlo anziché cancellare i miei dati",
      legal_claims: "Ho bisogno che i dati vengano conservati per un'azione legale",
      objection: "Ho presentato opposizione al trattamento e la decisione è ancora in sospeso",
    },
    bases: {
      consent: "con il Suo consenso",
      legal_claims: "per finalità di legge",
      protection_of_others: "per tutelare i diritti di un’altra persona",
      public_interest: "per un interesse pubblico rilevante",
    },
    restrict: "Limitare il trattamento",
    confirm:
      "Limitare il trattamento dei Suoi dati per le finalità da Lei selezionate? Il trattamento verrà sospeso immediatamente, in via provvisoria, e le organizzazioni interessate saranno invitate a riesaminare la questione.",
    since: "Limitazione provvisoria dal {date}. Motivo: {ground}",
    reviewOrganisation: "La Sua organizzazione esamina la richiesta: {organisations}.",
    reviewPlatform: "Valuteremo la tua richiesta.",
    exceptions: "Eccezioni",
    exceptionLine: "{who} ha concesso un’eccezione a {purpose} ({basis}) su {date}. Motivo:",
    liftAnnounced:
      "{who} revoca la limitazione su {date}, dove vengono trattati i Suoi dati. Se non è d’accordo, lo comunichi prima di tale data. La loro motivazione:",
    liftedBy:
      "{who} ha revocato la limitazione su {date}, dove vengono trattati i Suoi dati. Può presentare nuovamente la richiesta qui. La loro motivazione:",
    save: "Salva la limitazione",
    lift: "Rimuovi la limitazione",
    liftConfirm:
      "Vuoi revocare la limitazione? I tuoi dati torneranno a essere trattati come prima e le tue organizzazioni ne saranno informate.",
    told: "Quando limita, modifica o revoca il trattamento, le organizzazioni interessate ne vengono informate. La limitazione resta valida finché non la revoca Lei o il responsabile della revisione, dopo averLa informata.",
  },
  profiling: {
    title: "Opposizione alla profilazione",
    hint: "Per il tuo apprendimento personale sulla piattaforma, l’Academy offre questa opzione su base volontaria; laddove la tua organizzazione valuti il tuo apprendimento sulla base dei propri interessi legittimi, si tratta di un tuo diritto ai sensi dell’art. 21 del GDPR. L’Academy non effettuerà quindi alcuna valutazione del tuo livello di padronanza delle competenze, ti mostrerà ogni corso nell’ordine prestabilito anziché seguire un percorso adattivo, ti escluderà dalle analisi dei corsi visibili ai tuoi docenti e non fornirà raccomandazioni o promemoria basati sulle tue attività. Nient’altro cambia per te.",
    object: "Opposizione alla profilazione",
    since: "Hai presentato opposizione in data {date}.",
    resume: "Ritira l'opposizione",
  },
  recipients: {
    title: "Chi ha ricevuto i tuoi dati",
    hint: "Quando i Suoi dati vengono rettificati, cancellati o sottoposti a limitazione, tali destinatari ne vengono informati (art. 19 del GDPR), nella misura in cui l’Academy è in grado di farlo.",
    foldCount: "{count, plural, =0 {Nessun destinatario} other {# destinatari} one {# destinatario}}",
    foldNotices: "{count, plural, =0 {Nessuna notifica inviata} other {# notifiche inviate} one {# notifica inviata}}",
    kinds: {
      organisation: "{organisation}",
      automation: "Automazioni di {organisation}",
      hr_system: "Sistema HR di {organisation}",
      chat: "{name} di {organisation}",
      calendar: "La Sua iscrizione al calendario con {organisation}",
      ai_service: "Servizio di IA: {name}",
    },
    organisation: {
      member: "È un membro.",
      learner: "Studia lì.",
    },
    ai: {
      platform: "Per l’IA della piattaforma.",
      organisation: "Per l’IA della vostra organizzazione.",
    },
    automations:
      "{count, plural, one {# automazione riceve eventi relativi alle persone.} other {# automazioni ricevono eventi relativi alle persone.}}",
    notified: {
      notice: "Comunicato tramite avviso agli amministratori",
      event: "Comunicato automaticamente",
      not_automatic: "Non comunicato automaticamente",
    },
    notAutomaticHint:
      "L’Academy non può comunicare nulla ai sistemi della vostra organizzazione né al vostro calendario: è la notifica inviata alla vostra organizzazione a richiederlo. I servizi di IA non conservano nulla al di là delle risposte fornite, secondo i loro termini.",
    none: "Nessuno per il momento.",
    notices: "Notifiche inviate",
    changes: {
      rectified: "Rettifica",
      erased: "Cancellazione",
      restricted: "Limitazione",
      restriction_lifted: "Revoca della limitazione",
    },
    noticeLine: "{change}: {organisation}, {date}",
    platform: "Il team della piattaforma",
  },
} satisfies Widen<typeof en>;
