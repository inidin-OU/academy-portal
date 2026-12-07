// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/retention";
import type { Widen } from "../../types";

export default {
  title: "Tempi di conservazione",
  intro:
    "Definisca i tempi di conservazione della Sua organizzazione. Nulla viene eliminato automaticamente finché non conferma un’anteprima e attiva la pulizia.",
  rules: "Regole di conservazione",
  active: "Pulizia automatica attiva",
  paused: "Pulizia automatica sospesa",
  schedule:
    "Ogni giorno dopo le 03:00 nel fuso orario della piattaforma, fino a 200 voci per fonte e per esecuzione. Le altre seguono nelle esecuzioni successive. I campi vuoti indicano conservazione illimitata.",
  keep: "Senza scadenza",
  enable: "Attiva pulizia automatica",
  preview: "Anteprima",
  pause: "Sospendi ora",
  previewExpires: "Anteprima valida fino al {date}.",
  category: "Categoria",
  eligible: "Eliminabili",
  protected: "Protetti",
  hold: "Blocco",
  held: "Bloccato",
  protectionHint:
    "Sono protette le attestazioni attive o ancora necessarie, le registrazioni referenziate e le verifiche di prove in sospeso. I numeri sono stime attuali; dipendenze e blocchi vengono ricontrollati durante la pulizia.",
  confirm: "Ho verificato numeri e tempi e autorizzo la pulizia irreversibile secondo queste regole.",
  save: "Conferma e salva",
  saved: "Salvato.",
  holds: "Blocchi di pulizia",
  holdHint:
    "Proteggono una categoria intera o tutte dalla pulizia automatica e dalla relativa coda dei file. Non sostituiscono i controlli separati per eliminare account, organizzazioni o chiavi.",
  all: "Tutte le categorie",
  reason: "Motivo amministrativo o riferimento",
  addHold: "Crea blocco",
  noHolds: "Nessun blocco legale applicato finora.",
  released: "Rilasciato il {date}",
  releaseWarning: "Dopo il rilascio, le regole attive possono eliminare i dati scaduti interessati.",
  confirmRelease: "Rilascia blocco",
  cancel: "Annulla",
  release: "Esamina rilascio",
  runs: "Cronologia della pulizia",
  pendingFiles: "{count, plural, one {# eliminazione di file in attesa} other {# eliminazioni di file in attesa}}",
  runConfirm: "Esegua ora un lotto con le regole già confermate. I dati eliminabili verranno rimossi definitivamente.",
  run: "Pulisci ora",
  done: "Pulizia completata.",
  noRuns: "Nessuna pulizia eseguita.",
  date: "Data",
  liveRecordings: "Registrazioni delle sessioni in tempo reale",
  liveRecordingsHint:
    "Per quanto tempo viene conservata la registrazione di una sessione in diretta dopo il suo termine. I partecipanti ne prendono visione prima di acconsentire alla registrazione; successivamente, la registrazione viene eliminata ogni giorno dopo le 03:00 nel fuso orario della piattaforma, anche se le regole sopra indicate sono disattivate (un blocco ne garantisce la conservazione). Le sessioni già pianificate mantengono il proprio periodo di conservazione. Le registrazioni effettuate prima dell’introduzione dei periodi di conservazione non ne hanno alcuno fino a quando il loro organizzatore non ne imposta uno.",
  liveRecordingsDays: "Giorni dopo la sessione",
  liveRecordingsSave: "Periodo di conservazione",
  categories: {
    records: "Cicli di formazione chiusi",
    attemptContents: "Contenuti delle risposte ai quiz",
    recordings: "Registrazioni dal vivo non utilizzate",
    chat: "Chat dal vivo",
    externalEvidence: "Prove esterne scadute",
    usageLogs: "Registri di utilizzo e apprendimento",
  },
  hints: {
    records:
      "Giorni dalla chiusura. Restano i cicli aperti, le attestazioni datate ancora valide e l’ultimo completamento di un requisito attivo.",
    attemptContents:
      "Giorni dal tentativo. Si cancellano risposte e copie di domande terminate o scadute; restano risultati e contatori.",
    recordings:
      "Giorni dalla registrazione e fine della sessione. Usi attuali e versioni storiche dei corsi proteggono la registrazione.",
    chat: "Giorni dopo le chat dal vivo concluse. Le conversazioni con il compagno di apprendimento IA appartengono solo alla persona e sono escluse, come i messaggi diretti.",
    externalEvidence:
      "Giorni dalla creazione. Vengono rimosse solo le prove rifiutate, non superate o scadute senza un ciclo di formazione collegato.",
    usageLogs:
      "Uso IA, registri xAPI e i registri dettagliati delle iscrizioni cmi5, Tin Can e H5P concluse (il completamento resta; quelle aperte sono conservate); almeno 32 giorni per il periodo di budget corrente. Resta la traccia di audit di sicurezza immutabile.",
  },
} satisfies Widen<typeof en>;
