// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../../en/admin/integrations";
import type { Widen } from "../../../types";

export default {
  platforms: {
    title: "Collega una piattaforma di apprendimento",
    subtitle:
      "Permetta alle persone di aprire i Suoi corsi da Moodle, Canvas, Blackboard o Brightspace, con i risultati rimandati automaticamente.",
    duplicate:
      "La Sua organizzazione ha già registrato questa piattaforma di apprendimento (lo stesso ID piattaforma e lo stesso ID client).",
    howTo:
      "Fornisca questi dati a chi gestisce la Sua piattaforma di apprendimento (aggiungerà Academy come «strumento LTI 1.3»):",
    loginUrl: "Indirizzo di accesso",
    ownLoginUrl: "Indirizzo di accesso di questa piattaforma:",
    launchUrl: "Indirizzo di avvio",
    deepLinkUrl: "Indirizzo di selezione corsi",
    jwksUrl: "Indirizzo della chiave pubblica",
    copied: "Copiato",
    connected: "Piattaforme collegate",
    none: "Ancora nessuna piattaforma collegata.",
    remove: "Rimuovi",
    removeConfirm: "Rimuovere {name}? Non sarà più possibile aprire i corsi da lì.",
    addTitle: "Aggiungi una piattaforma",
    addHint: "L’amministratore della Sua piattaforma riceve questi valori quando aggiunge Academy.",
    name: "Nome",
    namePlaceholder: "Il nostro Moodle",
    issuer: "ID piattaforma (issuer)",
    clientId: "ID client",
    deploymentIds: "ID di deployment",
    deploymentIdsHint: "Se sono più di uno, li separi con una virgola.",
    authUrl: "Indirizzo di autorizzazione",
    tokenUrl: "Indirizzo del token",
    keysUrl: "Indirizzo della chiave pubblica (JWKS)",
    add: "Aggiungi piattaforma",
  },
  advanced: {
    intro: "Impostazioni che la maggior parte delle organizzazioni non deve mai cambiare.",
    keys: {
      title: "Crittografia",
      subtitle:
        "Le conversazioni con l’assistente IA e le note di mentoring sono salvate in forma crittografata con la chiave della Sua organizzazione.",
      empty: "Ancora nessuna chiave. Ne viene creata una automaticamente quando si salvano i primi dati privati.",
      version: "Chiave {version}",
      states: {
        active: "In uso",
        retired: "Vecchia (ancora leggibile)",
        destroyed: "Distrutta",
      },
      platformKey: "Gestita da Academy",
      ownKey: "Il Suo servizio di chiavi ({host})",
      rotate: "Crea una nuova chiave",
      rotated: "Ora è in uso la chiave {version}.",
      reencrypt: "Ricrittografa i dati meno recenti",
      reencrypted:
        "{count, plural, one {# elemento è stato ricrittografato} other {# elementi sono stati ricrittografati}} con la chiave attuale.",
      byokTitle: "Usare un proprio servizio di chiavi",
      byokHint:
        "Per le organizzazioni che devono custodire le proprie chiavi. Il Suo servizio cifra e decifra le chiavi; Academy non vede mai la Sua chiave principale. Se revoca l’accesso, i dati diventano illeggibili.",
      byokUrl: "Indirizzo del servizio di chiavi",
      byokToken: "Token di accesso",
      byokSave: "Usa il mio servizio di chiavi",
      byokSaved: "Ora la chiave {version} è custodita dal Suo servizio di chiavi.",
      destroyTitle: "Distruggi tutte le chiavi",
      destroyHint:
        "Solo se lascia Academy: tutti gli elementi crittografati diventano illeggibili per sempre, anche nei backup.",
      destroy: "Distruggi tutte le chiavi…",
      destroyMeta: "Solo in caso di uscita dall’Academy. L’operazione non può essere annullata.",
      destroyPrompt: "L’operazione non può essere annullata. Digiti «{phrase}» per confermare.",
      destroyed: "{count, plural, one {# chiave è stata distrutta} other {# chiavi sono state distrutte}}.",
    },
    model: {
      title: "Modello di apprendimento",
      subtitle:
        "Academy stima quanto bene ogni studente conosce ciascun argomento. Con abbastanza risposte, adatta la stima ai Suoi studenti. Gli argomenti con pochi dati usano valori predefiniti ragionevoli.",
      refit: "Aggiorna ora",
      refitting: "Aggiornamento…",
      result: "{fitted} argomenti su {total} aggiornati in base alle risposte dei Suoi studenti.",
      empty: "Non ci sono ancora abbastanza risposte: tutti gli argomenti usano i valori predefiniti.",
      colTopic: "Argomento",
      colPrior: "Lo sapeva già",
      colLearn: "Apprendimento per tentativo",
      colSlip: "Errori di distrazione",
      colGuess: "Risposte azzeccate per caso",
      colData: "In base a",
      data: "{learners} studenti, {answers} risposte",
    },
  },
  payments: {
    title: "Pagamento online (Stripe)",
    intro:
      "Colleghi l’account Stripe della Sua organizzazione per poter vendere i corsi a pagamento. Gli acquirenti pagano sulla pagina sicura di Stripe; il corso si apre appena Stripe conferma il pagamento.",
    statusOwn: "Collegato a {account}",
    statusOwnUnnamed: "Collegato al Suo account Stripe",
    statusMarketplace:
      "I pagamenti passano dal marketplace della piattaforma: il denaro arriva sull’account Stripe della piattaforma e la fattura la emette la piattaforma.",
    statusMarketplaceNotReady:
      "Vende tramite il marketplace, ma la piattaforma non ha ancora collegato un account Stripe. I corsi a pagamento non si possono ancora acquistare.",
    statusNoWay:
      "Al momento la piattaforma non consente alla Sua organizzazione di vendere. I corsi a pagamento non si possono acquistare.",
    statusNone: "Non collegato. I corsi a pagamento non possono ancora essere acquistati.",
    live: "Modalità live",
    test: "Modalità test",
    keyHint: "Chiave {hint}",
    step1: "Nella dashboard di Stripe apra Sviluppatori → Chiavi API e copi la chiave segreta.",
    step2: "Apra Sviluppatori → Webhook → Aggiungi endpoint, incolli questo indirizzo e selezioni questi eventi:",
    step3: "Salvi l’endpoint, poi ne copi il segreto di firma.",
    webhookUrl: "Indirizzo del webhook",
    events: "Eventi",
    secretKey: "Chiave segreta",
    secretKeyPlaceholder: "sk_live_…",
    secretKeyKeep: "Lasci il campo vuoto per mantenere le chiavi salvate.",
    webhookSecret: "Segreto di firma del webhook",
    webhookSecretPlaceholder: "whsec_…",
    smallBusiness: "Non addebitiamo IVA",
    smallBusinessHint:
      "Per esempio secondo il regime per le piccole imprese del Suo paese. Stripe Tax resta disattivato. Scriva nella nota qui sotto ciò che la fattura deve riportare; la regola applicabile dipende dal Suo paese.",
    vatNote: "Perché non applica l’IVA",
    vatNoteHint:
      "Visualizzata agli acquirenti sotto ogni prezzo, dopo «Prezzo totale. Il venditore non applica l’IVA.»: la norma che la esenta, secondo la denominazione in vigore nel Suo Paese. Massimo 300 caratteri.",
    vatNotePlaceholder: "Ad esempio, la normativa sulle piccole imprese del Suo Paese",
    invoiceNote: "Nota su ogni fattura",
    invoiceNoteHint:
      "Il Suo testo in fondo a ogni fattura, ad es. il motivo per cui non si addebita l’IVA. Al massimo 500 caratteri.",
    invoiceNotePlaceholder: "ad es. la nota che il Suo paese richiede alle piccole imprese",
    automaticTax: "Aggiungi l’IVA con Stripe Tax",
    automaticTaxHint: "Attivi prima Stripe Tax nella Sua dashboard di Stripe. I prezzi includeranno poi l’imposta.",
    invoices:
      "Stripe emette a Suo nome una fattura per ogni acquisto, con indirizzo e partita IVA dell’acquirente. Gli studenti la trovano in «Acquisti e fatture».",
    connect: "Collega Stripe",
    change: "Modifica delle chiavi e delle impostazioni fiscali",
    save: "Salva",
    saving: "Verifica con Stripe…",
    saved: "Salvato. Stripe ha accettato la chiave.",
    savedOptions: "Salvato.",
    disconnect: "Scollega",
    disconnectConfirm: "Scollegare Stripe? I corsi a pagamento non potranno essere acquistati finché non lo ricollega.",
    disconnected: "Stripe è stato scollegato.",
    testCard: "Per provarlo usi chiavi di test (sk_test_…) e la carta 4242 4242 4242 4242.",
    routeTitle: "Come vende la Sua organizzazione",
    route: {
      own: "Con il Suo account Stripe",
      marketplace: "Tramite il marketplace della piattaforma",
    },
    routeHint: {
      own: "Il denaro arriva direttamente a Lei e Stripe emette le fatture a Suo nome. Il pagamento su fattura e i pacchetti di corsi funzionano solo così.",
      marketplace: "Non serve un account Stripe proprio: la piattaforma incassa i pagamenti ed emette le fatture.",
    },
    routeSaved: "Salvato.",
    ownNotAllowed:
      "Su questa piattaforma le organizzazioni vendono tramite il marketplace della piattaforma; un account Stripe proprio non è previsto.",
  },
  integrations: {
    speechTitle: "Riconoscimento vocale",
    speechAbout:
      "Trasforma il parlato in testo: sottotitoli in tempo reale nelle sessioni dal vivo e trascrizioni dei video. Usi l’API Whisper di OpenAI o il Suo server Whisper compatibile con OpenAI, così il parlato non lascia la Sua infrastruttura.",
    speechWhere: "OpenAI: platform.openai.com → API keys.",
    speechOwn: "Server proprio (compatibile OpenAI)",
    speechEndpoint: "Indirizzo del server",
    speechEndpointHint:
      "Il suo indirizzo base, es. https://whisper.example.com; deve rispondere su /v1/audio/transcriptions.",
    speechKeyOptional: "Chiave API (se il Suo server la richiede)",
    speechOwnKeyHint: "Lasci vuoto se il Suo server accetta richieste senza chiave.",
    speechModel: "Modello",
    speechModelHint: "whisper-1 su OpenAI; sul Suo server il nome del modello che esegue (es. large-v3).",
    speechModelIs: "Modello {model}",
    embeddingsTitle: "Embeddings",
    embeddingsAbout:
      "Trasforma i passaggi delle Sue fonti di conoscenza in vettori per la ricerca per significato, i quasi duplicati e le contraddizioni. Usi OpenAI, Mistral o il Suo server compatibile con OpenAI (Ollama, Text Embeddings Inference), così i documenti non lasciano la Sua infrastruttura. Se cambia modello, tutto viene ricalcolato.",
    embeddingsWhere:
      "OpenAI: platform.openai.com → API keys. Mistral: https://api.mistral.ai con il modello mistral-embed.",
    embeddingsOpenai: "OpenAI",
    embeddingsEndpoint: "Indirizzo del server",
    embeddingsEndpointHint:
      "Il suo indirizzo di base, ad es. https://api.mistral.ai o https://embeddings.example.com; deve rispondere su /v1/embeddings.",
    embeddingsKeyOptional: "Chiave API (se il server ne richiede una)",
    embeddingsOwnKeyHint: "Lasci vuoto se il Suo server accetta richieste senza chiave.",
    embeddingsModel: "Modello",
    embeddingsModelHint:
      "text-embedding-3-small su OpenAI, mistral-embed su Mistral; sul Suo server il nome del suo modello (ad es. bge-m3).",
    embeddingsModelIs: "Modello {model}",
    llmTitle: "Modello linguistico",
    llmAbout:
      "Le funzioni di IA della Sua organizzazione si basano su di esso: le domande di esercitazione, le bozze di risposta dopo le sessioni dal vivo, i copioni video e l’analisi delle fonti di conoscenza con le bozze di corso. Colleghi l’account della Sua organizzazione presso Anthropic, OpenAI, Mistral AI o Google Gemini, oppure il Suo server compatibile con OpenAI (ad es. Azure OpenAI, vLLM, Ollama). I testi vanno solo al fornitore che sceglie; l’uso viene addebitato sul Suo account presso di esso. L’eccezione è il compagno di apprendimento IA («Chiedi all’IA»): serve gli studenti di tutte le organizzazioni e funziona con l’IA della piattaforma.",
    llmMissing:
      "Non ancora collegato: le domande di esercitazione e tutti gli strumenti di IA sono disattivati per la Sua organizzazione. Il compagno di apprendimento IA funziona con l’IA della piattaforma e non ne ha bisogno.",
    llmVendor: "Fornitore",
    llmCompatible: "Server proprio (compatibile con OpenAI)",
    llmWhere: {
      anthropic: "Anthropic: console.anthropic.com → API keys.",
      openai: "OpenAI: platform.openai.com → API keys.",
      mistral: "Mistral AI: console.mistral.ai → API keys.",
      gemini: "Google Gemini: aistudio.google.com → Get API key.",
    },
    llmEndpoint: "Indirizzo del server",
    llmEndpointHint:
      "Il suo indirizzo di base, ad es. https://llm.example.com, o per Azure OpenAI https://<risorsa>.openai.azure.com/openai/v1; le richieste vanno a …/v1/chat/completions.",
    llmKeyOptional: "Chiave API (se il Suo server ne richiede una)",
    llmOwnKeyHint: "Lasci vuoto se il Suo server accetta richieste senza chiave.",
    llmModel: "Modello",
    llmModelHint: "Il nome esatto del modello, come lo indica il fornitore.",
    llmOwnModelHint:
      "Il nome del modello eseguito dal Suo server (ad es. llama-3.3-70b-instruct; per Azure OpenAI, il nome della distribuzione).",
    llmModelIs: "Modello {model}",
    llmKeyGuide: "Come creare la chiave è spiegato nella guida qui sopra.",
    models: {
      check: "Verifica",
      reload: "Carica modelli",
      loading: "Caricamento modelli …",
      first: "«Verifica» controlla la chiave presso il fornitore e carica i modelli che può usare con essa.",
      storedHint: "«Carica modelli» chiede i modelli con la chiave salvata, ad esempio per sceglierne uno più recente.",
      count: "{count, plural, one {# modello adatto} other {# modelli adatti}}, il più recente per primo.",
      option: "{model} ({date})",
      other: "Inserisci un altro modello…",
      otherLabel: "Nome del modello",
      unlisted: "Questo server non indica i suoi modelli: inserisca il nome.",
      none: "Il fornitore non indica modelli adatti per questa chiave: inserisca il nome.",
    },
    llmGuide: {
      title: "Come configurare {vendor}",
      intro:
        "Configuri l’account e il contratto con il fornitore a nome della Sua organizzazione e incolli Lei stesso la chiave qui; non la condivida. Le diciture nelle console dei fornitori possono cambiare.",
      ownServer: "Azure OpenAI o il Suo server",
      pick: "Poi faccia clic su «Verifica» e ne scelga uno dall’elenco in «Modello».",
      steps: {
        account: "Account",
        project: "Progetto o workspace",
        key: "Chiave",
        region: "Ubicazione dei dati",
        limit: "Limite di spesa",
        dpa: "Accordo sul trattamento dei dati",
      },
      anthropic: {
        account:
          "Su console.anthropic.com creare un account per la Sua organizzazione e aggiungere un metodo di pagamento o del credito in Billing.",
        project:
          "In Settings → Workspaces creare un workspace dedicato all’Academy, così consumi e limiti restano separati.",
        key: "Nel workspace creare una chiave in API Keys, copiarla e incollarla qui sotto; viene mostrata una sola volta.",
        region:
          "L’API di Anthropic non garantisce che le richieste vengano elaborate nell’UE. Se Le serve l’elaborazione nell’UE, scelga Mistral AI o Azure OpenAI in una regione UE.",
        limit: "In Settings → Limits impostare un limite di spesa mensile per il workspace.",
        dpa: "L’accordo sul trattamento dei dati con clausole contrattuali tipo fa parte delle condizioni commerciali di Anthropic (anthropic.com/legal); archiviarlo nella propria documentazione.",
      },
      openai: {
        account:
          "Su platform.openai.com creare un’organizzazione e aggiungere un metodo di pagamento o del credito in Settings → Billing.",
        project: "In Settings → Projects creare un progetto dedicato all’Academy.",
        key: "Nel progetto creare una chiave in API keys, copiarla e incollarla qui sotto; viene mostrata una sola volta.",
        region:
          "Di norma OpenAI elabora le richieste anche fuori dall’UE. La residenza dei dati in Europa la sceglie quando crea un progetto; OpenAI deve abilitarla. Colleghi un progetto di questo tipo qui come «Server proprio (compatibile con OpenAI)» con l’indirizzo https://eu.api.openai.com.",
        limit: "In Settings → Limits impostare un budget e un avviso per l’organizzazione e il progetto.",
        dpa: "Stipulare il Data Processing Addendum su openai.com/policies/data-processing-addendum tramite il modulo collegato lì.",
      },
      mistral: {
        account:
          "Su console.mistral.ai creare un account e un’organizzazione e aggiungere un metodo di pagamento in Billing.",
        project: "Creare un workspace dedicato all’Academy, così consumi e chiavi restano separati.",
        key: "Nel workspace creare una chiave in API Keys, copiarla e incollarla qui sotto.",
        region:
          "Mistral AI ha sede in Francia e dichiara di ospitare i dati dell’API nell’UE; l’ubicazione esatta è indicata nella documentazione del fornitore.",
        limit: "In Billing o Limits impostare un limite di spesa mensile.",
        dpa: "L’accordo sul trattamento dei dati fa parte delle condizioni (mistral.ai/terms). Verificare nelle impostazioni che i propri dati non vengano usati per l’addestramento e, in caso di dubbio, farselo confermare da Mistral.",
      },
      gemini: {
        account:
          "Accedere su aistudio.google.com con un account Google della Sua organizzazione; la fatturazione avviene tramite un progetto Google Cloud.",
        project:
          "In Get API key creare o scegliere un progetto Google Cloud dedicato all’Academy e attivarne la fatturazione: nell’UE si possono usare solo servizi a pagamento.",
        key: "Nello stesso progetto creare una chiave API, copiarla e incollarla qui sotto.",
        region:
          "L’API Gemini non permette di scegliere la regione; le richieste possono essere elaborate fuori dall’UE. Google offre regioni UE solo tramite Vertex AI, che qui non è collegato.",
        limit:
          "Nella Google Cloud Console, in Billing → Budgets & alerts, impostare un budget con avviso. Un budget avvisa soltanto, non blocca l’utilizzo.",
        dpa: "L’uso a pagamento è regolato dai termini dell’API Gemini (ai.google.dev/gemini-api/terms) insieme all’accordo sul trattamento dei dati di Google; archiviarli entrambi nella propria documentazione.",
      },
      compatible: {
        account:
          "Azure OpenAI: nel portale di Azure creare una risorsa Azure OpenAI o un progetto Azure AI Foundry. Server proprio: gestire un server con un’interfaccia compatibile con OpenAI, ad esempio vLLM o Ollama.",
        project: "Su Azure distribuire un modello (deployment); il suo nome compare qui sotto come modello.",
        key: "Azure: copiare la chiave in Keys and Endpoint e inserire https://<risorsa>.openai.azure.com/openai/v1 come indirizzo del server. Server proprio: il suo indirizzo e, se necessario, la sua chiave.",
        region:
          "Azure: creare la risorsa in una regione UE e scegliere «Data Zone EU» o «Standard» in quella regione come tipo di distribuzione. Server proprio: i dati restano dove il server viene gestito.",
        limit:
          "Azure: in Cost Management impostare un budget con avviso e limitare la quota (token al minuto) della distribuzione.",
        dpa: "Azure: con il Suo contratto si applica l’Addendum sulla protezione dei dati per i prodotti e i servizi Microsoft (DPA). Server proprio: se lo gestisce Lei, non è coinvolto nessun altro fornitore.",
      },
    },
    title: "Integrazioni",
    intro:
      "Colleghi gli account della Sua organizzazione (i fornitori di IA hanno una scheda propria, «Fornitori e attività»): DeepL (traduzione), HeyGen e Synthesia (video IA) e LiveAvatar (tutor dal vivo). Le chiavi vengono verificate presso il fornitore e salvate cifrate; l’uso viene addebitato sui Suoi account presso di essi. I video generati dall’IA sono sempre contrassegnati come tali per gli studenti.",
    liveavatarAbout:
      "Tutor dal vivo nei corsi e presentatore delle presentazioni: un avatar parlante che risponde a voce in base al materiale del corso o presenta le diapositive.",
    liveavatarWhere:
      "In LiveAvatar (app.liveavatar.com): Settings → API key. Le sessioni usano i Suoi crediti LiveAvatar.",
    deeplAbout:
      "Traduce su richiesta testi, lezioni, corsi interi, sottotitoli video e documenti (PDF, Word, PowerPoint) in oltre 30 lingue.",
    deeplWhere:
      "In DeepL: Account → chiavi API. Funzionano anche le chiavi gratuite (terminano con :fx), con un limite mensile di caratteri.",
    bflAbout:
      "Immagini dei corsi create dall’IA: foto molto realistiche di studenti, aule, postazioni di lavoro e altro. Usa i server europei di Black Forest Labs (Germania).",
    bflWhere:
      "Nella dashboard BFL (dashboard.bfl.ai): API keys → crei una chiave. Ogni immagine consuma crediti del Suo account.",
    openaiAbout:
      "Immagini dei corsi create dall’IA con OpenAI GPT Image: segue con precisione descrizioni dettagliate.",
    openaiWhere:
      "Sulla piattaforma OpenAI (platform.openai.com): API keys → crei una chiave segreta. Per generare immagini può servire un’organizzazione verificata.",
    gemini_imageAbout:
      "Immagini dei corsi create dall’IA con i modelli di immagine Gemini di Google («Nano Banana»): forti in scene dettagliate e testo leggibile nell’immagine.",
    gemini_imageWhere:
      "In Google AI Studio (aistudio.google.com/apikey): crei una chiave in un progetto Google Cloud con fatturazione attiva e la limiti alla Gemini API.",
    fireflyAbout:
      "Immagini dei corsi create dall’IA con Adobe Firefly, addestrato su contenuti che Adobe può usare; ogni immagine porta le Content Credentials di Adobe.",
    fireflyWhere:
      "Nella Adobe Developer Console: il Suo progetto con la Firefly API → OAuth Server-to-Server → client secret. Inserisca l’ID client sopra.",
    pictures: {
      model: "Modello",
      modelHint: "Si può cambiare in seguito senza reinserire la chiave.",
      clientId: "ID client",
      secret: "Client secret",
      price: "Prezzo per immagine (€)",
      priceHint: "Quanto costa un’immagine alla Sua organizzazione secondo il contratto con Adobe.",
      guideTitle: "Come configurare {name}",
      guideIntro:
        "Crei account e contratto con il fornitore a nome della Sua organizzazione e incolli Lei stesso la chiave qui; non la inoltri. Le diciture nelle console dei fornitori possono cambiare.",
      steps: {
        account: "Account",
        key: "Chiave",
        region: "Ubicazione dei dati",
        cost: "Costi",
        dpa: "Accordo sul trattamento dei dati",
      },
      bfl: {
        account:
          "Crei un account per la Sua organizzazione su dashboard.bfl.ai e acquisti crediti (1 credito = 0,01 $).",
        key: "In API keys crei una chiave, la copi e la incolli qui sotto.",
        region:
          "L’Academy usa l’endpoint UE di Black Forest Labs (api.eu.bfl.ai); le richieste sono elaborate nell’UE.",
        cost: "Fatturato per megapixel; un’immagine 16:9 dell’Academy conta come 2 megapixel: FLUX.2 [pro] circa 0,05 €, [max] e [flex] circa 0,10 €, [klein] circa 0,02 €. Le immagini portano Content Credentials di Black Forest Labs.",
        dpa: "Le condizioni sul trattamento dei dati fanno parte delle condizioni della BFL API (bfl.ai/legal); le archivi con la Sua documentazione.",
      },
      openai: {
        account:
          "Crei un’organizzazione su platform.openai.com e aggiunga credito in Settings → Billing; GPT Image può richiedere un’organizzazione verificata.",
        key: "In un progetto dedicato all’Academy crei una chiave in API keys, la copi e la incolli qui sotto.",
        region: "Per impostazione predefinita OpenAI elabora le richieste anche fuori dall’UE.",
        cost: "Per immagine nella qualità scelta: bassa circa 0,02 €, media circa 0,07 €, alta circa 0,25 €. Con OpenAI collegato, la sua moderazione gratuita controlla anche le immagini degli altri generatori.",
        dpa: "Concluda il Data Processing Addendum su openai.com/policies/data-processing-addendum tramite il modulo indicato.",
      },
      gemini_image: {
        account:
          "Acceda a aistudio.google.com con un account Google della Sua organizzazione e attivi la fatturazione di un progetto Google Cloud: i modelli di immagine non hanno un livello gratuito e nell’UE si possono usare solo servizi a pagamento.",
        key: "In Get API key crei una chiave in quel progetto, la limiti alla Gemini API, la copi e la incolli qui sotto.",
        region:
          "La Gemini API non consente di scegliere la regione; le richieste possono essere elaborate fuori dall’UE. Ogni immagine porta la filigrana invisibile SynthID di Google.",
        cost: "Per immagine 16:9 secondo il listino di Google: Nano Banana Pro circa 0,14 €, Nano Banana 3 circa 0,06 €, Nano Banana 2 circa 0,11 €, Nano Banana 2 Lite circa 0,04 €.",
        dpa: "L’uso a pagamento è regolato dalle condizioni della Gemini API insieme all’addendum di Google sul trattamento dei dati; Google non usa prompt e immagini dell’uso a pagamento per migliorare i propri prodotti.",
      },
      firefly: {
        account:
          "Adobe concede Firefly Services in licenza tramite contratto. Se la Firefly API non è offerta nella Adobe Developer Console, chieda al Suo referente Adobe.",
        key: "Nella Adobe Developer Console (developer.adobe.com/console) crei un progetto, aggiunga la Firefly API con «OAuth Server-to-Server» e copi l’ID client e il client secret («Retrieve client secret») nei campi qui sotto.",
        region:
          "Adobe elabora le richieste nel proprio cloud; dove, lo stabilisce il Suo contratto con Adobe. Ogni immagine porta le Content Credentials di Adobe, che l’Academy conserva.",
        cost: "Adobe non pubblica un prezzo per immagine: inserisca quanto costa un’immagine alla Sua organizzazione secondo il contratto.",
        dpa: "Le condizioni sul trattamento dei dati fanno parte del Suo contratto con Adobe; le archivi con la Sua documentazione.",
      },
      order: {
        title: "Ordine dei generatori di immagini",
        intro:
          "Quale generatore collegato crea per primo un’immagine. Foto e copertine seguono un elenco, illustrazioni e diagrammi l’altro; un generatore assente da un elenco non viene usato per quel tipo. Senza un ordine proprio vale quello della piattaforma.",
        photo: "Foto e copertine",
        drawing: "Illustrazioni e diagrammi",
        own: "Vale l’ordine proprio della Sua organizzazione.",
        platform: "Vale l’ordine della piattaforma.",
        notConnected: "non collegato",
        up: "Su",
        down: "Giù",
        remove: "Rimuovi",
        add: "Aggiungi {provider}",
        save: "Salva ordine",
        follow: "Usa l’ordine della piattaforma",
        saved: "Ordine salvato.",
      },
    },
    pexelsAbout:
      "Foto gratuite di Pexels per le copertine dei corsi. La foto scelta viene scaricata; il fotografo è citato sotto la copertina.",
    pexelsWhere: "Gratis su pexels.com/api: richieda una chiave API (senza costi).",
    pixabayAbout:
      "Foto gratuite di Pixabay per le copertine dei corsi. La foto scelta viene scaricata; il fotografo è citato sotto la copertina.",
    pixabayWhere: "Gratis su pixabay.com/api/docs: la Sua chiave appare lì dopo l’accesso.",
    heygenAbout:
      "Video con avatar da un copione o un modello, il Video Agent (un video da un prompt e dai Suoi documenti) e traduzione in molte lingue.",
    heygenWhere: "In HeyGen: Impostazioni → API → copi la chiave API.",
    heygenNote: "Gli account HeyGen gratuiti sono solo per uso privato. Per la formazione usi un piano a pagamento.",
    synthesiaAbout:
      "Video con avatar da copioni e modelli, video di prova gratuiti con filigrana e doppiaggio in molte lingue.",
    synthesiaWhere:
      "In Synthesia: Account → Integrazioni → chiave API. L’API richiede un piano a pagamento che la includa.",
    notConnected: "Non collegato",
    connectedAs: "Collegato a {account}",
    connected: "Collegato",
    keyHint: "Chiave {hint}",
    webhookOn: "Notifiche attive",
    webhookOff: "Nessuna notifica: i video completati vengono controllati ogni pochi minuti.",
    apiKey: "Chiave API",
    apiKeyReplace: "Inserisca una nuova chiave per sostituire quella salvata.",
    apiKeyKeep: "Lasci vuoto per mantenere la chiave salvata; una nuova la sostituisce.",
    connect: "Collega",
    replace: "Sostituisci chiave",
    apply: "Applica",
    checking: "Verifica con {provider}…",
    saved: "Collegato. {provider} ha accettato la chiave.",
    disconnect: "Scollega",
    disconnectConfirm:
      "Scollegare {provider}? I formatori non potranno creare nuovi video con esso finché non lo ricollega. I video già nella mediateca restano.",
    disconnected: "{provider} è stato scollegato.",
  },
} satisfies Widen<typeof en>;
