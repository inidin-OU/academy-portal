// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/logistics";
import type { Widen } from "../../types";

export default {
  truncated: "La vista è limitata a 1.000 prenotazioni. Scelga un periodo più breve.",
  enable: "Attiva lista d’attesa",
  queueHint:
    "I posti vengono assegnati nell’ordine della lista d’attesa. Per gli eventi gratuiti l’iscrizione a tutte le date rimanenti della serie avviene automaticamente. Per gli eventi a pagamento riceve un’offerta di prenotazione con scadenza.",
  queueHintInternal:
    "I posti vengono assegnati nell’ordine della lista d’attesa. L’iscrizione a tutte le date rimanenti della serie avviene automaticamente.",
  resources: "Sale e attrezzature",
  resourceHint:
    "Ogni sala o attrezzatura è prenotata in esclusiva. Scelga al massimo una sala e limiti i partecipanti alla sua capienza. Vengono controllate anche le sovrapposizioni dei formatori relative a questi eventi.",
  calendar: "Calendario prenotazioni",
  waitlist: "Lista d’attesa",
  position: "Posizione {count}",
  offerUntil: "Offerta di prenotazione valida fino al {when}",
  paidHint:
    "Nessun addebito automatico. Il pagamento inizia solo quando prenota esplicitamente. I pagamenti già avviati mantengono la prenotazione fino alla risposta del fornitore di pagamenti.",
  myQueue: "Le mie liste d’attesa",
  leave: "Libera il posto in attesa",
  join: "Iscriviti alla lista d’attesa",
  refresh: "Aggiorna",
  empty: "Nessuna iscrizione in attesa.",
  remove: "Rimuovi dalla lista d’attesa",
  pay: "Prenota per {price}",
  open: "Apri evento",
  room: "Sala",
  equipment: "Attrezzatura",
  saved: "Salvato.",
  from: "Dalla data",
  days: "Giorni",
  noBookings: "Nessuna prenotazione nel periodo.",
  inventory: "Inventario risorse",
  noResources: "Ancora nessuna risorsa.",
  capacityValue: "Capienza: {count}",
  inactive: "Inattiva",
  edit: "Modifica",
  editResource: "Modifica risorsa",
  newResource: "Crea risorsa",
  name: "Nome",
  kind: "Tipo",
  location: "Luogo",
  capacity: "Capienza (facoltativa)",
  active: "Attiva",
  save: "Salva",
  reset: "Reimposta",
  states: {
    waiting: "In lista d’attesa",
    offered: "Posto riservato per la prenotazione",
    promoted: "Iscritto",
    cancelled: "Posto in lista d’attesa liberato",
    expired: "Offerta di prenotazione scaduta",
  },
} satisfies Widen<typeof en>;
