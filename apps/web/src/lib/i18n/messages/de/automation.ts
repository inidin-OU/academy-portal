// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/automation";
import type { Widen } from "../../types";

export default {
  docs: "API-Dokumentation öffnen",
  failed: "Die Aktion ist fehlgeschlagen. Prüfen Sie Eingaben, Berechtigungen und Verbindung.",
  secretOnce: "Dieses Geheimnis wird nur einmal angezeigt. Bewahren Sie es sicher auf.",
  clientId: "Client-ID",
  tokenUrl: "Token-Adresse",
  savedSecret: "Sicher gespeichert",
  name: "Name",
  clients: "Maschinenzugänge",
  clientsInfo:
    "Unabhängig von Personen, mit ausdrücklich ausgewählten Berechtigungen. Zugriffstokens gelten 15 Minuten; ein Widerruf wirkt sofort.",
  scopes: "Berechtigungen",
  addClient: "Maschinenzugang anlegen",
  revoke: "Widerrufen",
  revokeConfirm: "Diesen Maschinenzugang und alle zugehörigen Tokens sofort widerrufen?",
  scopeLabels: {
    people_read: "Personen lesen",
    people_write: "Personen anlegen und Beschäftigungsfelder ändern",
    courses_read: "Kurse lesen",
    enrollments_write: "Personen in Kurse einschreiben",
    training_read: "Schulungsrunden lesen",
    certificates_read: "Zertifikate lesen",
    teams_read: "Teams lesen",
    teams_write: "Teammitglieder hinzufügen und entfernen",
    webhooks_read: "Webhooks lesen",
    webhooks_write: "Webhooks verwalten",
    classes_read: "Klassen lesen",
    classes_write: "Klassen anlegen und Mitglieder setzen",
    programs_read: "Programme lesen",
    requirements_read: "Pflichtschulungen lesen",
    requirements_write: "Teams Pflichtschulungen zuweisen",
    live_read: "Live-Termine lesen",
    live_write: "Personen für Live-Termine anmelden",
    mentoring_write: "Mentoren und Mentees zusammenbringen",
    "course-runs_read": "Kursfabrik-Läufe lesen",
    "course-runs_write": "Kurse schreiben lassen (im Budget)",
    courses_write: "Kurse suchen oder anlegen",
  },
} satisfies Widen<typeof en>;
