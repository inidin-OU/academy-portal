// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/launch";
import type { Widen } from "../../types";

export default {
  openingCourse: "Apertura del corso…",
  openingActivity: "Apertura dell’attività…",
  courseFailed: "Impossibile aprire il corso",
  activityFailed: "Impossibile aprire l’attività",
  incomplete: "Questo link è incompleto o scaduto. Apra di nuovo l’attività dalla Sua piattaforma di apprendimento.",
  deepLinkTitle: "Aggiunga un corso alla Sua piattaforma di apprendimento",
  loadingCourses: "Caricamento dei corsi…",
  noCourses: "Non ci sono ancora corsi pubblicati.",
  addCourse: "Aggiungi",
  adding: "Aggiunta…",
  fromLms: "Ha aperto questa pagina dalla Sua piattaforma di apprendimento.",
  exit: "Fatto – torna indietro",
  exiting: "Ritorno in corso…",
  lmsNotHere: "Questa parte non è disponibile quando apre il corso dalla Sua piattaforma di apprendimento.",
  lmsStartAgain: "Apra di nuovo il corso dalla Sua piattaforma di apprendimento.",
  lmsConfirmTitle: "È Lei?",
  lmsConfirmHint:
    "Questa piattaforma di apprendimento è collegata a un account Academy. Abbiamo inviato una richiesta al titolare: appena conferma nell'Academy, il corso si apre con i suoi progressi. Senza risposta si apre come ospite tra cinque minuti.",
  lmsLinkHint:
    "Ha un account Academy? Colleghi questa piattaforma di apprendimento: ottenga qui un codice e lo inserisca nell'Academy in Il mio account → Sicurezza → Piattaforme di apprendimento.",
  lmsLinkButton: "Ottieni un codice di collegamento",
  lmsLinkCode: "Il Suo codice (valido 15 minuti):",
} satisfies Widen<typeof en>;
