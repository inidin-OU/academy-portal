// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../../en/admin/organisation";
import type { Widen } from "../../../types";

export default {
  organisation: {
    parts: {
      general: "Generale",
      page: "Pagina pubblica",
      legal: "Testi legali",
      branding: "Aspetto del portale",
      domain: "Dominio personalizzato",
      minors: "Minori",
    },
    title: "Profilo",
    hint: "Il nome e la descrizione della Sua organizzazione compaiono sulla sua pagina pubblica, nell’elenco degli enti, all’accesso, sui badge e nelle email.",
    name: "Nome",
    slug: "L’indirizzo della Sua pagina non cambia se modifica il nome: /o/{slug}",
    region: {
      label: "Paese dei numeri di telefono",
      hint: "{country}. I numeri di telefono scritti come si compongono lì, senza + né 0 iniziale, vengono riconosciuti e mascherati nelle domande all’IA e nei documenti delle Sue fonti di conoscenza.",
      hintSeat: "Codice di due lettere, ad es. DE o FR. Senza codice vale la Sua sede: {country}.",
      hintNone:
        "Codice di due lettere, ad es. DE o FR. Senza codice i numeri di telefono vengono riconosciuti solo dalla forma: con + o uno 0 iniziale, oppure scritti a gruppi.",
    },
    timeZone: {
      label: "Fuso orario dell’organizzazione",
      hint: "Il mese del piano, le statistiche e le scadenze dell’organizzazione valgono in questo fuso. Le nuove connessioni HR partono da esso.",
      earlier: "In {zone} i giorni e il mese dell’organizzazione iniziano {hours} h prima di adesso.",
      later: "In {zone} i giorni e il mese dell’organizzazione iniziano {hours} h più tardi di adesso.",
      same: "In {zone} i giorni e il mese dell’organizzazione iniziano alla stessa ora di adesso.",
      confirm: "Cambia il fuso orario",
    },
    tagline: "Descrizione breve",
    taglineHint: "Una o due frasi per l’inizio della pagina e l’elenco degli enti. Ancora {count} caratteri.",
    about: "Chi siamo (facoltativo)",
    aboutHint: "Una presentazione più ampia. Separi i paragrafi con una riga vuota.",
    saved: "Profilo salvato.",
    unsaved: "Modifiche non salvate",
    publish: {
      title: "Pagina pubblica",
      hint: "Una pagina con il tuo logo, la descrizione, i corsi pubblici e i formatori, presente anche nell’elenco dei fornitori. È visibile agli utenti che hanno effettuato l’accesso alla piattaforma; chiunque altro deve prima registrarsi.",
      label: "Pubblica la pagina",
      address: "Indirizzo:",
      online: "Online",
      offline: "Non pubblicata",
      view: "Apri pagina",
      on: "La Sua pagina è online.",
      off: "La Sua pagina è offline.",
      internal:
        "La Sua organizzazione utilizza l’Academy esclusivamente per il proprio personale, pertanto non dispone di una pagina pubblica. Il logo e le descrizioni riportate di seguito continuano a comparire nel Suo portale.",
    },
    audience: {
      title: "Chi utilizza l’Academy",
      hint: "Che formiate solo il vostro personale o anche utenti esterni, questo determina cosa vi offre il portale: una pagina pubblica, prezzi e vendite sono previsti solo con partecipanti esterni, e in tal caso servono i vostri testi legali.",
      unconfirmed: "Verifica",
      confirmedBy: "Confermato da {name} il {date}.",
      someone: "Un ex amministratore",
      kinds: {
        internal: "Solo il nostro personale",
        external: "Con partecipanti esterni",
      },
      hints: {
        internal:
          "Dipendenti, apprendisti, stagisti e collaboratori, inclusi i liberi professionisti. Nessuna pagina pubblica, nessun prezzo, nessuna vendita.",
        external:
          "Anche clienti o studenti esterni, gratuiti o a pagamento: una pagina pubblica, prezzi e vendite, con i propri testi legali.",
      },
      staffInformed:
        "Informiamo autonomamente i nostri dipendenti sulle modalità di trattamento dei loro dati (ad esempio tramite l'informativa privacy per i dipendenti).",
      save: "Salva",
      confirm: "Conferma",
      globalAdminsOnly: "Un amministratore globale conferma o modifica questa impostazione.",
      leaving: {
        title: "Passaggio all’accesso riservato esclusivamente al nostro personale:",
        page: "La pagina pubblica verrà disattivata.",
        prices:
          "Offerte a pagamento: {count}. I prezzi vengono rimossi e i corsi e le sessioni live diventano interni.",
        noNew: "Da questo momento gli utenti esterni non potranno più iscriversi né acquistare.",
        learners:
          "Studenti esterni: {count}. Conservano gli acquisti o le prenotazioni; rimborsi, fatture e pagamenti continuano.",
        subscriptions: "Abbonamenti attivi: {count}. Li annulli prima.",
      },
      employeeNotice: "La vostra informativa sulla privacy per i dipendenti (facoltativa)",
      employeeNoticeHint:
        "In assenza di tale informativa, si riterrà che la vostra organizzazione sia responsabile dei dati dei dipendenti sul posto di lavoro.",
      employeeNoticeSaved: "Salvato.",
    },
    mascot: {
      parts: {
        choice: "Scelta",
        names: "Nome e informazioni",
        pictures: "Immagini",
        speech: "Discorso",
        remove: "Rimuovi",
        rightsFirst: "Per caricare file audio, verifica prima i diritti nella sezione Immagini.",
        removeHint: "Elimina il set della tua mascotte; al suo posto verrà visualizzata la mascotte della piattaforma.",
      },
      title: "Aspetto del compagno di apprendimento",
      hint: "Come appare il compagno di apprendimento basato sull’IA ai Suoi collaboratori. È sempre contrassegnato come “IA”.",
      operator: "Mascotte",
      operatorHint: "La mascotte della piattaforma, con le sue espressioni e pose.",
      neutral: "Neutro",
      neutralHint: "Una figura semplice priva di personalità.",
      saved: "Salvato. I tuoi collaboratori vedranno la modifica alla prossima apertura del portale.",
      own: "Mascotte personalizzata",
      ownHint: "Il personaggio personalizzato della tua organizzazione, configurabile qui di seguito.",
      ownNoFeature: "Il Suo piano non include una mascotte personalizzata. I due piani superiori la includono.",
      ownGlobalOnly: "Solo gli amministratori globali possono scegliere e modificare la mascotte personalizzata.",
      fallbackPlan:
        "Il Suo piano non include più una mascotte personalizzata, quindi i Suoi collaboratori vedranno il personaggio della piattaforma. La Sua configurazione viene conservata e verrà nuovamente visualizzata non appena il Suo piano la includerà.",
      fallbackNoSet:
        "La vostra configurazione non contiene ancora immagini, quindi i vostri collaboratori vedranno il personaggio della piattaforma fino a quando non ne saranno disponibili.",
      fallbackBlocked:
        "Se la vostra mascotte personalizzata viene bloccata, i vostri collaboratori vedranno il personaggio della piattaforma per tutta la durata del blocco. La vostra configurazione rimane invariata.",
      blocks: {
        title: "Bloccato dalla piattaforma",
        intro:
          "La piattaforma ha bloccato gli elementi elencati di seguito. I Suoi utenti non li vedranno per tutta la durata del blocco; nulla relativo alla Sua mascotte viene rimosso o modificato. Solo la piattaforma può revocare un blocco.",
        set: "Mascotte completa: il Suo staff vede la figura della piattaforma.",
        slot: "Immagine {slot}: il tuo pubblico vedrà un’immagine del tuo set o l’immagine neutra.",
        speech: "Sequenza audio {variant}: i Suoi utenti non la vedono né la sentono.",
        since: "A partire dal {date}",
        reason: "Motivo: {facts}",
        law: "Motivo: legge, {rule}",
        terms: "Motivo: termini di utilizzo, {rule}",
        statement: "Motivazione n. {ref}, inviata anche agli amministratori globali via e-mail.",
        change:
          "Puoi comunque modificare le immagini della mascotte. Un’immagine o un loop vocale sostituito resterà bloccato fino a quando la piattaforma non rimuoverà il blocco. In alternativa, puoi lasciare tutto invariato e richiedere una revisione.",
        review: "Richiedi una revisione",
        previewOnlyYou:
          "Bloccato — solo Lei vede questa anteprima, come amministratore globale. Le persone della Sua organizzazione non la vedono.",
      },
      set: {
        title: "La vostra mascotte personale",
        intro:
          "Il nome e le immagini del tuo personaggio. I tuoi utenti lo vedono solo se selezioni “Mascotte personale” qui sopra. Se uno spazio è senza immagine, viene mostrata un’immagine correlata del tuo set, poi il personaggio neutro, mai quello della piattaforma.",
        none: "Inserisci prima il nome del personaggio, poi le sue immagini.",
        name: "Nome",
        nameHint: "Come appare, ad esempio, sullo schermo.",
        spokenName: "Nome pronunciato",
        spokenNameHint:
          "Indicate come viene pronunciato. Se il nome può essere pronunciato in modo errato, scrivetelo come suona.",
        save: "Salva",
        saved: "Salvato.",
        readOnly: "Solo gli amministratori globali possono modificare la mascotte.",
        noFeature:
          "Il Suo piano non include una mascotte personalizzata: può visualizzare e rimuovere il Suo set, ma non aggiungervi elementi.",
      },
      about: {
        title: "Informazioni sulla mascotte",
        hint: "Descrizione del personaggio, della sua personalità e una breve storia, per ogni lingua. L’assistente didattico lo utilizza quando gli viene chiesto chi sia. Rimane un’intelligenza artificiale e lo dichiara espressamente.",
        rules: "Testo semplice, massimo {max} caratteri per lingua. Nessun codice HTML, link o indirizzi web.",
        save: "Salva testo",
      },
      rights: {
        label: "Dichiariamo di possedere i diritti su queste immagini.",
        hint: "Conferma questa dichiarazione prima di ogni caricamento: la conferma verrà registrata insieme alla raccolta e nel registro di controllo.",
        needed: "Verifica innanzitutto che la tua organizzazione detenga i diritti su queste immagini.",
      },
      folder: {
        title: "Carica una cartella",
        hint: "Scegli una cartella con immagini denominate in base agli slot, ad esempio emoji.smile.png o role.courses.portrait.png (PNG, WebP o JPEG, massimo 15 MB e 4.096 px). I loop vocali vanno inseriti in cartelle come speech.nod/, ciascuna con il proprio file WebM, sprite e timing.json. Tutto verrà pubblicato insieme al termine dell’operazione.",
        choose: "Seleziona la cartella",
        plan: "Immagini {pictures}, loop vocali {speech}, {skipped} saltati.",
        done: "{done}: immagini e loop vocali sono attivi.",
        nothing: "Nessun elemento di questa cartella è utilizzabile.",
        failed: "Questi elementi non sono stati utilizzati:",
        skipped: "Ignorato",
        skippedUnknown: "Nome non valido per uno slot",
        skippedTwice: "una seconda immagine per lo stesso slot",
        skippedSpeech: "un loop vocale richiede esattamente un file WebM, uno sprite e il file timing.json",
        skippedFolder: "Non è una cartella di loop vocali",
        badTiming: "Impossibile leggere il file timing.json",
        draftOpen: "Il caricamento della cartella precedente non è stato completato.",
        dropDraft: "Ignora",
      },
      slots: {
        title: "Immagini",
        summary: "{slots} slot, {speech} loop vocali, {kb} KB.",
        none: "Non ci sono ancora immagini.",
        empty: "Vuoto",
        fallsBack: "Mostra {slot}",
        neutral: "la figura neutra",
        replace: "Sostituisci",
        editAlt: "Testo alternativo",
        remove: "Rimuovi",
        confirmRemove: "Rimuovere l’immagine di {slot}? I tuoi utenti vedranno quindi {fallback}.",
        blocked: "Bloccato dalla piattaforma",
        altHint:
          "Descrivi l’immagine per chi non può vederla. {name} indica il nome della figura. Al massimo 200 caratteri, nome incluso. Usa l’inglese.",
        cancel: "Annulla",
        groups: {
          emoji: "Stati d’animo",
          pose: "Posizioni",
          role: "Aree",
          portrait: "Ritratto",
          symbol: "Simboli",
        },
      },
      speech: {
        title: "Cicli di parlato",
        hint: "Seleziona la cartella del loop: file WebM (VP9 con alfa, quadrato), sprite e file timing.json.",
        empty: "Nessuno",
        frames: "{frames} fotogrammi, {ms} ms, {size} px",
        confirmRemove: "Elimina il loop vocale {variant}?",
        blocked: "Bloccato dalla piattaforma",
      },
      remove: {
        button: "Rimuovi la tua mascotte",
        confirm:
          "Rimuovere la propria mascotte con tutte le relative immagini? I Suoi collaboratori vedranno quindi la figura predefinita della piattaforma. Questa operazione non può essere annullata.",
      },
    },
    logo: {
      title: "Logo",
      pageTitle: "Logo sulla pagina pubblica",
      hint: "JPEG, PNG o WebP, fino a 2 MB. Rende meglio un logo largo su sfondo trasparente o bianco.",
      upload: "Carica logo",
      replace: "Sostituisci logo",
      remove: "Rimuovi",
      uploading: "Caricamento…",
      saved: "Logo salvato.",
    },
    contact: {
      title: "Contatti e link",
      hint: "Tutto facoltativo. Mostrato sulla Sua pagina pubblica. Utilizzi indirizzi https: il sito web mostra solo questi.",
      website: "Sito web",
      email: "Email",
      phone: "Telefono",
      links: "Altri link",
      linkLabel: "Etichetta, ad es. LinkedIn",
      linkUrl: "Indirizzo",
      addLink: "Aggiungi link",
    },
    withdrawal: {
      title: "Conferme di recesso",
      hint: "Prima che qualcuno acquisti i Suoi contenuti digitali del corso, spunta due caselle distinte: il consenso espresso a che Lei inizi la fornitura prima della scadenza del periodo di recesso di 14 giorni, e la presa d’atto che perde il diritto di recesso non appena la fornitura inizia. L’e-mail di conferma riporta entrambe le dichiarazioni con l’ora in cui sono state rese.",
      seat: "Paese in cui ha sede la Sua organizzazione",
      seatHint:
        "Codice di due lettere, ad es. EE o DE. Se non lo inserisce, viene usato il Paese indicato nei dettagli del venditore del Suo marketplace: {country}.",
      seatHintNone: "Codice di due lettere, ad esempio EE o DE.",
      confirmations: "Chiedere entrambe le conferme prima dell’acquisto",
      required: "Obbligatorio per le organizzazioni con sede nell’UE o nel SEE, oppure senza sede indicata.",
      optional:
        "La Sua sede è al di fuori dell’UE e del SEE: decide Lei se gli acquirenti spuntano le due caselle; altrimenti spuntano la sola casella di rinuncia.",
    },
    legal: {
      title: "Testi legali",
      howTitle: "Dove vengono visualizzate e quando servono",
      notSet: "Non impostato",
      set: "Imposta",
      neededForSales: "Necessario per le vendite",
      hint: "I Suoi testi legali, collegati dove le persone si iscrivono o acquistano da Lei. Per ciascuno scelga come fornirlo: un link alla Sua pagina, una policy Termly (ID, indirizzo del visualizzatore o codice di incorporamento) oppure scriva il testo qui.",
      where:
        "Questi documenti vengono visualizzati sul profilo della vostra organizzazione sul sito web, ma solo finché la vostra pagina è pubblicata. Gli utenti registrati li trovano anche nel portale. Se formate solo il vostro personale, non dovete pubblicare nulla.",
      platform:
        "I termini di utilizzo e l’informativa sulla privacy di Academy si applicano sempre e regolano l’uso della piattaforma. I Suoi documenti riguardano invece la Sua attività: ciò che offre e vende, i fornitori di IA a cui si collega e il trattamento dei dati dei Suoi iscritti.",
      selling:
        "Vendete corsi ai consumatori? In tal caso, dovete disporre di note legali, informativa sulla privacy, condizioni di vendita e informazioni sul diritto di recesso proprie.",
      missing:
        "Se la pagina è online e i corsi sono in vendita ma mancano questi elementi, verrà visualizzato il messaggio {documents}. La pagina resterà visibile e i nuovi prezzi appariranno non appena inseriti.",
      privacyMissing:
        "Manca la Sua informativa privacy. Di conseguenza, quella visualizzata ai Suoi membri sarà solo quella della piattaforma, con l’indicazione che la Sua non è ancora disponibile. La invitiamo a inserirla qui sotto: deve spiegare come la Sua organizzazione tratta i dati personali.",
      view: "Mostra sulla tua pagina",
      kind: "Come lo fornisce",
      kinds: {
        link: "Link",
        termly: "Termly",
        text: "Scrivete qui",
      },
      placeholders: {
        link: "https://…",
        termly: "ID della politica Termly, indirizzo del visualizzatore o codice di incorporamento",
      },
      write: "Scrivere",
      preview: "Anteprima",
      markdownHint:
        "Markdown: # titoli, **grassetto**, elenchi, tabelle e link. Immagini e codice HTML non sono ammessi. Caratteri rimanenti: {count}.",
      previewEmpty: "Al momento non ci sono contenuti da visualizzare.",
      previewNote: "Il testo pubblicato mantiene questa struttura; il suo aspetto si adatta alla pagina in cui appare.",
      docs: {
        imprint: "Informazioni sul fornitore",
        privacy: "Informativa sulla privacy",
        terms: "Condizioni di partecipazione",
        sales: "Condizioni di vendita",
        withdrawal: "Informazioni sul diritto di recesso",
      },
      hints: {
        imprint: "Nome, indirizzo, e-mail, numero di registrazione e partita IVA della vostra organizzazione.",
        privacy:
          "Come trattate i dati dei vostri iscritti: le vostre finalità, i fornitori di IA a cui vi collegate, le e-mail relative alle vostre offerte, il vostro fornitore di servizi di pagamento.",
        terms: "Facoltativo: regole di partecipazione ai corsi.",
        sales: "Le condizioni di vendita dei tuoi corsi.",
        withdrawal: "Il diritto di recesso di 14 giorni per i consumatori, con il modulo tipo.",
      },
    },
    trainers: {
      title: "Formatori sulla pagina",
      hint: "Scegli quali istruttori visualizzare sulla tua pagina e in quale ordine. Puoi selezionare solo gli istruttori che hanno attivato il proprio profilo pubblico (Il mio account → Profilo → Profilo pubblico di formatore).",
      none: "Nessun formatore ha ancora attivato il profilo pubblico.",
      noneShown: "Non viene ancora mostrato nessun formatore.",
      shown: "{count, plural, one {# formatore mostrato} other {# formatori mostrati}}",
      available: "Disponibili",
      show: "Mostra",
      hide: "Nascondi",
      up: "Sposta {name} più in alto",
      down: "Sposta {name} più in basso",
      noHeadline: "Nessun titolo breve",
      photoPrivate: "foto non pubblica",
    },
  },
} satisfies Widen<typeof en>;
