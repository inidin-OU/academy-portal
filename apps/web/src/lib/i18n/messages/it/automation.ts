// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/automation";
import type { Widen } from "../../types";

export default {
  docs: "Apri la documentazione API",
  failed: "L’azione non è riuscita. Verifichi dati, autorizzazioni e connessione.",
  secretOnce: "Questo segreto viene mostrato una sola volta. Lo conservi in modo sicuro.",
  clientId: "ID client",
  tokenUrl: "Indirizzo dei token",
  savedSecret: "Salvato in modo sicuro",
  name: "Nome",
  clients: "Accessi macchina",
  clientsInfo:
    "Indipendenti dalle persone, con autorizzazioni selezionate esplicitamente. I token di accesso durano 15 minuti; la revoca ha effetto immediato.",
  scopes: "Autorizzazioni",
  addClient: "Crea accesso macchina",
  revoke: "Revoca",
  revokeConfirm: "Revocare immediatamente questo accesso e tutti i suoi token?",
  scopeLabels: {
    people_read: "Leggere le persone",
    people_write: "Creare persone e modificare i dati di impiego",
    courses_read: "Leggere i corsi",
    enrollments_write: "Iscrivere persone ai corsi",
    training_read: "Leggere i cicli formativi",
    certificates_read: "Leggere i certificati",
    teams_read: "Leggere i team",
    teams_write: "Aggiungere e rimuovere membri dei team",
    webhooks_read: "Leggere i webhook",
    webhooks_write: "Gestire i webhook",
    classes_read: "Leggere le classi",
    classes_write: "Creare classi e impostarne i membri",
    programs_read: "Leggere i programmi",
    requirements_read: "Leggere le formazioni obbligatorie",
    requirements_write: "Assegnare formazioni obbligatorie ai team",
    live_read: "Leggere le sessioni dal vivo",
    live_write: "Iscrivere persone alle sessioni dal vivo",
    mentoring_write: "Abbinare mentori e mentee",
    "course-runs_read": "Leggere le esecuzioni della fabbrica di corsi",
    "course-runs_write": "Far scrivere corsi (entro il budget)",
    courses_write: "Trovare o creare corsi",
  },
} satisfies Widen<typeof en>;
