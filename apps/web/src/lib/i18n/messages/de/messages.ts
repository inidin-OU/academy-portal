// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/messages";
import type { Widen } from "../../types";

export default {
  platform: "Plattform",
  platformTeam: "Plattform-Team",
  teamMember: "{name} (Plattform-Team)",
  withTeam: "Mit dem Team der Plattform",
  subtitlePlatform: "Nachrichten vom Team der Plattform. Antworten Sie hier.",
  readOnly: "Mit Ihrer Rolle können Sie diese Gespräche lesen; antworten können Administratoren und Support.",
  typingTeam: "{name} (Plattform-Team) schreibt …",
  seen: "Gelesen",
  report: "Melden",
  reportReason: "Was stimmt mit dieser Nachricht nicht? (optional)",
  reportSend: "Meldung senden",
  reported: "Gemeldet. Die Zuständigen Ihrer Organisation haben jetzt ein Ticket dazu.",
  reportedPlatform: "An die Administratoren der Plattform gemeldet.",
  block: "{name} blockieren",
  unblock: "Blockierung von {name} aufheben",
  blockConfirm:
    "{name} blockieren? Die Person kann dann keine Gespräche mit Ihnen beginnen, und ihre Nachrichten erscheinen nicht mehr in Ihrem Postfach.",
  blocked: "{name} ist blockiert.",
  unblocked: "{name} ist nicht mehr blockiert.",
} satisfies Widen<typeof en>;
