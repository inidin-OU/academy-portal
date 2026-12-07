// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/voice";
import type { Widen } from "../../types";

export default {
  dictate: "Detta",
  stop: "Ferma e usa quanto detto",
  working: "Riconoscimento vocale…",
  listening: "In ascolto…",
  dismiss: "Chiudi",
  readAloud: "Leggi ad alta voce",
  stopReading: "Interrompi lettura",
  readFailed: "Non è stato possibile leggerlo ad alta voce. Riprovi.",
  speechLimit: {
    self: "Gli assistenti parlano {language} con Lei solo se OpenAI o Azure leggono ad alta voce le loro risposte. Se nessuno dei due è configurato, Le parlano in inglese.",
    person:
      "Gli assistenti parlano {language} con questa persona solo se tra i fornitori di IA della Sua organizzazione c’è OpenAI o Azure per la voce. Altrimenti le parlano in inglese.",
    people:
      "Gli assistenti parlano {language} solo se tra i fornitori di IA della Sua organizzazione c’è OpenAI o Azure per la voce. Altrimenti parlano in inglese con queste persone.",
    setup: "Apri i fornitori di IA",
  },
  errors: {
    minutes: "I minuti per parlare con l’IA sono esauriti per oggi.",
    denied: "Il microfono non è consentito. Lo consenta nelle impostazioni del browser per questo sito.",
    noMic: "Nessun microfono trovato.",
    unsupported: "Questo browser non può registrare dal microfono.",
    nothingHeard: "Non si è sentito nulla. Parli dopo aver toccato il microfono.",
    notUnderstood: "Non è stato possibile capirLa. Riprovi.",
    failed: "Il riconoscimento vocale non risponde in questo momento. Riprovi.",
    limit: "Le richieste all’IA di oggi sono esaurite, oppure ha dettato molto in poco tempo. Riprovi più tardi.",
    unavailable: "Per Lei non è più configurato alcun riconoscimento vocale.",
  },
  settings: {
    minutes: "Parlato oggi con l’IA: {used} di {limit} minuti.",
    minutesUnlimited: "Parlato oggi con l’IA: {used} minuti.",
    title: "Dettatura",
    available:
      "I campi di input dell’IA hanno un pulsante del microfono: lo tocchi, parli e ciò che ha detto compare come testo. La registrazione non viene conservata.",
    aiNotOffered: "La Sua organizzazione non Le offre l’IA, quindi non c’è nemmeno la dettatura.",
    noRecognition:
      "La Sua organizzazione non ha ancora configurato il riconoscimento vocale, pertanto la funzione di dettatura non è ancora disponibile. Gli amministratori possono configurarla in Gestire → Integrazioni → IA.",
    noRecognitionPlatform:
      "La piattaforma non ha ancora configurato il riconoscimento vocale, quindi non c’è dettatura.",
    autoSend: "Invia subito dopo la dettatura",
    autoSendHint: "Altrimenti il testo compare prima nel campo e lo invia Lei. Vale su questo dispositivo.",
  },
  notice: {
    title: "Prima di parlare",
    what: "Ciò che dice nel microfono viene inviato a {providers}, che lo trasforma in testo o Le risponde.",
    whoseOrganisation: "La Sua organizzazione ha scelto questo fornitore.",
    whosePlatform: "La piattaforma ha scelto questo fornitore.",
    live: "Una conversazione dal vivo passa dai nostri server: il fornitore La sente, ma non vede il Suo indirizzo IP. Alcuni fornitori operano al di fuori dell’UE, ad esempio negli Stati Uniti.",
    kept: "Il portale non conserva la Sua registrazione. Solo nei corsi di lingua può scegliere di conservare i Suoi tentativi di pronuncia per 30 giorni. La preghiamo di non dire nulla che non scriverebbe.",
    avatar:
      "L’avatar dal vivo è gestito da {providers} (USA). Tutto passa dai nostri server, quindi nessun fornitore vede il Suo indirizzo IP. LiveAvatar mostra solo l’avatar e non La sente; la Sua voce va a OpenAI, che la trasforma in testo e risponde.",
    ownServer: "un server vocale proprio",
    continue: "Continua",
    privacy: "Informativa sulla privacy",
    who: "Chi La ascolta: {providers}.",
    showAgain: "Visualizza l’informativa",
  },
  recognition: {
    organisation: "Riconoscimento vocale della tua organizzazione",
    platform: "Riconoscimento vocale della piattaforma",
  },
  admin: {
    minutes: "Minuti per persona al giorno in modalità conversazione",
    minutesHint: "Per quanto tempo ogni persona può parlare con l’IA ogni giorno. Vuoto: nessun limite.",
    saved: "Salvato.",
  },
  conversation: {
    title: "Conversazione",
    start: "Parla con il compagno",
    stop: "Termina la conversazione",
    runningIn: "Conversazione in corso: {area}",
    back: "Torna",
    running: "È in corso una conversazione",
    listening: "In ascolto …",
    thinking: "Sta pensando …",
    speaking: "Sta parlando … (per interromperlo basta parlare)",
    ended: "La conversazione è terminata.",
    endedQuiet: "La conversazione si è conclusa perché per un po’ nessuno ha parlato. Tocchi le cuffie per continuare.",
    stillThere: "È ancora lì? Riprenda a parlare quando vuole.",
    voiceOff: "La risposta continua solo per iscritto.",
    minutesLeft: "ancora {left} min oggi",
    agent: "Parla in tempo reale",
    turns: "Parla a turni",
    live: "In tempo reale",
    liveFailed: "La conversazione in tempo reale non ha funzionato; continua a turni.",
    agentHint: "In tempo reale: il modello ascolta e parla da sé; non consulta i contenuti del corso a ogni domanda.",
  },
} satisfies Widen<typeof en>;
