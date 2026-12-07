// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/logistics";
import type { Widen } from "../../types";

export default {
  truncated: "Die Übersicht ist auf 1.000 Belegungen begrenzt. Wählen Sie einen kürzeren Zeitraum.",
  enable: "Warteliste aktivieren",
  queueHint:
    "Freie Plätze werden der Reihe nach vergeben. Bei kostenlosen Terminen erfolgt die Anmeldung automatisch für alle verbleibenden Serientermine. Bei kostenpflichtigen Terminen erhalten Sie ein befristetes Buchungsangebot.",
  queueHintInternal:
    "Freie Plätze werden der Reihe nach vergeben. Die Anmeldung erfolgt automatisch für alle verbleibenden Serientermine.",
  resources: "Räume und Ausstattung",
  resourceHint:
    "Jeder Raum und jedes Ausstattungsstück ist exklusiv belegt. Wählen Sie höchstens einen Raum und begrenzen Sie die Teilnehmerzahl auf dessen Kapazität. Trainerüberschneidungen mit solchen Terminen werden ebenfalls geprüft.",
  calendar: "Belegungsübersicht",
  waitlist: "Warteliste",
  position: "Position {count}",
  offerUntil: "Buchungsangebot gültig bis {when}",
  paidHint:
    "Es erfolgt keine automatische Abbuchung. Erst mit Ihrer ausdrücklichen Buchung beginnt die Zahlung. Bereits begonnene Zahlungen bleiben bis zur Rückmeldung des Zahlungsanbieters reserviert.",
  myQueue: "Meine Wartelisten",
  leave: "Wartelistenplatz freigeben",
  join: "Auf die Warteliste setzen",
  refresh: "Aktualisieren",
  empty: "Keine Wartelisteneinträge.",
  remove: "Aus Warteliste entfernen",
  pay: "Für {price} buchen",
  open: "Termin öffnen",
  room: "Raum",
  equipment: "Ausstattung",
  saved: "Gespeichert.",
  from: "Ab Datum",
  days: "Tage",
  noBookings: "Keine Belegungen in diesem Zeitraum.",
  inventory: "Ressourcenverzeichnis",
  noResources: "Noch keine Ressourcen angelegt.",
  capacityValue: "Kapazität: {count}",
  inactive: "Inaktiv",
  edit: "Bearbeiten",
  editResource: "Ressource bearbeiten",
  newResource: "Ressource anlegen",
  name: "Name",
  kind: "Art",
  location: "Standort",
  capacity: "Kapazität (optional)",
  active: "Aktiv",
  save: "Speichern",
  reset: "Zurücksetzen",
  states: {
    waiting: "Auf der Warteliste",
    offered: "Platz zur Buchung reserviert",
    promoted: "Angemeldet",
    cancelled: "Wartelistenplatz freigegeben",
    expired: "Buchungsangebot abgelaufen",
  },
} satisfies Widen<typeof en>;
