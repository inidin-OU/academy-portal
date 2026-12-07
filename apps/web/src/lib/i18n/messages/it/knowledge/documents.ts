// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../../en/knowledge/documents";
import type { Widen } from "../../../types";

export default {
  browse: {
    open: "Sfoglia…",
    title: "Percorso",
    top: "Inizio",
    enter: "Apri",
    choose: "Scegli",
    chooseHere: "Scegli questa cartella",
    empty: "Nessuna cartella qui.",
  },
  documents: {
    intro:
      "Ciò che l’analisi ha trovato in ogni documento. Vengono conservati solo passaggi, riepilogo e categorie; l’originale resta nella sua fonte.",
    empty: "Ancora nessun documento.",
    source: "Fonte",
    allSources: "Tutte le fonti",
    statusLabel: "Stato",
    allStatuses: "Tutti gli stati",
    allTopics: "Tutti gli argomenti",
    allTypes: "Tutti i tipi",
    search: "Cerca nei titoli",
    title: "Documento",
    type: "Tipo",
    topics: "Argomenti",
    page: "Pagina {page} di {pages}",
    total: "{count, plural, one {# documento} other {# documenti}}",
    status: {
      awaiting_content: "In attesa del contenuto",
      pending: "In attesa di analisi",
      processing: "In lettura",
      quarantined: "In attesa di approvazione",
      ready: "Pronto",
      review: "Da rivedere",
      excluded: "Escluso",
      skipped: "Saltato",
      failed: "Non riuscito",
    },
    analysing: "In analisi",
    queued: "In coda per l’analisi.",
    stage: {
      analysing: "Analisi: legge l’inizio e lo classifica.",
      people: "Rimuove le persone che nomina.",
      structure: "Descrive la sua struttura, senza le persone che contiene.",
    },
    now: {
      awaiting_content: "Attende il contenuto: la prossima sincronizzazione della fonte lo porta.",
      pending: "In coda per l’analisi.",
      processing: "In lettura.",
      quarantined: "Attende che un amministratore approvi il file.",
      ready: "Fatto: la ricerca, i corsi e il bot della conoscenza lo usano.",
      readySearchOnly:
        "Fatto: lo usano solo la ricerca e il bot della conoscenza. Un risultato mostra il passaggio con i nomi, letto in diretta dalla fonte, a chi può leggere lì l’originale.",
      review: "Ti aspetta: pubblicalo o escludilo.",
      excluded: "Escluso: la ricerca, i corsi e il bot non lo usano.",
      skipped: "Non acquisito.",
      failed: "Non riuscito.",
    },
    why: {
      confidential:
        "L’analisi lo ha ritenuto riservato (contratti, finanze, dettagli di sicurezza e simili): pubblicalo per il pubblico della sua fonte o escludilo.",
      restricted:
        "Ha nella sua fonte autorizzazioni proprie che il connettore non può comunicare: pubblicalo per il pubblico della sua fonte o escludilo.",
    },
    showDetails: "Mostra dettagli",
    hideDetails: "Nascondi dettagli",
    handling: {
      title: "Trattamento",
      intro:
        "Come il portale tratta questo documento d’ora in poi. Tranne con «Salta d’ora in poi», una modifica lo fa analizzare di nuovo.",
      auto: "Automatico",
      autoHint:
        "Decidono le regole: un documento su persone viene escluso, uno che nomina persone le perde, le categorie particolari vengono rimosse per intero.",
      skip: "Salta d’ora in poi",
      skipHint:
        "Escluso e non analizzato di nuovo, anche se cambia nella sua fonte. Viene spuntato da solo quando le regole escludono un documento.",
      force: "Elabora comunque",
      forceHint:
        "Mai escluso per le sue persone: vengono rimosse da ogni passaggio (nomi, indirizzi e-mail, numeri di telefono …), i passaggi su salute, convinzioni e simili continuano a essere rimossi per intero, e il documento dà un risultato.",
      search_only: "Solo ricerca",
      search_onlyHint:
        "Elaborato come con «Elabora comunque», ma usato solo dalla ricerca e dal bot della conoscenza, mai dai corsi o dal mentor. Un risultato mostra il passaggio con i nomi reali, letto in diretta dalla fonte, a chi può leggere lì l’originale.",
      byRules:
        "Impostato da solo: le regole hanno escluso questo documento. Scegli un altro trattamento perché venga riletto.",
      skipNote:
        "D’ora in poi viene saltato, anche se cambia nella sua fonte. Scegli un’altra opzione in Trattamento perché venga riletto.",
      skipConfirm:
        "Saltare questo documento d’ora in poi? I suoi passaggi vengono eliminati e non viene più analizzato finché non scegli altro.",
      searchOnlyConfirm:
        "Solo ricerca: chi può leggere l’originale nella sua fonte vede i suoi passaggi con i nomi reali nella ricerca e nel bot della conoscenza. La tua organizzazione decide che è giusto per questo documento. Continuare?",
    },
    peopleRemoved: "Dati personali rimossi: {kinds}. Il contenuto tecnico resta.",
    oldRule:
      "Escluso in base alla regola precedente, che escludeva ogni documento in cui fosse menzionata una persona. Rilegga il testo per applicare la regola attuale: “Analizzi nuovamente” il documento di un connettore oppure lo carichi nuovamente.",
    removedKind: {
      names: "{count, plural, one {# nome} other {# nomi}}",
      cells: "{count, plural, one {# cella di tabella} other {# celle di tabella}}",
      emails: "{count, plural, one {# indirizzo e-mail} other {# indirizzi e-mail}}",
      phones: "{count, plural, one {# numero di telefono} other {# numeri di telefono}}",
      ibans: "{count, plural, one {# IBAN} other {# IBAN}}",
      logins: "{count, plural, one {# nome utente} other {# nomi utente}}",
      special:
        "{count, plural, one {# passaggio su salute, convinzioni o simili} other {# passaggi su salute, convinzioni o simili}}",
    },
    cutPassages:
      "{count, plural, one {# passaggio oltre il limite per documento non è stato acquisito} other {# passaggi oltre il limite per documento non sono stati acquisiti}}.",
    cut: {
      limit_storage:
        "{count, plural, other {Lettura parziale: # brani oltre la capacità di archiviazione dell’organizzazione non sono stati conservati. Un’estensione di archiviazione crea spazio.} one {Lettura parziale: # passaggio oltre la capacità di archiviazione dell’organizzazione non sono stati conservati. Un’estensione di archiviazione crea spazio.}}",
      limit_rows:
        "{count, plural, other {Lettura parziale: non sono state conservate le # righe oltre il numero di righe per foglio letto dalla piattaforma.} one {Lettura parziale: #a riga oltre il numero di righe per foglio che la piattaforma legge non è stata conservata.}}",
      limit_pages:
        "{count, plural, other {Lettura parziale: non sono stati conservati i # passaggi oltre le pagine per file che la piattaforma legge.} one {Lettura parziale: # passaggio oltre le pagine per file che la piattaforma legge non sono state conservate.}}",
    },
    partial: "Letto in parte",
    copyProtected: "Protetto da copia",
    copyProtectedHint:
      "Un PDF che limita la copia, letto dopo che la Sua organizzazione ha confermato i propri diritti sul contenuto.",
    copyProtectedConfirm: "Confermare i diritti e leggere",
    copyProtectedQuestion:
      "La Sua organizzazione ha il diritto di usare il contenuto di «{title}» per le proprie conoscenze, anche se il PDF limita la copia? Poiché è cifrato, non può essere controllato per script o altri contenuti attivi. La Sua conferma viene registrata con il Suo nome.",
    gapPages: "Nelle pagine {pages}.",
    gap: {
      reader_partial:
        "Il lettore di documenti ha elaborato solo una parte del contenuto: alcune pagine o sezioni mancano (errori: {count}).",
      ocr_failed:
        "Il riconoscimento ottico dei caratteri (OCR) non è riuscito su una parte del documento: il testo di tali pagine è mancante (errori: {count}).",
      pictures_unread:
        "Immagini non lette: {count}. Superato il numero massimo di immagini per documento, non descrivibili oppure non è stata impostata alcuna descrizione dell’immagine. Le icone piccole e le immagini che si ripetono di continuo (ad esempio un logo su ogni diapositiva) non vengono contate.",
      pages_without_text:
        "Pagine senza testo: {count}. Sono vuote o il sistema di riconoscimento del testo non è riuscito a leggerle.",
      pages_unknown:
        "Non è stato possibile contare le pagine, quindi non possiamo verificare se tutte siano state lette.",
      notes_unread: "Diapositive le cui note del relatore non è stato possibile leggere: {count}.",
      formulas_without_value:
        "Celle con una formula ma senza risultato salvato: {count}. L’Academy non calcola le formule: apra il file nel suo programma, lo salvi e lo invii di nuovo.",
    },
    progress: {
      bytes: "{done} di {total} letti",
      bytesSoFar: "{done} letti finora",
      rows: "Righe {done} di {total}",
      rowsSoFar: "{done} righe finora",
      pages: "Pagina {done} di {total}",
      pagesSoFar: "{done} pagine finora",
    },
    structureOnly:
      "Un documento su persone: è conservata solo la sua struttura (le parti, i campi e il loro significato), senza valori né persone.",
    reason: {
      review_required:
        "In attesa del vostro modello di controllo: in modalità protezione i documenti vengono letti solo tramite esso. Configuratelo in Protezione dei dati.",
      review_changed:
        "In attesa: l’indirizzo o il certificato del vostro modello di controllo è cambiato dalla conferma. Confermatelo di nuovo in Protezione dei dati.",
      review_failed:
        "In attesa: il vostro modello di controllo non è raggiungibile. Nessun altro modello legge al suo posto; si riprova a breve.",
      review_managed_changed:
        "In attesa: il server del modello di revisione che la piattaforma ospita per voi è cambiato. La piattaforma lo verifica; nel frattempo potete disattivarlo in Protezione dei dati e usare il vostro.",
      review_managed_failed:
        "In attesa: il modello di revisione che la piattaforma ospita per voi non è raggiungibile. Nessun altro modello legge al suo posto; si riprova a breve.",
      protection_review:
        "Modalità protezione: è stata conservata solo la struttura; una persona la approva prima dell’uso.",
      review_expired:
        "Ha atteso sette giorni l’analisi: il suo testo è stato eliminato. Verrà riletto alla prossima sincronizzazione della fonte.",
      structure_leak:
        "La descrizione della struttura sembra ripetere un valore dell’originale. Controllala prima che venga usata.",
      structure_unrecognised:
        "Escluso: un documento su persone la cui struttura non è stata riconosciuta con sicurezza. Non vengono conservati né il testo né una descrizione.",
      people_partial:
        "I dati personali sono stati rimossi, ma il documento è più lungo di quanto la loro ricerca abbia coperto. Controllalo prima che venga usato.",
      personal_data:
        "Escluso: riguarda delle persone (una candidatura, un fascicolo del personale, una valutazione o simili). Non vengono conservati né il testo né un riepilogo.",
      excluded_by_admin: "Escluso da un amministratore.",
      skipped_by_admin: "Saltato da un amministratore: non viene più analizzato, anche se cambia nella sua fonte.",
      content_type_unsupported: "Questo tipo di contenuto non viene ancora elaborato.",
      file_type_unsupported: "Questo tipo di file non può essere letto.",
      file_type_mismatch: "Il contenuto del file non corrisponde al suo nome, quindi non è stato letto.",
      table_unreadable:
        "La tabella non è stata letta: il contenuto non è un foglio valido (o dichiara un tipo di documento).",
      table_reader_failed:
        "Il lettore di tabelle della piattaforma non è riuscito a leggere questo file; la causa non è il file stesso. Il gestore della piattaforma ne vede il motivo nel registro.",
      table_too_large: "La tabella è troppo grande per essere letta nei limiti di memoria e tempo della piattaforma.",
      unpacked_too_large: "Il file si decomprime in più di quanto la piattaforma consenta, quindi non è stato letto.",
      image_too_large: "L'immagine ha più pixel di quanti la piattaforma ne consenta, quindi non è stata letta.",
      active_content:
        "Il file contiene qualcosa che si esegue o si avvia (macro, script, programmi incorporati), quindi non è stato letto.",
      malware_found: "L'antivirus ha trovato malware nel file. È stato eliminato senza essere letto.",
      scanner_unavailable: "L'antivirus non era disponibile; il file verrà letto alla prossima sincronizzazione.",
      no_speech_recognition:
        "L'organizzazione non ha collegato un proprio riconoscimento vocale, quindi la registrazione non è stata ascoltata. Collegane uno in Integrazioni → IA.",
      media_too_long: "La registrazione è più lunga di quanto la piattaforma consenta, quindi non è stata letta.",
      instructions_suspected:
        "Il testo sembra dare istruzioni a un’IA o contiene testo nascosto. Controllalo prima di usarlo.",
      unreadable: "Non è stato possibile leggere il file.",
      encrypted:
        "Il file è crittografato o protetto da password e non può essere letto. Salvalo senza protezione e ricaricalo.",
      ocr_failed:
        "Il riconoscimento ottico dei caratteri (OCR) non è andato a buon fine su questo file, quindi non è stato letto nulla.",
      reader_unavailable: "Il lettore di documenti non era disponibile; verrà riletto alla prossima sincronizzazione.",
      empty: "Il documento non contiene testo.",
      refused: "L’analisi è stata rifiutata.",
      bad_analysis: "L’analisi non ha dato alcun risultato utilizzabile.",
      analysis_failed: "L’analisi non è riuscita.",
      analysis_retrying: "Un tentativo di analisi non è riuscito; verrà ripetuto tra qualche minuto.",
      analysis_timeout_retrying:
        "Il modello linguistico ha impiegato troppo tempo a rispondere; l’analisi verrà ripetuta tra qualche minuto.",
      analysis_timeout:
        "L’analisi ha superato più volte il limite di tempo ed è stata abbandonata. Controlla il modello di revisione o il modello linguistico, poi fai analizzare di nuovo il documento.",
      budget_exhausted: "Il budget IA dell’organizzazione per oggi è esaurito; l’analisi continuerà domani.",
      ai_not_connected:
        "In attesa di un modello linguistico: l’analisi inizia appena un amministratore ne collega uno in Integrazioni.",
      not_delivered:
        "Il connettore non è riuscito a consegnarlo (veda l’ultima sincronizzazione della fonte); verrà richiesto di nuovo quando cambia, oppure lo faccia analizzare di nuovo.",
      limit_documents:
        "Il limite di documenti della Sua organizzazione è stato raggiunto; verrà acquisito in una sincronizzazione successiva quando ci sarà spazio.",
      limit_storage:
        "Il limite di spazio della Sua organizzazione è stato raggiunto; verrà acquisito in una sincronizzazione successiva quando ci sarà spazio.",
      limit_file_reads: "La quota di file da leggere oggi è esaurita; verrà letto in una sincronizzazione successiva.",
      copy_protected:
        "Il PDF è cifrato e forse limita solo la copia. Non può essere controllato per script o altri contenuti attivi perché è cifrato. Verrà letto non appena un amministratore confermerà che la Sua organizzazione può usarne il contenuto (un file caricato: non appena verrà caricato di nuovo con questa conferma); se serve una password per aprirlo, resta escluso.",
    },
    types: {
      policy: "Policy",
      process: "Processo",
      guide: "Guida",
      product: "Prodotto",
      faq: "FAQ",
      onboarding: "Onboarding",
      training: "Formazione",
      minutes: "Verbale",
      template: "Modello",
      other: "Altro",
    },
    value: {
      high: "Alto",
      medium: "Medio",
      low: "Basso",
      none: "Nessuno",
    },
    sensitivityLevel: {
      internal: "Interno",
      confidential: "Riservato",
      personal: "Personale",
    },
    noSummary: "Nessun riepilogo.",
    trainingValue: "Valore formativo",
    sensitivity: "Riservatezza",
    restricted: "Autorizzazioni",
    restrictedYes: "Ha autorizzazioni proprie nella fonte",
    department: "Reparto",
    validity: "Validità",
    version: "Versione",
    validityProposed: "Letto dall’IA e non ancora confermato: non ha alcun effetto finché non lo confermerete.",
    validityConfirmed: "Confermato",
    validityEdit: "Conferma versione e validità",
    validityFrom: "Valido dal",
    validityUntil: "Valido fino al",
    validityVersion: "Versione",
    validityConfirm: "Conferma",
    validityCancel: "Annulla",
    language: "Lingua",
    passages: "Passaggi",
    duplicate: "Duplicato",
    duplicateYes: "Lo stesso testo si trova in un altro documento",
    nearDuplicate: "Quasi uguale",
    nearDuplicateOf: "Quasi lo stesso testo di «{title}»",
    readers: "Lettori (secondo la fonte)",
    labels: "Etichette",
    accessUnknown: "Non indicato dalla fonte: vale il pubblico della fonte",
    modified: "Modificato",
    analysed: "Analizzato",
    original: "Originale",
    release: "Approva",
    exclude: "Escludi",
    excludeConfirm: "Escludere questo documento? I suoi passaggi vengono eliminati.",
    reanalyse: "Analizza di nuovo",
    reread: "Rileggi",
    rereadConfirm:
      "Rileggere questo documento dalla sua fonte, dall’inizio? Ciò che è in corso per esso si interrompe e viene analizzato di nuovo (con l’IA della tua organizzazione).",
    viewOriginal: "Vedi originale",
  },
  review: {
    intro:
      "Qui attendono i documenti riservati e quelli con autorizzazioni proprie nella loro fonte. Li approvi per il pubblico della loro fonte oppure li escluda.",
    empty: "Niente da rivedere.",
  },
  topics: {
    intro:
      "L’analisi propone una struttura di argomenti. La modifichi, poi la confermi: gli argomenti confermati diventano le competenze della Sua organizzazione, usate da lezioni e percorsi di apprendimento, e i documenti vengono classificati al loro interno.",
    proposedTitle: "Proposti",
    proposedIntro: "Rinomini, annidi, unisca o elimini le proposte, poi le confermi.",
    noProposals: "Nessuna proposta.",
    confirmedTitle: "Confermati",
    noConfirmed: "Ancora nessun argomento confermato.",
    confirm: "Conferma tutto",
    confirmed:
      "{count, plural, one {# argomento confermato} other {# argomenti confermati}}. I documenti vengono classificati al loro interno.",
    propose: "Proponi di nuovo",
    proposalAsked: "Viene elaborata una proposta a partire dai documenti analizzati finora.",
    proposing: "Viene proposta una struttura di argomenti…",
    filing: "I documenti vengono classificati negli argomenti confermati…",
    documents: "{count, plural, =0 {nessun documento} one {# documento} other {# documenti}}",
    name: "Nome",
    parent: "Sotto",
    noParent: "Livello principale",
    mergeInto: "Unisci a",
    merge: "Unisci",
    deleteConfirm: "Eliminare l’argomento {name}? I suoi documenti restano.",
    add: "Nuovo argomento",
    addButton: "Aggiungi",
  },
  map: {
    title: "Mappa della conoscenza",
    totals:
      "{documents, plural, one {# documento} other {# documenti}}: {ready} pronti, {review} da rivedere, {excluded} esclusi",
    usage: "IA questo mese: {tokens} token in {calls} chiamate",
    documents: "{count, plural, one {# documento} other {# documenti}}",
    highValue: "{count} con alto valore formativo",
    review: "{count} da rivedere",
    conflicts: "{count, plural, one {# contraddizione} other {# contraddizioni}} tra documenti",
    fresh: "{percent} % aggiornati",
    unfiled:
      "{count, plural, one {# documento non è assegnato} other {# documenti non sono assegnati}} ad alcun argomento.",
  },
  search: {
    onlySource: "solo la fonte «{name}»",
    fromSource: "Fonte: {name}",
    names: {
      live: "Nomi letti in diretta dalla fonte per te; l’Accademia non li conserva.",
      hidden:
        "Nomi rimossi: la fonte non indica chi può leggerlo, tu non sei tra queste persone, oppure non ha risposto.",
    },
    showAll: "Mostra l’intero passaggio",
    showLess: "Mostra meno",
    label: "Cerca nella conoscenza",
    placeholder: "Cerca passaggi per parole o per significato…",
    search: "Cerca",
    searching: "Ricerca…",
    hybrid: "Trovato per parole e per significato.",
    textOnly: "Trovato solo per parole (configuri gli embedding in Integrazioni per cercare per significato).",
    none: "Nessun risultato nei documenti approvati.",
    matchedBy: {
      text: "Parole",
      vector: "Significato",
      both: "Parole e significato",
    },
    pick: "Usa",
    picked: "Scelto",
  },
  passages: {
    title: "Passaggi salvati ({count})",
    intro:
      "Ciò che il portale conserva di questo documento, per intero e in ordine, per verificare che ogni riga e pagina sia arrivata. La lettura viene registrata.",
    number: "Passaggio {n}",
    more: "Carica altri",
    download: "Salva tutto come file di testo",
  },
} satisfies Widen<typeof en>;
