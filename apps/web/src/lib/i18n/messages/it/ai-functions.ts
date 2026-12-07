// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/ai-functions";
import type { Widen } from "../../types";

export default {
  switches: {
    title: "Funzioni di intelligenza artificiale che valutano gli utenti",
    intro:
      "Queste funzioni di IA stimano il livello di una persona o forniscono un feedback sul suo uso della lingua. La valutazione iniziale e il feedback linguistico restano attivi finché non li disattiva qui. Le prove di apprendimento restano disattivate finché non le attiva con una conferma. Quando una funzione è disattivata, nessuno nella Sua organizzazione può utilizzarla e il portale la nasconde.",
    placement: "Valutazione iniziale",
    placementHint:
      "Stima il livello linguistico di una persona sulla base di una breve conversazione e il suo livello relativo a un obiettivo di apprendimento sulla base di un breve quiz.",
    evidence: "Prove di apprendimento",
    evidenceHint:
      "Registra i progressi di una persona durante una sessione di pratica linguistica. Quando i dati sono sufficienti, il livello nel programma di apprendimento aumenta. Viene registrato solo per chi lo attiva nel programma e non viene mai mostrato ad altri. Disattivato: le sessioni terminano con un semplice riepilogo.",
    language_feedback: "Feedback linguistico",
    language_feedbackHint:
      "Fornisce feedback sulle risposte orali agli esercizi di produzione orale, sulla pronuncia di una frase e al termine di una conversazione.",
    on: "Attivo",
    off: "Disattivato",
    note: "Gli utenti gratuiti della piattaforma che seguono i Suoi corsi utilizzano l’IA della piattaforma; queste impostazioni non si applicano a loro. Non costituisce consulenza legale: l’eventuale classificazione di una funzione come ad alto rischio ai sensi della regolamento UE sull’IA è descritta nel manuale.",
  },
  evidence: {
    title: "Attiva le prove di apprendimento",
    intro:
      "Le prove di apprendimento valutano le persone in modo automatico e nel tempo: si tratta di profilazione (art. 4, par. 4, del GDPR). Prima di attivarle, la Sua organizzazione deve documentare il motivo dell’uso, la base giuridica e la classificazione del rischio, indicando se l’AI Act le considera ad alto rischio e se è necessaria una valutazione d’impatto sulla protezione dei dati (art. 35 del GDPR). Il risultato può essere usato solo per la pratica personale dell’utente, mai per l’accesso, i voti o le decisioni relative al suo impiego. Non costituisce consulenza legale.",
    confirm:
      "Confermo che la nostra organizzazione ha documentato la finalità, la base giuridica e la classificazione del rischio delle prove di apprendimento.",
    note: "Dove è documentato",
    noteHint:
      "Ad esempio: registro delle attività di trattamento, voce n. 12; valutazione dei rischi del 3 novembre 2026. Almeno 10 caratteri. Conservato insieme all'interruttore e nel registro di audit.",
    switchOn: "Attiva",
    documented: "Documentato: {note} (confermato da {name} il {date})",
    someone: "un amministratore",
  },
  staffEstimate: {
    title: "Stime di apprendimento nella matrice delle competenze",
    intro:
      "Sulla base delle risposte ai quiz e delle esercitazioni, il modello di apprendimento stima il livello di padronanza di ciascuna persona riguardo a una determinata competenza. Gli altri vedono solo la parte che non è stata redatta o valutata dall’intelligenza artificiale: gli amministratori e il reparto Risorse Umane nella matrice delle competenze, i manager per i propri collaboratori, i formatori come media nelle analisi dei corsi e la vostra organizzazione nei propri report di esportazione. La funzione rimane attiva finché non la disattivate, ma gli altri la vedono solo dopo che un amministratore o il reparto Risorse Umane ha confermato che la vostra organizzazione non la utilizza per valutare le prestazioni del proprio personale. Ogni persona vede sempre la propria stima.",
    shown: "Visibile ad amministratori, responsabili HR, manager e formatori. Confermato da {name} il {date}.",
    unconfirmed: "Attivo ma non visibile: nessuno ha confermato lo scopo.",
    off: "Disattivato: visibile solo alla persona interessata.",
    confirm:
      "Confermo che la nostra organizzazione non utilizza la stima dell’apprendimento per valutare le prestazioni o il comportamento dei propri dipendenti, né per prendere decisioni relative al loro rapporto di lavoro (Legge UE sull’IA, Allegato III n. 4(b)). È finalizzata esclusivamente al loro apprendimento.",
    confirmHint:
      "La Sua conferma viene registrata insieme all’impostazione e nel registro di audit, con il Suo nome e l’ora.",
    show: "Conferma e visualizza",
    switchOff: "Disattiva",
    someone: "un amministratore",
    note: "Se disattivi la funzione, le stime vengono nascoste a tutti tranne che all’utente interessato; non vengono eliminate e il percorso di formazione continua a utilizzarle. Questo testo non costituisce consulenza legale.",
  },
  inform: {
    title: "Informi i Suoi dipendenti",
    picked:
      "{count, plural, other {Testo per i vostri dipendenti: # funzioni} one {Testo per i vostri dipendenti: #a funzione}}",
    intro:
      "Informi le persone prima che utilizzino funzioni di IA sul lavoro (regolamento UE sull’IA, art. 26, comma 7, ove applicabile). Il testo è tratto dalle schede di sistema del manuale ed elenca, per ogni funzione, che cosa elabora e chi lo riceve: i fornitori che ha collegato. Selezioni ciò che usa la Sua organizzazione, indichi a chi le persone possono rivolgersi, poi copi il testo e lo adatti. Questo testo non è consulenza legale.",
    include: "Funzioni incluse",
    switchedOff: "disattivato",
    contact: "A chi possono rivolgersi o comunicare la propria opposizione",
    contactPlaceholder: "ad es. il team delle Risorse Umane, hr@example.com",
    textLabel: "Testo da copiare",
    copy: "Copia il testo",
    copied: "Copiato.",
    text: {
      heading: "L’IA nella nostra piattaforma di apprendimento",
      intro: "La nostra organizzazione utilizza queste funzioni di IA nella propria piattaforma di apprendimento:",
      item: "{name}: {does} Risponde: {serves}.",
      processing: "Dati: {data}. Destinatari: {recipients}.",
      recipientsLocal: "Nessuno al di fuori della piattaforma di apprendimento; funziona su un server autonomo",
      recipientsNone: "nessun fornitore al momento: nessuno è collegato a tale servizio",
      recipientsUnknown: "i fornitori che abbiamo collegato a tale scopo",
      ownServer: "il nostro server di IA",
      processor:
        "La piattaforma è gestita per nostro conto da {company} in qualità di responsabile del trattamento. I fornitori sopra indicati trattano i dati secondo le proprie condizioni; le loro informative privacy indicano dove.",
      assesses:
        "La valutazione iniziale, le prove di apprendimento e il feedback linguistico stimano il Suo livello o commentano il Suo uso della lingua. Sono punti di partenza per la Sua pratica personale, non voti: non decidono alcun accesso, alcun voto né nulla che riguardi il Suo rapporto di lavoro. La valutazione iniziale si avvia solo quando la avvia Lei. Le prove di apprendimento vengono registrate solo se le attiva Lei stesso nell’allenatore linguistico.",
      data: "Tutto ciò che digitate o dite viene inviato al fornitore dell’IA, che elabora la risposta. L’IA può commettere errori: verificate sempre le risposte importanti.",
      contact: "Per domande o eventuali obiezioni relative a una funzione di IA: {contact}.",
      contactMissing: "[a chi rivolgersi]",
      more: "Ogni funzione è descritta nella pagina del manuale “Funzioni di IA e schede di sistema”.",
    },
    data: {
      input: "ciò che digitate o dite al sistema",
      conversation: "la conversazione",
      course_material: "brani del materiale didattico",
      companion_notes:
        "le note che il sistema conserva sul Suo percorso di apprendimento, che può visualizzare ed eliminare",
      level_goal: "il Suo livello e l’obiettivo della sessione",
      weak_topics: "gli argomenti che trovi difficili",
      voice: "la tua voce",
      speaking_tries: "I tuoi tentativi di espressione orale registrati",
      answers: "le tue risposte a quiz ed esercizi",
      documents: "i nostri documenti che puoi consultare",
      chat_messages: "i tuoi messaggi su Teams o Slack",
      brief_sources: "le indicazioni dell’autore e le fonti",
      board_slides: "la lavagna o le diapositive su cui state lavorando",
      media_input: "suggerimenti, copioni e testi da tradurre",
      open_questions: "domande rimaste in sospeso durante una sessione dal vivo",
      lab_workspace: "le email, gli appuntamenti, i contatti e i file fittizi del laboratorio con cui lavora",
    },
  },
  serves: {
    organisation: "i fornitori di IA della nostra organizzazione",
    platform: "i fornitori di IA della piattaforma",
    by_account: "i fornitori di IA della nostra organizzazione",
    local: "la piattaforma di formazione stessa, senza un fornitore di IA",
  },
  cards: {
    companion: {
      name: "Compagno di apprendimento IA",
      does: "Risponde alle domande su corsi e lezioni, aiuta a pianificare lo studio e suggerisce percorsi formativi.",
    },
    practice: {
      name: "Domande di esercitazione",
      does: "Genera domande di esercitazione mirate alle aree di miglioramento dell’utente, basate sul materiale didattico. Le risposte vengono confrontate con la soluzione memorizzata, non dall’IA.",
    },
    language_partner: {
      name: "Partner linguistico",
      does: "Si esercita nelle conversazioni in una lingua, per iscritto o a voce, e riassume ogni sessione con i nuovi vocaboli appresi.",
    },
    placement: {
      name: "Collocamento",
      does: "Valuta il livello linguistico dell’utente tramite una breve conversazione e il livello di motivazione all’apprendimento tramite un breve quiz, solo se l’utente avvia la procedura. Il risultato definisce esclusivamente il livello di esercitazione personale.",
    },
    evidence: {
      name: "Prove di apprendimento",
      does: "Registra i progressi di ogni sessione di pratica linguistica. Quando i progressi sono sufficienti, il livello nel corso aumenta. La funzione è attivabile solo su richiesta dell’utente e i dati sono visibili solo a lui.",
    },
    language_feedback: {
      name: "Feedback linguistico",
      does: "Fornisce un feedback sulle risposte orali alle attività di espressione orale, sulla pronuncia di una frase e al termine di una conversazione linguistica.",
    },
    speech: {
      name: "Input e output vocali",
      does: "Trasforma il parlato in testo per dettati e conversazioni e legge i testi ad alta voce.",
    },
    knowledge: {
      name: "Fonti di conoscenza",
      does: "Legge e organizza i documenti dell’organizzazione, evidenzia le contraddizioni e permette al compagno di apprendimento basato sull’IA di rispondere attingendo dai documenti che una persona potrebbe leggere.",
    },
    knowledge_bot: {
      name: "Bot di conoscenza in Teams e Slack",
      does: "Risponde alle domande in una chat personale su Microsoft Teams o Slack attingendo alle fonti di conoscenza dell’organizzazione.",
    },
    course_factory: {
      name: "Course Factory",
      does: "Redige bozze di kit tematici, schemi dei corsi e lezioni per gli autori e li verifica; alcune verifiche vengono effettuate da un secondo fornitore di IA. Sono le persone a decidere cosa pubblicare.",
    },
    creative_assistants: {
      name: "Assistenti per canvas e diapositive",
      does: "Suggerisce contenuti per le tele e le diapositive di Creative Space, oltre a copioni per i video di presentazione. L’utente può accettare o rifiutare i suggerimenti.",
    },
    live_tutor: {
      name: "Tutor dal vivo",
      does: "Il tutor e il relatore inviano l’audio del microfono e il contesto autorizzato del corso o delle diapositive tramite il nostro relay a OpenAI Realtime. LiveAvatar riceve solo il testo generato per animare l’avatar, non il flusso del microfono né il contesto del corso o delle diapositive; una risposta potrebbe comunque contenere informazioni personali. Il servizio utilizza l’IA dell’organizzazione per i propri membri e l’IA della piattaforma per gli studenti gratuiti. Inoltre, il modello di testo dell’organizzazione redige le risposte alle domande aperte in diretta, che vengono poi sottoposte all’approvazione del moderatore.",
    },
    media: {
      name: "Generazione di contenuti multimediali",
      does: "Crea immagini, video con avatar, narrazioni e traduzioni utilizzando gli account collegati dall’organizzazione (ad esempio HeyGen, Synthesia, FLUX, DeepL).",
    },
    workplace_agent: {
      name: "Agente del laboratorio postazione di lavoro",
      does: "Un agente di IA nelle sessioni del laboratorio postazione di lavoro che legge e scrive con strumenti le email, gli appuntamenti, i contatti e i file fittizi del laboratorio, come chiede il discente. Funziona solo in una sessione avviata dal discente, con l’IA dell’organizzazione che offre il corso. Ogni chiamata viene conservata cifrata nel registro dell’IA del progetto di laboratorio, che possono leggere il discente, gli editor del progetto e i formatori della classe; viene eliminato con il progetto.",
    },
    adaptive: {
      name: "Percorso di apprendimento adattivo",
      does: "Le stime, basate sulle risposte ai quiz, indicano il livello di padronanza di ciascuna competenza e suggeriscono gli argomenti da approfondire. Si tratta di un modello statistico, non di un modello linguistico. Se una persona non desidera essere valutata, non viene effettuata alcuna stima e quelle precedenti non vengono mostrate a nessuno.",
    },
  },
} satisfies Widen<typeof en>;
