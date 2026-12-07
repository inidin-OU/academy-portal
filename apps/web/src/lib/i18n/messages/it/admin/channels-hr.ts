// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../../en/admin/channels-hr";
import type { Widen } from "../../../types";

export default {
  hrEvidence: {
    title: "Invio delle attestazioni al sistema HR",
    intro: {
      personio:
        "Le formazioni completate tornano in Personio: il certificato in PDF nel fascicolo della persona, nella categoria di documenti scelta.",
      factorial:
        "Le formazioni completate tornano in Factorial: ogni corso come formazione esterna con la data di completamento della persona; se è scelto un autore, anche il certificato nei suoi documenti.",
      hibob:
        "Le formazioni completate tornano in Bob: una voce per formazione nella tabella personalizzata scelta (la crei prima in Bob, ad esempio con corso, data di completamento e valido fino al).",
      odoo: "Le formazioni completate tornano in Odoo: una riga nel curriculum del dipendente (tipo Formazione dove esiste) e il certificato come allegato.",
      frappe:
        "Le formazioni completate tornano in Frappe HRMS: un commento sulla scheda del dipendente e il certificato come allegato privato.",
    },
    saved: "Salvato.",
    enabled: "Trasmettere le formazioni completate delle persone provenienti dal sistema HR",
    pdf: "Includere il certificato in PDF",
    mandatoryOnly: "Solo formazioni obbligatorie",
    category: "Categoria di documenti in Personio",
    choose: "Scegli …",
    none: "Non usare",
    table: "Tabella personalizzata in Bob",
    columns: {
      course: "Colonna del corso",
      completedAt: "Colonna della data di completamento",
      validUntil: "Colonna valido fino al",
      score: "Colonna del punteggio (%)",
    },
    author: "Autore dei certificati in Factorial (email)",
    authorHint:
      "Factorial richiede una persona come autore dei documenti caricati. Lasci vuoto per inviare i completamenti senza PDF.",
    sent: "{n} trasmessi",
    pending: "{n} in attesa",
    failed: "{n} non riusciti",
    since: "Formazioni completate dal {date}.",
    status: {
      pending: "In attesa",
      sent: "Trasmesso",
      failed: "Non riuscito",
    },
    retry: "Riprova",
  },
  outlook: {
    title: "Calendario di Outlook",
    intro:
      "Le sessioni dal vivo e gli appuntamenti di mentoring prenotati finiscono direttamente nel calendario di Outlook delle persone; modifiche e annullamenti seguono. Si usa l’app Entra del Suo accesso Microsoft. Le persone che non ne fanno parte ricevono l’invito via email come prima.",
    needsMicrosoft:
      "Configuri prima l’accesso Microsoft (Entra ID) in Accesso; Outlook usa la sua registrazione dell’app.",
    step1:
      "In Microsoft Entra ID apra la registrazione dell’app → Autorizzazioni API → Microsoft Graph → Autorizzazioni applicazione → {permission} e conceda il consenso amministratore.",
    step2:
      "Consigliato: limiti l’app alle caselle di posta di chi impara, con un criterio di accesso alle applicazioni o RBAC per applicazioni in Exchange Online.",
    step3: "Scelga qui l’accesso, lo attivi e si invii un test.",
    connection: "Accesso Microsoft",
    enable: "Attiva",
    saved: "Salvato.",
    ready: "Attivo",
    problem: "Problema",
    lastUsed: "Ultima registrazione il {date}.",
    notUsed: "Ancora niente registrato.",
    test: "Prova con il mio calendario",
    tested: "Outlook ha accettato una voce di prova, che è stata rimossa.",
    remove: "Disattiva",
    removeConfirm:
      "Smettere di scrivere in Outlook? Le voci esistenti restano; le modifiche successive partono come invito via email.",
  },
  msteams: {
    intro:
      "L’Academy come app in Teams: ognuno vede le proprie formazioni obbligatorie (e quelle del proprio team) in una scheda, con l’accesso di Teams, e può ricevere avvisi nel feed attività. Usa l’app Entra della Sua organizzazione, quella del Suo accesso Microsoft.",
    needsMicrosoft:
      "Configuri prima l’accesso Microsoft (Entra ID) in Accesso; l’app Teams usa la sua registrazione dell’app.",
    connection: "Accesso Microsoft",
    connectionHint: "La registrazione dell’app il cui ID client usa l’app Teams.",
    activity: "Avvisi nel feed attività di Teams (richiede l’autorizzazione Graph {permission})",
    saved: "Salvato.",
    ready: "Configurata",
    version: "Versione del pacchetto 1.0.{version}",
    moved:
      "L’accademia si è trasferita a un nuovo indirizzo. Scarichi di nuovo il pacchetto e lo carichi nell’interfaccia di amministrazione di Teams come aggiornamento (Gestisci app → l’app → Aggiorna), così Teams continua ad aprirla.",
    revised:
      "Il pacchetto dell’app include nuovi testi: il bot di conoscenza ora si presenta come assistente AI. Scarica di nuovo il pacchetto e caricalo nel Centro di amministrazione di Teams come aggiornamento (Gestisci app → l’app → Aggiorna).",
    step1:
      "In Microsoft Entra ID apra questa registrazione dell’app → Esporre un’API e imposti l’URI dell’ID applicazione su:",
    step2: "Aggiunga l’ambito access_as_user (consenso di amministratori e utenti):",
    step3: "Aggiunga Teams come applicazioni client autorizzate di questo ambito:",
    step4:
      "In Autorizzazioni API aggiunga Microsoft Graph → Autorizzazioni applicazione → {permission} e conceda il consenso amministratore.",
    step5:
      "Scarichi il pacchetto dell’app e lo carichi nell’interfaccia di amministrazione di Teams (App di Teams → Gestisci app → Carica una nuova app), poi lo renda disponibile al Suo personale. Dopo modifiche qui, carichi il nuovo pacchetto.",
    download: "Scarica il pacchetto",
    test: "Inviami un avviso di prova",
    tested: "Inviato. Guardi il feed attività di Teams.",
    bot: "Bot della conoscenza: le persone interrogano i documenti della loro organizzazione in una chat personale con l’app",
    botHint:
      "Risponde solo con ciò che ogni persona può leggere, con link alle fonti. Servono le fonti di conoscenza e il compagno di apprendimento IA; la chat compare anche nel compagno nel browser.",
    botStep1:
      "Nel portale Azure crei un Azure Bot (il piano F0 è gratuito): tipo Single Tenant, «Usa registrazione app esistente» con l’ID client e la directory di questa registrazione.",
    botStep2: "In Configurazione imposti come endpoint di messaggistica:",
    botStep3: "In Canali aggiunga Microsoft Teams. Poi scarichi il nuovo pacchetto e lo carichi.",
    remove: "Rimuovi l’app Teams",
    removeConfirm: "Rimuovere l’app Teams? Le schede non accedono più e gli avvisi tornano via email.",
  },
  delivery: {
    title: "Notifiche",
    default: "Come le persone vengono a sapere delle formazioni",
    hint: "Ognuno può scegliere diversamente in Il mio account. Senza un canale configurato, si usa l’email.",
    saved: "Salvato.",
  },
  slack: {
    intro:
      "Installi l’app Slack della piattaforma nel Suo workspace: le persone vedono le loro formazioni nella scheda Home dell’app e possono scegliere di ricevere i promemoria come messaggio diretto. Le persone vengono trovate tramite l’indirizzo email.",
    install: "Installa in Slack",
    installed: "Installata",
    installedNow: "Slack è installato.",
    cancelled: "L’installazione è stata annullata in Slack.",
    failed:
      "Non è stato possibile installare Slack. Riprovi o verifichi che questo workspace non sia già usato da un’altra organizzazione.",
    defaultHint: "Ognuno può scegliere in Il mio account.",
    saved: "Salvato.",
    test: "Inviami un messaggio di prova",
    tested: "Inviato. Guardi in Slack.",
    remove: "Rimuovi da Slack",
    removeConfirm: "Rimuovere l’app Slack? L’accesso viene revocato subito; i promemoria tornano via email.",
  },
  hr: {
    identityPending:
      "Sono in attesa {count} aggiornamenti della directory di accesso. Verranno ritentati automaticamente.",
    identityHint:
      "Nomi ed email sono campi facoltativi gestiti dal sistema HR. Le modifiche all’email richiedono un dominio verificato dell’organizzazione e disconnettono la persona.",
    statusHint: "Uno stato personalizzato deve contenere ACTIVE o INACTIVE.",
    mappingTitle: "Campi di origine",
    mappingHint:
      "Si usano i campi standard, salvo che scelga un attributo personalizzato. Carichi gli identificativi disponibili dopo la connessione. Un valore vuoto cancella il campo; un attributo non disponibile interrompe l’esecuzione.",
    loadFields: "Carica attributi di origine",
    endDate: "Ultimo giorno di impiego",
    managerMappingHint: "L’attributo deve contenere l’ID personale del responsabile in {system}.",
    managerMappingHintGeneric:
      "Il valore deve identificare il responsabile nello stesso modo in cui vengono identificate le persone: tramite l’indirizzo e-mail o il numero di matricola, a seconda di quanto selezionato in “Abbinamento persone per”.",
    attributeKind: "Riferimento dell’attributo",
    notMapped: "Nessuna origine selezionata",
    standardField: "Campo standard",
    attributeId: "Identificativo attributo",
    globalId: "Identificativo globale",
    timeZone: "Fuso orario dell’organizzazione",
    timeZoneHint:
      "Le esecuzioni giornaliere e le date di impiego usano questa ora locale; se vuoto, il fuso orario della sua organizzazione. Le esecuzioni mancate vengono recuperate più tardi nello stesso giorno.",
    title: "Sistema HR",
    intro:
      "Importi il Suo personale dal sistema HR: i nuovi dipendenti vengono aggiunti, ruolo, reparto, sede, data di assunzione e responsabile vengono aggiornati, e chi è uscito viene sospeso (mai cancellato). Ogni esecuzione è elencata con ciò che ha cambiato.",
    connect: "Collega il sistema HR",
    steps: {
      access: "Sistema e accesso",
      fields: "Campi e mappatura",
      schedule: "Abbinamento persone e calendario",
    },
    runsMore: "Mostra altro ({count} altro)",
    system: "Sistema HR",
    hookDocsFor: "Documentazione dei webhook di {system}",
    baseUrl: "Indirizzo della Sua istanza",
    baseUrlHint:
      "In https e raggiungibile da Internet. Le istanze presenti solo nella Sua rete interna si collegano tramite il connettore locale.",
    database: "Database Odoo",
    mappingHintFields: "Facoltativo: riprendere un campo del sistema HR tramite il suo nome tecnico.",
    fieldName: "Nome del campo",
    authorizeHint:
      "OrangeHRM concede l’accesso solo dopo il consenso una tantum di un amministratore. Registri questo indirizzo di reindirizzamento nel client OAuth di OrangeHRM (Admin → Configuration → Register OAuth Client), poi consenta l’accesso.",
    authorize: "Consenti l’accesso in OrangeHRM",
    authorized: "Accesso a OrangeHRM consentito. Ora crei un’anteprima.",
    authorizationFailed:
      "OrangeHRM non ha consentito l’accesso. Controlli il client e l’indirizzo di reindirizzamento e riprovi.",
    webhookHintFrappe:
      "In Frappe crei un webhook per il documento Employee (dopo inserimento, dopo salvataggio) con questo indirizzo, attivi la sicurezza e inserisca qui il suo segreto. Le modifiche avviano poi un’esecuzione.",
    howTo: {
      personio:
        "In Personio crei credenziali API in Impostazioni → Integrazioni → Credenziali API con accesso in lettura a persone, contratti, unità organizzative e sedi, e le inserisca qui.",
      frappe:
        "In Frappe HRMS apra l’utente che legge i dipendenti (diritti di lettura su Employee e Department), generi le chiavi in Impostazioni → Accesso API e inserisca qui chiave e segreto.",
      orangehrm:
        "In OrangeHRM 5 registri un client OAuth in Admin → Configuration → Register OAuth Client con l’indirizzo di reindirizzamento mostrato dopo il salvataggio, poi inserisca qui ID client e segreto.",
      odoo: "In Odoo crei una chiave API per un utente con accesso in lettura ai Dipendenti (Preferenze → Sicurezza account → Nuova chiave API). Inserisca login dell’utente, chiave e database. Sono supportati Odoo 18 e 19.",
      horilla:
        "In Horilla usi un account che può vedere tutti i dipendenti. Inserisca nome utente e password; la piattaforma accede tramite l’API di Horilla.",
      file: "Un file di esportazione, ad esempio un report Workday o un’esportazione DATEV, SAP o Excel, salvato come CSV dove la piattaforma lo recupera secondo una pianificazione: via HTTPS o su un server SFTP. La prima riga indica le colonne; l’identificativo è l’indirizzo email o la matricola, secondo «Trova le persone per». Date come 2025-03-31 o 31.03.2025.",
      datev:
        "Un’esportazione dei dati anagrafici da DATEV Lohn und Gehalt o LODAS (Daten-Analyse-System, ad esempio la valutazione «Stammdatenexport»), salvata come CSV con riga d’intestazione dove la piattaforma la preleva secondo la pianificazione: via HTTPS o su un server SFTP. Se DATEV gira solo nella Sua rete o presso il Suo commercialista, usi il connettore locale con i nomi di colonna DATEV. I nomi di campo tedeschi come Personalnummer, Vorname, Familienname, E-Mail, Tätigkeit, Abteilung, Betriebsstätte, Eintrittsdatum e Austrittsdatum vengono riconosciuti; scelga altre colonne qui sotto. Associ le persone tramite numero di matricola se l’esportazione non contiene un indirizzo email per tutti.",
      rest: "Qualsiasi sistema HR con un’API che elenca le persone in JSON. La descriva: l’indirizzo dell’elenco, l’accesso, come si susseguono le pagine e dove si trovano identificativo e campi nella voce di una persona. L’anteprima mostra poi cosa cambierebbe un’esecuzione.",
      connector:
        "Per fonti HR non raggiungibili da Internet: un DATEV locale, Active Directory o LDAP, un database HR. Un connettore gira nella Sua rete, legge la fonte con credenziali proprie, che non la lasciano mai, e risponde alla piattaforma con una connessione in uscita. Per questo non serve attivare le fonti di conoscenza.",
      factorial:
        "In Factorial crei una chiave API in Impostazioni → Chiavi API (accesso a tutta l’azienda) e la inserisca qui.",
      hibob:
        "In Bob crei un utente di servizio (Impostazioni → Integrazioni → Service users) con accesso in lettura ai campi di base, di lavoro e di ciclo di vita dei dipendenti, e inserisca qui ID e token.",
      workday:
        "In Workday crei un Integration System User (ISU) con un proprio gruppo di sicurezza e accesso Get ai dati dei lavoratori, alle organizzazioni e alle sedi. Crei un report personalizzato avanzato di tutti i lavoratori, anche quelli usciti, con questi alias di colonna: Employee_ID, Email, First_Name, Last_Name, Business_Title, Department, Location, Hire_Date, Termination_Date, Active e Manager_ID (l’Employee_ID del responsabile). Lo attivi come servizio web, lo condivida con l’ISU e inserisca qui l’indirizzo del report (Azioni → Servizio web → Visualizza URL, JSON) con nome e password dell’ISU.",
      successfactors:
        "In SuccessFactors crei un utente tecnico con permessi di lettura (Role-Based Permissions) sugli utenti e sulle loro informazioni di ruolo. Generi una coppia di chiavi, registri il certificato X.509 in Admin Center → Manage OAuth2 Client Applications e inserisca qui il server API del Suo data center, il Company ID, l’ID dell’utente tecnico, la chiave API del client e la chiave privata. La piattaforma firma da sé la propria asserzione SAML; l’autenticazione Basic, che SAP sta dismettendo, non viene usata.",
    },
    credentials: {
      personio: {
        id: "ID client",
        secret: "Segreto client",
      },
      frappe: {
        id: "Chiave API",
        secret: "Segreto API",
      },
      orangehrm: {
        id: "ID client",
        secret: "Segreto client",
      },
      odoo: {
        id: "Login",
        secret: "Chiave API",
      },
      horilla: {
        id: "Nome utente",
        secret: "Password",
      },
      sftp: {
        id: "Nome utente",
        secret: "Password",
      },
      basic: {
        id: "Nome utente",
        secret: "Password",
      },
      bearer: {
        id: "Token",
        secret: "Token",
      },
      rest_header: {
        id: "Chiave API",
        secret: "Chiave API",
      },
      oauth2: {
        id: "ID client",
        secret: "Segreto client",
      },
      factorial: {
        id: "Chiave API",
        secret: "Chiave API",
      },
      hibob: {
        id: "ID utente di servizio",
        secret: "Token",
      },
      workday: {
        id: "Integration System User",
        secret: "Password",
      },
      successfactors: {
        id: "Utente tecnico (ID)",
        secret: "Chiave API del client OAuth",
      },
    },
    fileKind: "File CSV (HTTPS o SFTP)",
    datevKind: "DATEV Lohn und Gehalt / LODAS (file di esportazione)",
    workday: {
      reportUrl: "Indirizzo del report (servizio web)",
      reportUrlHint:
        "L’indirizzo JSON del report personalizzato in Workday, …/ccx/service/customreport2/…; https e raggiungibile da Internet.",
    },
    successfactors: {
      apiServer: "Server API",
      apiServerHint:
        "L’indirizzo API del Suo data center, ad esempio https://api55.sapsf.eu (veda l’elenco dei server API di SAP).",
      companyId: "Company ID",
      privateKey: "Chiave privata (PEM)",
      privateKeyHint: "La chiave RSA non cifrata il cui certificato è registrato nel client OAuth.",
      privateKeyKeep: "Lasci vuoto per mantenere la chiave salvata.",
    },
    mappingHintColumns:
      "Le colonne vengono lette con il loro nome standard (veda il file di esempio); scelga qui un’altra colonna per un campo.",
    columnName: "Colonna",
    file: {
      transport: "Recuperato tramite",
      encoding: "Codifica",
      delimiter: "Separatore",
      auto: "Rileva",
      tab: "Tabulazione",
      url: "Indirizzo del file",
      auth: "Accesso",
      authNone: "Nessuno",
      authBasic: "Nome utente e password",
      authBearer: "Token",
      host: "Server SFTP",
      port: "Porta",
      path: "Percorso del file",
      trusted: "Chiave host attendibile: {fingerprint}",
      sample: "Scarica il file di esempio",
      hostUnknown:
        "Il server SFTP mostra questa chiave host. La confronti con quella fornita dall’amministratore del server, poi la consideri attendibile.",
      hostChanged:
        "La chiave host del server SFTP è cambiata. Il server potrebbe essere stato sostituito o qualcuno potrebbe interporsi. Consideri attendibile la nuova chiave solo dopo la conferma del suo amministratore.",
      trustKey: "Considera attendibile e salva",
      privateKey: "Chiave privata (al posto della password)",
      privateKeyHint: "OpenSSH o PEM. Se ha una passphrase, la inserisca come password.",
    },
    restKind: "Altra API HR (REST, JSON)",
    mappingHintPaths:
      "Dove si trova ogni campo nella voce di una persona, come percorso del tipo work.email; «Carica campi» elenca i percorsi della prima persona.",
    jsonPath: "Percorso JSON",
    rest: {
      url: "Indirizzo dell’elenco delle persone",
      urlHint: "Con eventuali parametri fissi. In https e raggiungibile da Internet.",
      auth: "Accesso",
      auths: {
        none: "Nessuno",
        header: "Chiave API in un header",
        bearer: "Token Bearer",
        basic: "Nome utente e password",
        oauth2: "OAuth 2.0 Client Credentials",
      },
      headerName: "Nome dell’header",
      tokenUrl: "Indirizzo del token",
      scope: "Scope (facoltativo)",
      itemsPath: "Percorso dell’elenco nella risposta",
      itemsPathHint: "Vuoto se la risposta è già l’elenco.",
      idPath: "Percorso dell’identificativo della persona",
      pagination: "Pagine",
      modes: {
        none: "Tutto in una risposta",
        page: "Numero di pagina",
        offset: "Offset",
        cursor: "Cursore",
        next_url: "Indirizzo della pagina successiva",
      },
      param: "Parametro",
      cursorPath: "Percorso del cursore successivo",
      nextPath: "Percorso dell’indirizzo della pagina successiva",
      size: "Dimensione pagina",
      sizeHint: "Nome del parametro (facoltativo) e numero per pagina.",
      sizeParam: "Parametro",
      start: "Prima pagina",
    },
    connectorKind: "Connettore locale (dietro il firewall)",
    connector: {
      type: "Connettore",
      typeHint:
        "academy.people-ldap per Active Directory o LDAP, academy.people-csv per un file di esportazione su un server locale, o l’identificativo del Suo connettore.",
      create: "Crea connettore",
      defaultName: "Connettore HR",
      made: "Connettore {type}",
      online: "Connesso",
      offline: "Non connesso",
      tokenOnce: "Copi ora questi valori; il token viene mostrato una sola volta. Li imposti dove gira il connettore.",
      start:
        "Poi avvii il connettore (veda «Connettori HR locali» nella documentazione) e faccia clic su «Salva e verifica».",
    },
    webhookHintFactorial:
      "In Factorial iscriva un webhook a creazioni, modifiche e cessazioni dei dipendenti con questo indirizzo e una challenge a Sua scelta (almeno 16 caratteri), e inserisca qui la stessa challenge. Le modifiche avviano poi un’esecuzione.",
    webhookHintHibob:
      "In Bob aggiunga un webhook (v2) per gli eventi dei dipendenti (created, updated, joined, left) con questo indirizzo e inserisca qui il suo segreto. Bob firma ogni chiamata; le modifiche avviano poi un’esecuzione.",
    clientId: "ID client",
    clientSecret: "Segreto client",
    keepSecret: "Lasci vuoto per mantenere {hint}.",
    ownedFields: "Campi gestiti dal sistema HR",
    ownedFieldsHint: "Non si possono più cambiare qui a mano, via CSV, SCIM o Entra.",
    fields: {
      firstName: "Nome",
      lastName: "Cognome",
      email: "Email",
      status: "Stato del rapporto di lavoro",
      jobTitle: "Ruolo",
      department: "Reparto",
      location: "Sede",
      employeeNumber: "Matricola",
      entryDate: "Data di assunzione",
      managerId: "Responsabile",
    },
    matchBy: "Trova le persone per",
    matchEmail: "Indirizzo email",
    matchNumber: "Matricola",
    teamsFrom: "Team da",
    noTeams: "Nessun team",
    syncHour: "Esecuzione giornaliera alle",
    createPeople: "Aggiungi i nuovi dipendenti (solo indirizzi dei Suoi domini verificati)",
    deactivate: "Sospendi chi è uscito o manca dal sistema HR per due esecuzioni",
    enabled: "Esegui ogni giorno",
    saveAndCheck: "Salva e verifica",
    saved: "Salvato e verificato.",
    running: "Ogni giorno",
    notConfirmed: "Non ancora confermato",
    off: "Disattivato",
    lastSuccess: "ultima esecuzione {when}",
    confirmHint:
      "Controlli prima l’anteprima. La prima esecuzione conferma il collegamento; dopo di che l’esecuzione avviene ogni giorno.",
    preview: "Anteprima",
    runNow: "Esegui ora",
    confirmAndRun: "Conferma ed esegui",
    confirmRun:
      "Applicare ora le modifiche dell’anteprima? Le persone vengono aggiunte, modificate e sospese come indicato.",
    settings: "Impostazioni",
    webhook: "Indirizzo webhook",
    webhookHint:
      "Crei in Personio un webhook con questo indirizzo per le modifiche alle persone e ai rapporti di lavoro. Crei lì il segreto di firma e lo inserisca qui con l’ID dell’azienda. Le modifiche restano in coda finché la connessione HR non è attivata e confermata.",
    suppressed: "{count} identità di origine eliminate sono state escluse da questa esecuzione.",
    hookCompany: "ID azienda Personio",
    hookSecret: "Segreto di firma",
    hookRotationHint:
      "Il segreto non viene mostrato di nuovo. Per sostituirlo, aggiorni entrambi i sistemi insieme; il precedente resta valido per sette giorni.",
    hookConfigured: "Invio firmato configurato",
    hookNotConfigured: "Firma non configurata",
    hookPending: "Modifiche in attesa di sincronizzazione",
    hookReceived: "ultima ricezione {when}",
    hookRemove: "Disattiva webhook",
    hookSetupRequired:
      "Configuri gli invii firmati Personio per ripristinare gli aggiornamenti immediati. La sincronizzazione giornaliera continua.",
    disconnect: "Scollega",
    disconnectConfirm: "Scollegare il sistema HR? Le persone e i loro dati restano; non viene più sincronizzato nulla.",
    failed: "L’esecuzione non è riuscita.",
    nothingToDo: "Nessuna modifica.",
    counts: "{people} persone · {create} nuove · {update} modificate · {deactivate} sospese · {error} errori",
    modes: {
      preview: "Anteprima",
      apply: "Esecuzione",
    },
    triggers: {
      schedule: "giornaliera",
      manual: "manuale",
      webhook: "webhook",
    },
    actions: {
      create: "Nuova",
      update: "Modificata",
      deactivate: "Sospesa",
      reactivate: "Riattivata",
      unchanged: "Invariata",
      skip: "Saltata",
      error: "Errore",
    },
    messages: {
      hr_identity_scope: "La persona deve avere un account interno a questa organizzazione.",
      user_exists: "Un altro account dell’organizzazione utilizza già questa email.",
      left: "(uscita)",
      not_here: "(non presente qui; l’aggiunta è disattivata)",
      no_email: "(nessun indirizzo email)",
      employee_number_missing: "(matricola mancante)",
      employee_number_ambiguous: "(la matricola corrisponde a più persone)",
      domain_not_proven: "(dominio non verificato)",
      manager_not_found: "(responsabile non trovato)",
      missing: "(manca nel sistema HR)",
      too_few_people: "(il sistema HR ha restituito decisamente troppo poche persone; nessuno è stato sospeso)",
      invalid_manager: "(responsabile non valido)",
      manager_cycle: "(la linea gerarchica sarebbe circolare)",
    },
  },
} satisfies Widen<typeof en>;
