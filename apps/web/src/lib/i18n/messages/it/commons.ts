// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/commons";
import type { Widen } from "../../types";

export default {
  media: {
    illustrate: "Aggiungi immagini",
    working: "In corso …",
    narrateProgress: "{n, plural, one {# diapositiva con voce …} other {# diapositive con voce …}}",
    narrateDone:
      "{n, plural, =0 {Non resta nulla da leggere.} one {# diapositiva con voce.} other {# diapositive con voce.}}",
    illustrateProgress: "{n, plural, one {# immagine aggiunta …} other {# immagini aggiunte …}}",
    illustrateDone:
      "{n, plural, =0 {Nessuna nuova immagine: ogni diapositiva di titolo ne ha una o non si è trovato nulla di libero.} one {# immagine aggiunta, con attribuzione.} other {# immagini aggiunte, con attribuzione.}}",
    videosStarted:
      "{n, plural, =0 {Nessuna lezione ha note del relatore per un video.} one {# video avviato; compare nella libreria dello Studio.} other {# video avviati; compaiono nella libreria dello Studio.}}",
    provider: "Fornitore video",
    avatar: "Avatar",
  },
  runStatus: {
    queued: "In coda",
    waiting: "In attesa di approvazione",
    running: "In corso",
    done: "Completata",
    failed: "Non riuscita",
    cancelled: "Annullata",
  },
  owned: {
    features: {
      title: "Funzioni",
      hint: "Lettura ad alta voce, versione audio e altro: aggiungile con punti o denaro",
      transcript:
        "La trascrizione di tutto ciò che viene detto è inclusa in ogni funzione, senza costi. Le voci sono voci IA.",
      none: "Non hai ancora punti e al momento qui non è possibile pagare. Con un buono punti puoi comunque aggiungere funzioni: inserisci il suo codice qui sotto.",
      payMoney: "Paga invece con denaro",
      payMoneyPro: "Paga invece con denaro ({percent} % di sconto Pro)",
      orderMoney: "Aggiungi per {price}",
      orderPoints: "Aggiungi per {points} punti",
      short: "Punti insufficienti.",
      voucher: "Riscatta buono punti",
      voucherPlaceholder: "Codice del buono",
      voucherDone: "{points} punti aggiunti.",
      ordered: "Aggiunto. L’audio è in preparazione; lo vedrai qui quando sarà pronto.",
      failed: "Non è stato possibile crearlo; ti sono stati restituiti i punti o il denaro.",
      status: {
        pending: "in attesa di pagamento",
        ordered: "in preparazione",
        ready: "pronto",
        failed: "restituito",
        returned: "ritirato",
      },
    },
    title: "I miei corsi su richiesta",
    hint: "Corsi creati per Lei. Sono Suoi: per imparare e da scaricare, anche dopo la fine di Pro.",
    downloads: "Scarica",
    ai: "Creato dall’IA",
    revised: "aggiornato il {date}",
    meta: "{lessons, plural, one {# lezione} other {# lezioni}} · creato il {date}",
    organisation: "Dalla Sua organizzazione",
    shared: "Condiviso con i formatori",
    share: "Condividi con i formatori",
    shareHint: "I formatori potranno usarlo anche per altri; resta tra i Suoi corsi.",
    noDownloads: "La Sua organizzazione non consente di scaricare questo corso.",
    preparing: "Preparazione …",
    formats: {
      script_pdf: "Dispensa (PDF)",
      slides_pdf: "Diapositive (PDF)",
      quizzes_pdf: "Domande (PDF)",
      solutions_pdf: "Domande con soluzioni (PDF)",
      cards_tsv: "Flashcard (Anki)",
      archive_zip: "Tutto in Markdown (ZIP)",
      cmi5_zip: "Pacchetto cmi5",
    },
  },
  org: {
    order: {
      title: "Richiedi un corso",
      hint: "La fabbrica dei corsi della Sua organizzazione crea un corso per Lei, prima di tutto dal proprio materiale, e glielo consegna appena è pronto.",
      topic: "Argomento",
      topicPlaceholder: "ad es. Lavoro da remoto secondo le nostre regole",
      language: "Lingua",
      submit: "Richiedi corso",
      orders: "Le tue richieste",
      steps: {
        design: "Progettazione del tema",
        blocks: "Scrittura e verifica dei blocchi",
        compose: "Composizione del corso",
      },
      failed: "Non è stato possibile creare questo corso. Non Le è stato addebitato nulla.",
    },
    runs: {
      cancel: "Annulla",
      open: "Apri il corso",
    },
    settings: {
      title: "Corsi su richiesta",
      hint: "Le persone della Sua organizzazione possono richiedere un corso per sé. Viene creato con l’IA della Sua organizzazione, innanzitutto dai Suoi documenti; ciò che trova resta nella Sua organizzazione.",
      requests: "Il personale può richiedere corsi",
      requestsHint: "Li richiedono in «I miei corsi».",
      costCap: "Budget per corso (€)",
      hardCap: "Limite massimo per corso (€)",
      capsHint:
        "Fino al budget un corso viene creato senza chiedere; fino al limite massimo prosegue e viene contrassegnato; poi attende la Sua approvazione qui sotto.",
      downloads: "I corsi possono essere scaricati",
      downloadsHint: "Dispensa, diapositive, domande, flashcard e cmi5. I formatori possono cambiarlo per ogni corso.",
      limit: "Limite per persona e mese",
      limitHint:
        "Quanti corsi una persona può richiedere al mese, tramite il compagno o direttamente. Quelli non riusciti o annullati non contano.",
      perMonth: "Corsi per persona e mese",
      save: "Salva",
      saved: "Salvato.",
    },
    studio: {
      title: "Studio dei corsi",
      intro:
        "La fabbrica dei corsi della Sua organizzazione: faccia creare un corso per i Suoi team oppure costruisca un tema passo dopo passo. I corsi arrivano come bozze sotto Corsi, da verificare e pubblicare.",
      form: {
        title: "Nuovo corso",
        hint: "La fabbrica prende il tema adatto della Sua organizzazione o ne crea uno, scrive e verifica ciò che manca con l’IA della Sua organizzazione, entro i limiti per corso, e lascia una bozza di corso.",
        goal: "Obiettivo",
        start: "Avvia",
      },
      tabs: {
        topics: "Argomenti",
        orders: "Ordini dei corsi",
        ordersRunning: "Ordini di corsi ({count} in corso)",
      },
      noOrders: "Non hai ancora ordinato alcun corso.",
    },
    downloads: {
      title: "Download",
      hint: "Se le persone per cui è stato creato questo corso possono scaricarlo.",
      org: "Come impostato dall’organizzazione ({state})",
      stateOn: "consentito",
      stateOff: "non consentito",
      on: "Consentito",
      off: "Non consentito",
    },
  },
  runs: {
    course: {
      courseTitle: "Titolo del corso",
      level: "Livello",
      levels: {
        beginner: "Base",
        intermediate: "Intermedio",
        advanced: "Esperto",
      },
      size: "Durata",
      sizes: {
        short: "Breve – circa 2 moduli da 2 lezioni",
        medium: "Media – circa 4 moduli da 3 lezioni",
        long: "Lunga – circa 6 moduli da 4 lezioni",
      },
    },
  },
} satisfies Widen<typeof en>;
