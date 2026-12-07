// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/payout-runs";
import type { Widen } from "../../types";

export default {
  status: {
    prepared: "bereit",
    withheld: "zurückgehalten",
    released: "freigegeben",
    paid: "ausgezahlt",
    failed: "fehlgeschlagen",
    cancelled: "abgebrochen",
  },
  statementNumber: "Abrechnung {number}",
  yourPayouts: "Auszahlungen",
} satisfies Widen<typeof en>;
