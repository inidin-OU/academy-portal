// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/welcome";
import type { Widen } from "../../types";

export default {
  skip: "Salta",
  back: "Indietro",
  next: "Avanti",
  notSure: "Non lo so ancora – mostrami tutto",
  done: "Iniziamo",
  openHelp: "Apri l’aiuto",
  hello: {
    title: "Benvenuto/a, {name}!",
    admin: "Gestisce questa Academy: persone, impostazioni, vendite e servizi collegati.",
    adminInternal: "Gestisce questa Academy: persone, impostazioni e servizi collegati.",
    instructor:
      "Qui insegna: crea corsi, registra video, tiene sessioni dal vivo e segue i progressi dei Suoi studenti.",
    learner:
      "Qui impara: i Suoi corsi, le sessioni dal vivo, un compagno di apprendimento IA e persone con cui imparare.",
    learnerNoCompanion: "Qui impara: i Suoi corsi, le sessioni dal vivo e persone con cui imparare.",
    intro:
      "In un minuto Le mostriamo dove trovare tutto. Può saltare questa introduzione in qualsiasi momento e riaprirla da Aiuto.",
  },
  notice: {
    title: "Prima di iniziare",
    dialogTitle: "Prima di procedere",
    text: "La preghiamo di non inserire informazioni sensibili su di Sé o su altri, ad esempio su salute, religione od opinioni politiche. Vale per le conversazioni con il compagno di apprendimento IA o il mentore e per post, messaggi e ticket.",
    ai: "Ciò che inserisce nelle funzioni di IA esce dall’Academy e va al fornitore di IA che risponde, che lo tratta in base a un accordo sul trattamento dei dati.",
    privacy: "Legga l’informativa sulla privacy",
    understood: "Ho compreso",
    continue: "Continua",
    signOut: "Esci",
  },
  goal: {
    title: "Che cosa vuole fare per prima cosa?",
    hint: "Ne scelga una – alla fine La portiamo lì. Tutto il resto può farlo più tardi.",
  },
  about: {
    title: "Qualcosa su di Lei",
    hint: "Facoltativo. Il compagno di apprendimento IA usa queste informazioni per adattare le spiegazioni al livello giusto. Può modificarle in qualsiasi momento in Il mio account.",
    hintNoCompanion:
      "Facoltativo. Serve ad adattare le spiegazioni al livello giusto. Può modificarlo in qualsiasi momento in Il mio account.",
    level: "Quanto conosce il Suo ambito?",
    levelNone: "Preferisco non dirlo",
    interests: "Che cosa La interessa?",
    interestsHint: "Ad esempio: primo soccorso al lavoro, guidare un team, Excel.",
  },
  tour: {
    title: "Com’è organizzata l’Academy",
    learn: {
      title: "Imparare (menu a sinistra)",
      text: "I miei corsi, le sessioni dal vivo, il compagno di apprendimento IA, il mentoring e i gruppi.",
      textNoCompanion: "I miei corsi, le sessioni dal vivo, il mentoring e i gruppi.",
    },
    teach: {
      title: "Insegnare",
      text: "I corsi che crea e modifica, lo Studio, le classi e l’andamento dei Suoi studenti.",
    },
    studio: {
      title: "Studio",
      text: "Registri lo schermo o la webcam, crei presentazioni e video con avatar IA, traduca testi e documenti.",
    },
    manage: {
      title: "Gestire",
      text: "Persone e ruoli, la Sua organizzazione, vendite e pagamenti, integrazioni e sicurezza.",
      textInternal: "Persone e ruoli, la Sua organizzazione, integrazioni e sicurezza.",
    },
    search: {
      title: "Ricerca (in alto)",
      text: "Trova corsi, lezioni e ciò che viene detto nei video. Con Ctrl+K ci arriva da qualsiasi punto.",
    },
    account: {
      title: "La Sua foto (in alto a destra)",
      text: "Profilo, accesso e sicurezza, assistenti IA, i Suoi dati, la lingua e l’uscita.",
    },
    help: {
      title: "Aiuto (in fondo al menu)",
      text: "Guide passo passo per ogni pagina, con immagini, e di nuovo questa introduzione.",
    },
  },
  goals: {
    "start-course": {
      title: "Iniziare il mio corso",
      text: "I Suoi corsi, da dove li aveva lasciati.",
      go: "Vai ai miei corsi",
    },
    "ask-ai": {
      title: "Chiedere al compagno IA",
      text: "Domande sul Suo corso, a qualsiasi ora.",
      go: "Chiedi al compagno IA",
    },
    live: {
      title: "Partecipare a una sessione dal vivo",
      text: "Sessioni in programma con i Suoi formatori.",
      go: "Vedi le sessioni dal vivo",
    },
    mentoring: {
      title: "Trovare un mentore",
      text: "Prenoti del tempo con una persona esperta.",
      go: "Trova un mentore",
    },
    groups: {
      title: "Imparare con altri",
      text: "Gruppi con note e discussioni condivise.",
      go: "Vai ai gruppi",
    },
    "create-course": {
      title: "Creare un corso",
      text: "Moduli, lezioni, quiz e video.",
      go: "Crea un corso",
    },
    record: {
      title: "Registrare un video",
      text: "Schermo, webcam o entrambi, nel browser.",
      go: "Apri il registratore",
    },
    presentation: {
      title: "Creare una presentazione",
      text: "Diapositive su una tela, oppure carichi un PDF o un PowerPoint.",
      go: "Apri le presentazioni",
    },
    class: {
      title: "Creare una classe",
      text: "Raggruppi gli studenti e assegni corsi con scadenze.",
      go: "Vai alle classi",
    },
    invite: {
      title: "Invitare il mio team",
      text: "Aggiunga formatori e studenti, uno alla volta o da un elenco.",
      go: "Invita persone",
    },
    organisation: {
      title: "Configurare la mia organizzazione",
      text: "Nome, indirizzo del catalogo e presentazione.",
      go: "Apri le impostazioni dell’organizzazione",
    },
    sell: {
      title: "Vendere corsi online",
      text: "Colleghi Stripe, imposti i prezzi, pubblichi un catalogo.",
      go: "Configura le vendite",
    },
    integrations: {
      title: "Collegare servizi",
      text: "DeepL, HeyGen, Synthesia, LiveAvatar, piattaforme di apprendimento.",
      go: "Apri le integrazioni",
    },
  },
} satisfies Widen<typeof en>;
