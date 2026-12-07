// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/payout-runs";
import type { Widen } from "../../types";

export default {
  status: {
    prepared: "prêt",
    withheld: "retenu",
    released: "validé",
    paid: "payé",
    failed: "en échec",
    cancelled: "annulé",
  },
  statementNumber: "Relevé {number}",
  yourPayouts: "Versements",
} satisfies Widen<typeof en>;
