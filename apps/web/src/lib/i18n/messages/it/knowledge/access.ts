// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../../en/knowledge/access";
import type { Widen } from "../../../types";

export default {
  conflicts: {
    title: "Contraddizioni",
    intro:
      "Questi documenti sullo stesso argomento dicono cose diverse. Li corregga nella loro fonte, poi segni la contraddizione come risolta: il personale viene formato su ciò che dicono.",
    version: "Versione {version}",
    changed: "Modificato il {date}",
    resolved: "Risolta",
    dismissed: "Non è una contraddizione",
  },
  courseSources: {
    notice:
      "Redatto dall’IA dai documenti della Sua organizzazione. Verifichi ogni lezione con le sue fonti e la corregga prima di pubblicare il corso.",
    label: "Fonti:",
    changed: "modificato da allora",
    gone: "non più nella conoscenza",
  },
  freshness: {
    summary:
      "{count, plural, one {# lezione si basa} other {# lezioni si basano}} su fonti cambiate da quando sono state redatte. Le faccia redigere di nuovo, oppure le aggiorni personalmente e confermi che sono attuali.",
    badge: "{count, plural, one {Fonti cambiate (# lezione)} other {Fonti cambiate (# lezioni)}}",
    changed: "Fonte cambiata da allora:",
    gone: "Fonte non più disponibile:",
    revise: "Redigi di nuovo dalle fonti",
    revising: "La lezione viene redatta di nuovo dalle fonti attuali…",
    ready: "Una bozza rivista è pronta. La verifichi prima di applicarla.",
    showDraft: "Mostra la bozza",
    hideDraft: "Nascondi la bozza",
    apply: "Applica",
    dismiss: "Scarta",
    failed: "La revisione non è riuscita: {error}",
    confirm: "Aggiornata da me – conferma che è attuale",
    confirmHint: "Considera le fonti nello stato attuale; l’avviso si chiude.",
  },
  access: {
    intro:
      "Chi può leggere un documento dipende dalla sua fonte: gruppi, persone, tutti ed etichette. Qui decide quali etichette limitano la lettura, quali team rappresentano gruppi che il portale non può assegnare da solo e cosa possono vedere i formatori oltre ai propri permessi. La ricerca, il compagno di apprendimento IA e le bozze di corso usano solo ciò che una persona può vedere.",
    groupsTitle: "Gruppi dalle fonti",
    groupsIntro:
      "I gruppi di Microsoft Entra e di Google vengono associati alle persone automaticamente. Per gli altri (gruppi Confluence, gruppi del sito SharePoint, gruppi Windows senza Entra), scelga i team i cui membri ne fanno parte.",
    noGroups: "Ancora nessun gruppo: compaiono quando i connettori segnalano i permessi.",
    labelsTitle: "Etichette",
    labelsIntro:
      "Etichette sui documenti, come le etichette di riservatezza. Un’etichetta che limita la lettura lascia leggere i suoi documenti solo alle persone dei team scelti, oltre ai permessi della fonte.",
    noLabels: "Ancora nessuna etichetta.",
    restricts: "Limita la lettura",
    restrictsShort: "restrittiva",
    groupTeams: "Membri di:",
    noTeams: "Ancora nessun team: li crei in Team (o li sincronizzi dalla Sua directory).",
    clearedTeams: "Autorizzato per:",
    addTeam: "Aggiungi team…",
    refresh: "Rileggi i gruppi di tutti",
    refreshed: "{count, plural, one {# persona viene riletta} other {# persone vengono rilette}} nei prossimi minuti.",
    trainersTitle: "Formatori",
    trainersIntro:
      "I formatori vedono ciò che consentono i loro permessi. Dia loro tutta la conoscenza, oppure i gruppi e le etichette delle aree per cui creano formazione.",
    noTrainers: "Nessun formatore.",
    allKnowledge: "Tutta la conoscenza",
    areas: "Aree:",
    addArea: "Aggiungi gruppo o etichetta…",
    checkTitle: "Cosa vede una persona?",
    resolve: "Rileggi i gruppi",
    sees: "Legge {documents} documenti su {total}; come formatore {asTrainer}.",
    resolvedAt: "Gruppi letti: {time}.",
    notResolved: "Gruppi non ancora letti.",
    everyone: "Tutti",
    via: {
      email: "indirizzo",
      directory: "directory",
      team: "team",
      mapping: "assegnato",
    },
    systems: {
      entra: "Entra",
      ad: "Windows",
      google: "Google",
      sharepoint: "SharePoint",
      confluence: "Confluence",
      purview: "Purview",
      email: "Email",
      domain: "Dominio",
      org: "Organizzazione",
      drive_label: "Etichetta Drive",
    },
  },
  audience: {
    title: "Chi può seguire questo corso",
    previewTitle: "Chi potrebbe seguirlo",
    openToAll: "Tutti nell’organizzazione possono leggere le sue fonti.",
    restricted:
      "{people} persone su {total} possono leggere tutte le sue fonti. Solo a loro può essere assegnato il corso.",
    labels: "etichetta {names}",
    classes: "classi {names}",
  },
  live: {
    title: "Cerca nelle fonti in tempo reale",
    intro:
      "Cerca ciò che le fonti contengono in questo momento, tramite i loro connettori (con il loro accesso, quindi solo qui), e mostra se l’Academy ha già ogni elemento.",
    placeholder: "Parole da cercare nelle fonti…",
    search: "Cerca in tempo reale",
    searching: "Ricerca nelle fonti…",
    none: "Nessun risultato in questa fonte.",
    noSources: "Nessuna delle Sue fonti supporta la ricerca in tempo reale.",
    notHeld: "Non ancora nell’Academy",
    sync: "Sincronizza ora",
    syncRequested: "Sincronizzazione richiesta",
    errors: {
      connector_offline: "Il connettore è offline.",
      connector_timeout: "Il connettore non ha risposto in tempo.",
      source_denied: "La fonte ha rifiutato la ricerca.",
      not_supported: "Questo connettore non supporta la ricerca in tempo reale.",
      other: "La ricerca non è riuscita in questa fonte.",
      detail: "Dettagli: {detail}",
    },
  },
  privacy: {
    process: {
      title: "Come viene controllato un documento",
      meta: "Sette passi, uguali per ogni documento",
      read: {
        title: "Lettura",
        text: "Il file viene letto e il suo testo resta sigillato nell’area di controllo. Ancora nulla lo cerca e nessun modello lo legge.",
      },
      filter: {
        title: "Prima pulizia",
        text: "Modelli fissi e il rilevatore di nomi sul server della piattaforma tolgono nomi, indirizzi e-mail, numeri di telefono e simili. Solo dopo l’analisi legge l’inizio e classifica il documento.",
      },
      review: {
        title: "Il vostro modello di controllo",
        text: "Se ne avete configurato uno, il vostro modello rilegge il documento e trova ciò che il filtro non ha visto; in un documento su persone separa etichette e valori. In modalità protezione è obbligatorio.",
        textManaged:
          "Il vostro modello di controllo, il vostro o quello che la piattaforma ospita per voi, rilegge il documento e trova ciò che il filtro non ha visto; in un documento su persone separa etichette e valori. In modalità protezione è obbligatorio.",
      },
      understand: {
        title: "Comprensione",
        text: "Il modello della vostra organizzazione riceve solo testo pulito, o di un documento su persone solo il suo scheletro, e ne spiega contenuto e struttura.",
      },
      check: {
        title: "Verifica prima di conservare",
        text: "Se nel risultato compare un valore dell’originale (un numero, una data, un nome, delle iniziali), nulla viene conservato come pronto: il documento attende in Controllo.",
      },
      state: {
        title: "Stato",
        text: "Pronto: viene usato. Controllo: una persona lo approva, lo fa rileggere o lo esclude. Escluso: non viene usato, con il motivo.",
      },
      tidy: {
        title: "Pulizia",
        text: "Il testo grezzo nell’area di controllo viene eliminato appena il documento è pronto, al più tardi dopo sette giorni.",
      },
    },
    review: {
      title: "Il vostro modello di controllo",
      meta: "Un modello su un vostro server (facoltativo, obbligatorio in modalità protezione)",
      metaManaged:
        "Un modello su un vostro server o ospitato per voi dalla piattaforma (facoltativo, obbligatorio in modalità protezione)",
      optional:
        "Facoltativo: un modello su un vostro server (vLLM, Ollama o llama.cpp) rilegge ogni documento per primo, trova persone che il filtro non ha visto e capisce strutture che la piattaforma non riconosce. Basta un piccolo modello da 2–3 miliardi di parametri su una CPU.",
      required:
        "La modalità protezione è attiva: i documenti vengono letti solo tramite il vostro modello di controllo. Senza di esso attendono.",
      url: "Indirizzo del server",
      urlHint:
        "Solo https, con chiave. Le API dei fornitori cloud (OpenAI, Anthropic, Mistral, Azure OpenAI e simili) vengono rifiutate.",
      model: "Modello",
      modelHint: "Come lo elenca il server, ad es. qwen3.5:2b.",
      key: "Chiave",
      keySet: "È impostata una chiave: lasciate vuoto il campo per mantenerla.",
      declaration:
        "Confermo che questo server appartiene alla nostra organizzazione o funziona sotto il suo controllo e non cede testo dei documenti a terzi.",
      save: "Verifica e salva",
      check: "Verifica di nuovo",
      remove: "Rimuovi",
      seen: "Visto all’indirizzo {address}, certificato {certificate}",
      checked: "verificato {time}",
      state: {
        ok: "Pronto",
        changed: "Cambiato: confermare di nuovo",
        failed: "Non raggiungibile",
      },
      server: {
        vllm: "vLLM",
        ollama: "Ollama",
        llamacpp: "llama.cpp",
      },
      managed: {
        badge: "Ospitato dalla piattaforma",
        state: {
          ok: "Pronto",
          changed: "Cambiato: la piattaforma lo verifica",
          failed: "Non raggiungibile: se ne occupa la piattaforma",
        },
        intro:
          "La piattaforma ospita questo modello di revisione per la vostra organizzazione come servizio aggiuntivo che avete ordinato; quell'ordine ne stabilisce le condizioni. Indirizzo e chiave restano alla piattaforma; vedete il modello che usa.",
        use: "Usa il modello di revisione ospitato dalla piattaforma",
        onHint:
          "Attivo: legge i vostri documenti prima di tutto il resto. Le vostre impostazioni qui sotto sono bloccate e conservate.",
        offHint:
          "Disattivo: legge il vostro modello di revisione qui sotto, se ne avete impostato uno. Potete riattivare quello ospitato in qualsiasi momento.",
        offRequired:
          "La modalità protezione è attiva: senza modello di revisione i vostri documenti attendono. Impostate il vostro qui sotto o riattivate quello ospitato.",
        set: "Impostato dalla piattaforma il {time}",
        switched: "cambiato il {time} da {name}",
        locked:
          "Configurato dalla piattaforma: questi campi sono di sola lettura. Disattivate il modello di revisione ospitato per impostare il vostro.",
        hidden: "Configurato dalla piattaforma",
      },
    },
    protection: {
      title: "Modalità protezione",
      intro:
        "Per organizzazioni i cui documenti sono sempre sensibili: cliniche, studi medici, servizi di assistenza, studi legali, consulenti fiscali e altri titolari di segreti professionali. In modalità protezione i documenti vengono letti solo tramite il vostro modello di controllo, e ciò che deriva da fascicoli attende l’approvazione di una persona. L’operatore la attiva dopo aver verificato la vostra dichiarazione; la base giuridica resta della vostra organizzazione.",
      state: {
        off: "Disattivata",
        requested: "Richiesta: l’operatore verifica",
        on: "Attiva",
        declined: "Respinta",
      },
      requested: "Richiesta {time}",
      responsibility: "Organizzazione e responsabilità",
      responsibilityHint: "Chi richiede, per conto di chi, il vostro referente per la protezione dei dati.",
      purposeBasis: "Finalità e base giuridica",
      purposeBasisHint:
        "A quale scopo, di chi sono i dati, la base secondo l’art. 6 e l’eccezione secondo l’art. 9 GDPR, la vostra DPIA.",
      contractFlow: "Contratto e flusso dei dati",
      contractFlowHint:
        "I vostri responsabili del trattamento, dove funziona il vostro modello di controllo, dove si trovano i dati, quando vengono cancellati.",
      readiness: "Preparazione",
      readinessHint: "Il vostro modello di controllo testato, chi approva i documenti, chi può vedere cosa.",
      confirm:
        "Confermo che queste indicazioni sono corrette e che la nostra organizzazione resta responsabile della liceità del suo trattamento.",
      submit: "Richiedi la modalità protezione",
    },
  },
} satisfies Widen<typeof en>;
