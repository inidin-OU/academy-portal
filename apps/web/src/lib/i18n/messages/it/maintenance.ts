// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/maintenance";
import type { Widen } from "../../types";

export default {
  title: "L’Academy è in manutenzione",
  body: "Stiamo lavorando all’Academy. Non è possibile accedere finché non avremo terminato; tutti gli utenti sono stati disconnessi all’inizio della manutenzione.",
  until: "Prevista fino alle {time}.",
  overrun:
    "L’intervento sta richiedendo più tempo del previsto. Stiamo lavorando per risolvere e riapriremo l’Academy non appena tutto funzionerà correttamente.",
  checking: "Questa pagina controlla ogni minuto se l’Academy è di nuovo disponibile.",
  back: "L’Academy è di nuovo disponibile.",
  signIn: "Accedi",
  noteLabel: "Dal team dell’Academy",
  banner:
    "Manutenzione programmata: da {from} fino a circa {until} l’Academy non sarà disponibile e tutti gli utenti verranno disconnessi al momento dell’inizio.",
  hide: "Nascondi",
  warning:
    "La manutenzione inizierà tra {minutes} minuti, alle {time}. Salvi il Suo lavoro: ciò che non sarà salvato andrà perso. Le nuove edizioni dei corsi, le sessioni di laboratorio e le sessioni live riprenderanno al termine della manutenzione.",
  understood: "Ricevuto",
  dialog:
    "Tra 15 minuti, alle {time}, inizierà la manutenzione e la vostra sessione verrà chiusa. Tutto ciò che non sarà stato salvato a quel momento andrà perso. Salvate subito il vostro lavoro oppure chiudete la sessione ora.",
  signOutNow: "Esci ora",
  countdown: "La manutenzione inizierà tra {left}: verrà disconnesso. Salvi subito il suo lavoro.",
} satisfies Widen<typeof en>;
