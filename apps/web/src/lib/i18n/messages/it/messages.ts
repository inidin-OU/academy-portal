// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/messages";
import type { Widen } from "../../types";

export default {
  platform: "Piattaforma",
  platformTeam: "Team della piattaforma",
  teamMember: "{name} (team della piattaforma)",
  withTeam: "Con il team della piattaforma",
  subtitlePlatform: "Messaggi dal team della piattaforma. Risponda qui.",
  readOnly: "Il Suo ruolo può leggere queste conversazioni; rispondono amministratori e supporto.",
  typingTeam: "{name} (team della piattaforma) sta scrivendo…",
  seen: "Letto",
  report: "Segnala",
  reportReason: "Cosa non va in questo messaggio? (facoltativo)",
  reportSend: "Invia segnalazione",
  reported: "Segnalato. I responsabili della Sua organizzazione hanno ora un ticket al riguardo.",
  reportedPlatform: "Segnalato agli amministratori della piattaforma.",
  block: "Blocca {name}",
  unblock: "Sblocca {name}",
  blockConfirm:
    "Bloccare {name}? Non potrà avviare conversazioni con Lei e i suoi messaggi non compariranno tra i Suoi messaggi.",
  blocked: "{name} è bloccato.",
  unblocked: "{name} non è più bloccato.",
} satisfies Widen<typeof en>;
