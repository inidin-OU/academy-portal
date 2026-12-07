// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/messages";
import type { Widen } from "../../types";

export default {
  platform: "Platvorm",
  platformTeam: "Platvormi meeskond",
  teamMember: "{name} (platvormi meeskond)",
  withTeam: "Koos platvormi meeskonnaga",
  subtitlePlatform: "Sõnumid platvormi meeskonnalt. Vastake neile siin.",
  readOnly: "Teie roll võimaldab neid vestlusi lugeda; vastavad administraatorid ja tugi.",
  typingTeam: "{name} (platvormi meeskond) kirjutab…",
  seen: "Loetud",
  report: "Teata",
  reportReason: "Mis on selles sõnumis valesti? (valikuline)",
  reportSend: "Saada teade",
  reported: "Teatatud. Teie organisatsiooni eest vastutajatel on selle kohta nüüd tugipäring.",
  reportedPlatform: "Teatatud platvormi administraatoritele.",
  block: "Blokeeri {name}",
  unblock: "Eemalda blokeering: {name}",
  blockConfirm:
    "Kas blokeerida {name}? See inimene ei saa teiega vestlusi alustada ja tema sõnumid ei jõua teie postkasti.",
  blocked: "{name} on blokeeritud.",
  unblocked: "{name} ei ole enam blokeeritud.",
} satisfies Widen<typeof en>;
