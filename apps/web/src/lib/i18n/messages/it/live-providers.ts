// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/live-providers";
import type { Widen } from "../../types";

export default {
  title: "Approvazione dei fornitori di sessioni live",
  intro:
    "In modalità live il fornitore ascolta l’utente mentre parla. La connessione passa attraverso i nostri server, quindi il fornitore non vede l’indirizzo IP dell’utente. La modalità live con l’account del fornitore della vostra organizzazione è abilitata solo dopo che avete indicato qui la base giuridica, l’accordo sul trattamento dei dati e la base per il trasferimento. Fino ad allora rimane disattivata per i vostri utenti.",
  platformNote:
    "Le modalità live sull’IA della piattaforma (destinate agli studenti della piattaforma stessa) sono approvate dal team della piattaforma.",
  modes: {
    live_conversation: "Conversazione in tempo reale",
    live_transcription: "Riconoscimento in tempo reale",
    live_tutor: "Tutor in tempo reale",
    presenter: "Presentatore",
  },
  modeHints: {
    live_conversation:
      'Funzionalità "da voce a voce" nel compagno virtuale e nel trainer linguistico (Realtime di OpenAI).',
    live_transcription: "Il testo appare mentre l’utente parla in modalità conversazione (Mistral).",
    live_tutor:
      "L’avatar che parla durante un corso. LiveAvatar mostra solo l’avatar e non ascolta nessuno; la voce che ascolta e risponde è quella della conversazione in tempo reale (Realtime di OpenAI), che richiede una propria voce in capitolo.",
    presenter:
      "L’avatar che tiene una presentazione. LiveAvatar mostra solo l’avatar e non ascolta nessuno; la voce che ascolta e risponde è quella della conversazione in tempo reale (Realtime di OpenAI), che richiede una propria voce in capitolo.",
  },
  providers: {
    openai: "OpenAI",
    mistral: "Mistral",
    liveavatar: "LiveAvatar (HeyGen)",
  },
  approved: "Approvato",
  blocked: "Chiusa",
  reviewDue: "Revisione in sospeso",
  record: "Aggiungi voce",
  edit: "Modifica",
  remove: "Rimuovi",
  removeConfirm: "Rimuovere questa voce? La modalità live viene immediatamente disattivata per i Suoi collaboratori.",
  cancel: "Annulla",
  save: "Salva",
  saving: "Salvataggio in corso…",
  saved: "Salvato. La modalità live è attiva.",
  removed: "Rimosso. La modalità live è disattivata.",
  legalBasis: "Base giuridica",
  legalBasisHint:
    "Esempi: art. 6, par. 1, lett. b) del GDPR per la conversazione in diretta avviata dall’utente; la vostra base giuridica per il vostro personale.",
  dpaReference: "Accordo sul trattamento dei dati",
  dpaReferenceHint: "Nome, data e luogo di deposito.",
  transferBasis: "Trasferimento al di fuori dell’UE/SEE",
  transferBases: {
    eu_only: "Nessuna: trattamento esclusivamente nell’UE/SEE",
    adequacy: "Decisione di adeguatezza (es. Quadro UE-USA sulla protezione dei dati)",
    scc: "Clausole contrattuali tipo (art. 46)",
    other: "Altre garanzie (art. 46)",
  },
  transferDetails: "Entità e prodotto interessati",
  transferDetailsHint:
    "Indicare la società destinataria dei dati e il servizio coperto dalla base giuridica (ad esempio, l’ente certificato nell’elenco DPF); per l’UE, specificare anche il luogo del trattamento.",
  dataFlows: "Flussi di dati",
  dataFlowsHint:
    "Cosa viene trasmesso al fornitore (audio, trascrizione), per quanto tempo viene conservato, se viene utilizzato per la formazione.",
  reviewOn: "Revisione il (facoltativo)",
  recordedBy: "Registrato da {name} su {date}",
  recordedOn: "Registrato su {date}",
  updatedBy: "Ultima modifica effettuata da {name} il {date}",
  updatedOn: "Ultima modifica il {date}",
  reviewOnValue: "Revisione su {date}",
  closed: {
    live_conversation: "La conversazione in diretta non è ancora disponibile. La conversazione procede a turni.",
    live_transcription: "Il riconoscimento in tempo reale non è ancora disponibile.",
    live_tutor: "Il tutor in diretta non è ancora disponibile.",
    presenter: "Il relatore non è ancora disponibile.",
  },
  recordInPortal: "Registra l'approvazione in Gestisci → Integrazioni → IA.",
  recordInConsole:
    "La voce relativa alla piattaforma viene registrata nella console di amministrazione (IA → Fornitori in diretta).",
} satisfies Widen<typeof en>;
