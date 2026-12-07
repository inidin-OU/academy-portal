// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/portal";
import type { Widen } from "../../types";

export default {
  notes: {
    title: "Le mie note",
    subtitle: "Tutte le note che ha preso nei Suoi corsi, anche in quelli conclusi. Le vede solo Lei.",
    search: "Cerca nelle mie note",
    course: "Corso",
    allCourses: "Tutti i corsi",
    export: "Scarica come Markdown",
    fileName: "le-mie-note",
    open: "Apri nella lezione",
    empty:
      "Ancora nessuna nota. Prenda appunti in una lezione con «Le mie note» nel pannello laterale; compaiono tutte qui.",
    count: "{count, plural, =0 {Nessuna nota corrisponde} one {# nota} other {# note}}",
  },
  classes: {
    creative: "Creative Space della classe",
    openTitle: "Classi aperte",
    openHint: "Classi pubbliche di questa organizzazione a cui può unirsi.",
    viaCourse: "Accesso tramite l’iscrizione al corso «{course}».",
    join: "Unisciti alla classe",
    title: "Le mie classi",
    subtitle: "Le classi di cui fa parte: i loro corsi, i Suoi progressi e chi impara con Lei.",
    empty: "Non è ancora in nessuna classe. Il Suo formatore o la Sua organizzazione La aggiungerà a una classe.",
    youTeach: "Lei insegna",
    teachers: "Con {names}",
    learnerCount: "{count, plural, one {# studente} other {# studenti}}",
    courseCount: "{count, plural, one {# corso} other {# corsi}}",
    courses: "Corsi della classe",
    coursesTab: "Corsi",
    peopleTab: "Persone",
    noCourses: "A questa classe non sono ancora stati assegnati corsi.",
    done: "Completato",
    overdue: "In ritardo",
    percent: "{percent} % completato",
    due: "scadenza {date}",
    teachersTitle: "Docenti",
    learnersTitle: "Studenti ({count})",
    you: "Lei",
    group: {
      title: "Crea un gruppo di studio",
      hint: "Lavori ai corsi insieme agli altri: un gruppo ha documenti condivisi e una chat. Chi sceglie entra subito.",
      name: "Nome del gruppo",
      defaultName: "Gruppo di studio {name}",
      description: "Gruppo di studio della classe {name}",
      who: "Chi partecipa",
      create:
        "{count, plural, =0 {Crea il gruppo} one {Crea il gruppo con # persona} other {Crea il gruppo con # persone}}",
    },
  },
  downloads: {
    title: "Download",
    subtitle: "Tutti i file che ha dai Suoi corsi, dalle sessioni dal vivo e dal mentoring, in un unico posto.",
    empty:
      "Ancora nessun file. Qui compaiono i materiali dei Suoi corsi, i file condivisi nelle sessioni dal vivo a cui ha partecipato e quelli del Suo mentoring.",
    search: "Cerca file",
    from: "Origine",
    allSources: "Tutte le origini",
    count: "{count, plural, =0 {Nessun file corrisponde} one {# file} other {# file}}",
    by: "di {name}",
    sources: {
      course: "Corso",
      live: "Sessione dal vivo",
      mentoring: "Mentoring",
    },
    handouts: {
      title: "Materiali del corso",
      editorHint:
        "File da scaricare per gli studenti del corso: schede, diapositive in PDF, checklist. Li trovano anche in Download.",
      add: "Aggiungi file",
      uploading: "Caricamento … {percent} %",
      none: "Ancora nessun materiale.",
      deleteConfirm:
        "Eliminare “{name}”? Puoi ripristinare il file dal cestino entro 30 giorni; gli amministratori hanno 60 giorni.",
      tooLarge: "«{name}» supera i 100 MB.",
    },
  },
  courses: {
    title: "I miei corsi",
    search: "Cerca tra i miei corsi",
    noMatch: "Nessun corso corrisponde alla tua ricerca.",
    subtitle: "Quello che sta imparando, quello che ha concluso e un archivio dei corsi non più aperti per Lei.",
    tabs: {
      active: "In corso",
      done: "Conclusi",
      archived: "Archivio",
    },
    empty: {
      active:
        "Nessun corso in svolgimento. Qui compaiono i corsi assegnati a Lei o aperti a tutta la Sua organizzazione.",
      done: "Non ha ancora concluso nessun corso.",
      archived: "L’archivio è vuoto.",
    },
    notOpen: "Non più disponibile",
    completedOn: "Concluso il {date}",
    lastActive: "Ultima attività il {date}",
    notStarted: "Non ancora iniziato",
    notes: "{count, plural, one {# nota} other {# note}}",
    archiveHint:
      "Questi corsi sono stati archiviati o non Le sono più assegnati. Le Sue note restano Sue: le trova in Note.",
  },
  agents: {
    title: "Colleghi il Suo agente IA",
    intro:
      "Usi Claude, Codex, ChatGPT o un altro agente IA compatibile con MCP con la Sua Academy: se Lei è studente, legge i Suoi corsi, note e messaggi e La aiuta a pianificare e imparare; se è formatore o amministratore, crea corsi e porta avanti il Suo lavoro insieme a Lei. L’agente funziona presso di Lei, sul Suo dispositivo o nel Suo account presso il suo fornitore, e agisce esattamente con i Suoi permessi.",
    address: "Indirizzo dell’Academy per il Suo agente (server MCP)",
    howClaude:
      "Claude (claude.ai o l’app desktop): Personalizza → Connettori → Aggiungi → Aggiungi connettore personalizzato, incolli l’indirizzo.",
    howChatGpt:
      "ChatGPT: Impostazioni → Connettori (modalità sviluppatore) → Crea, incolli l’indirizzo, accesso «OAuth».",
    howClaudeCode: "Claude Code sul Suo computer: esegua il comando qui sotto.",
    howCodex:
      "Codex (CLI, estensione IDE o app): esegui il primo comando, poi il secondo, che aprirà l’Academy nel tuo browser per l’accesso.",
    howConsent:
      "Il Suo agente apre l’Academy: acceda e faccia clic su «Consenti». Tutto qui, nessuna chiave da copiare.",
    connected: "Agenti collegati",
    howTitle: "Come collegare un agente",
    howMeta: "Claude, ChatGPT, Claude Code, Codex",
    none: "Ancora nessun agente collegato.",
    since: "collegato il {date}",
    disconnect: "Scollega",
    disconnectConfirm: "Scollegare «{name}»? Perde subito l’accesso.",
    skills: {
      title: "Competenze per il Suo assistente",
      intro:
        "Le competenze insegnano a Claude o a Codex come operare nell’Academy per i Suoi ruoli: quali passaggi seguire, cosa chiederLe per primo, quali operazioni comportano un costo. Scarichi il pacchetto per il Suo assistente e lo installi una sola volta; esso contiene l’indirizzo dell’Academy, mai una password o una chiave.",
      yours: "Le tue competenze",
      names: {
        basics: "Nozioni di base",
        learner: "Formazione",
        trainer: "Insegnamento",
        mentor: "Mentoring",
        admin: "Amministrazione",
        hr: "Sviluppo delle risorse umane",
        finance: "Finanze",
      },
      about: {
        basics: "Come lavorare in sicurezza nell’Academy, per tutti",
        learner: "Corsi, piano, esercitazioni, laboratori, certificati e messaggi",
        trainer:
          "creare corsi a partire dal proprio materiale, lezioni, sessioni dal vivo, valutazione; costruire e seguire i kit tematici della fabbrica dei corsi, decidere e avviare lavori",
        mentor: "Piani di mentoring, slot, pacchetti e materiali condivisi",
        admin: "Persone, ruoli, team, accesso, integrazioni, conoscenze e sicurezza",
        hr: "Formazioni obbligatorie, registrazioni, assunzioni, competenze e automazione",
        finance: "Piano, componenti aggiuntivi, vendite, buoni e pagamenti",
      },
      download: {
        claude: "Scarica per Claude",
        codex: "Scarica per Codex",
      },
      version: "Versione {version}",
      updated:
        "Le Sue competenze sono cambiate dall’ultimo download (nuovi ruoli o una versione più recente dell’Academy). Scarichi nuovamente il pacchetto e sostituisca quello precedente.",
      howTitle: "Come installarlo",
      howMeta: "Claude, Claude Code, Codex",
      claudeTitle: "Claude",
      claudeUpload:
        "Claude (claude.ai o l’app desktop): Personalizza → Plugin → Aggiungi → Carica plugin, quindi seleziona il file scaricato academy-claude.zip così com’è.",
      claudeConnect:
        "Apri la scheda “Connettori” del plugin e collega “academy”. Accedi all’Academy e clicca su “Consenti”.",
      claudeCode:
        "Claude Code: estrai il file nella cartella .claude/skills nella tua home, in modo che esista la cartella .claude/skills/academy.",
      claudeCodeSignIn:
        "Avvia Claude Code, digita /mcp, seleziona “academy” ed effettua l’accesso all’Academy dal tuo browser.",
      codexTitle: "Codex",
      codexCopy:
        "Decomprimi il file academy-codex.zip e copia le cartelle presenti in plugins/academy/skills nella cartella .agents/skills nella tua home.",
      codexServer: "Aggiungi l’Academy e accedi: esegui questi due comandi.",
      codexApp:
        "In alternativa, dall’app Codex: nel marketplace dei plugin di Codex aggiungi la cartella decompressa, riavvia l’app e installa il plugin “academy” nella sezione Plugin.",
      noCredential:
        "L’assistente utilizzerà il Suo account e potrà fare solo ciò che può fare Lei. Può disconnetterlo in qualsiasi momento dalla sezione “Agenti connessi”.",
    },
    appCallback: {
      body: "Il tuo accesso è stato completato. Da questo punto in poi subentra l’app di formazione.",
      notInstalled:
        "Se non succede nulla, apri l’app di formazione su questo dispositivo ed effettua nuovamente l’accesso. Questa pagina non conserva alcuna traccia del tuo accesso.",
    },
    appPair: {
      title: "Apri questo contenuto con l’app di apprendimento",
      body: "Questo link collega l’app Learning Companion al tuo account. Scansiona il codice QR con l’app o apri il link sul dispositivo su cui è installata.",
      notInstalled:
        "Non hai l’app su questo dispositivo? Installa prima Learning Companion. Questa pagina non conserva alcuna parte del codice.",
    },
    scopeAll: "Autorizzazioni: tutte le operazioni consentite",
    scopeSome: "Consentito: {list}",
    scopeShort: {
      learnRead: "Il tuo percorso di apprendimento",
      learnWrite: "apprendimento per voi",
      messages: "I tuoi messaggi",
      purchase: "Acquisti",
      voice: "Parlare e ascoltare",
    },
    scope: {
      learnRead:
        "visualizzare il proprio percorso di apprendimento: corsi, lezioni, progressi, appunti, classi, appuntamenti, Creative Space e gruppi",
      learnWrite:
        '"Impara per te": ad esempio, salvare progressi e appunti, rispondere ai quiz, iscriversi alle sessioni, lavorare nel Creative Space',
      messages: "Leggere e scrivere messaggi, anche con il team della piattaforma",
      purchase:
        "Avviare acquisti, da pagare sulla pagina del fornitore di servizi di pagamento, e gestire abbonamenti e buoni",
      voice:
        "Dettatura, lettura ad alta voce e conversazioni vocali: la tua voce passa attraverso i nostri server per raggiungere il fornitore del servizio di sintesi vocale",
    },
    privacy:
      "Ciò che il Suo agente legge nell’Academy va al suo fornitore (ad es. Anthropic o OpenAI) secondo l’accordo che Lei ha con il fornitore. Gli agenti senza accesso possono invece usare una chiave di accesso qui sotto.",
    consent: {
      title: "Collegare «{name}» alla Sua Academy?",
      titleUnknown: "Collegare un agente IA?",
      as: "Ha effettuato l’accesso come {name} ({email}).",
      canTitle: "L’agente può",
      canRead: "leggere i Suoi corsi, progressi, note, classi, gruppi e messaggi",
      canAct: "agire per Lei: ad es. prendere note, scrivere messaggi, prenotare un appuntamento di mentoring",
      sameRights: "mai più di quanto possa fare Lei",
      nothing:
        "Non è possibile autorizzare alcuna delle richieste di questo agente. Riavvii la connessione nel Suo agente IA.",
      official:
        "Si tratta dell’app di apprendimento dell’Academy. Accede solo ai dati che autorizzate qui, come qualsiasi altra app.",
      sendsTo: "La risposta va a: {hosts}",
      warning:
        "Consenta solo se ha appena aggiunto di persona l’Academy al Suo agente IA. Può scollegarlo quando vuole in Il mio account → I miei agenti IA.",
      allow: "Consenti",
      deny: "Rifiuta",
      broken: "Questo link è incompleto. Riavvii il collegamento dal Suo agente IA.",
    },
  },
  agenda: {
    title: "In arrivo",
    nothing: "Niente in arrivo. Qui compaiono nuove sessioni dal vivo, appuntamenti di mentoring e messaggi.",
    live: "Dal vivo",
    liveNow: "Ora in diretta",
    mentoring: "Mentoring",
    nextWith: "Prossimo appuntamento con {name}: {date}",
    with: "Con {name}",
    tasks: "{count, plural, one {# attività aperta} other {# attività aperte}}",
    unread: "{count, plural, one {# messaggio non letto} other {# messaggi non letti}}",
  },
  aiAccess: {
    title: "IA per gli studenti",
    intro:
      "Studenti e mentee non portano una propria IA nell’Academy. Qui decide se possono usare l’IA: il compagno di apprendimento IA (chat) e le domande di esercitazione, entrambi con i fornitori di IA della Sua organizzazione. Entrambi rientrano nel Suo budget IA giornaliero. Formatori, mentori e amministratori possono sempre. Il tutor dal vivo si attiva per singolo corso. I Suoi studenti possono comunque collegare il proprio agente IA dall’esterno (Il mio account → I miei agenti IA).",
    toggle: "Offrire il compagno di apprendimento IA a studenti e mentee",
    on: "Attivo: vedono «Compagno di apprendimento IA» nel menu, nelle lezioni e nelle pagine dei corsi.",
    off: "Disattivo: non vedono il compagno di apprendimento IA da nessuna parte.",
    notOffered:
      "La Sua organizzazione non offre il compagno di apprendimento IA. Può collegare il Suo agente IA in Il mio account → I miei agenti IA.",
    knowledgeToggle: "Consentire a studenti e mentee di interrogare la conoscenza aziendale",
    knowledgeOn: "Attivo: il compagno di apprendimento IA risponde anche dai documenti che ciascuno può leggere.",
    knowledgeOff: "Disattivo: solo formatori, mentori e amministratori possono interrogare la conoscenza aziendale.",
  },
} satisfies Widen<typeof en>;
