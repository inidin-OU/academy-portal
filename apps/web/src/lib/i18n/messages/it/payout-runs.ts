// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/payout-runs";
import type { Widen } from "../../types";

export default {
  status: {
    prepared: "pronto",
    withheld: "trattenuto",
    released: "sbloccato",
    paid: "pagato",
    failed: "non riuscito",
    cancelled: "annullato",
  },
  statementNumber: "Estratto {number}",
  yourPayouts: "Pagamenti",
} satisfies Widen<typeof en>;
