// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/payout-runs";
import type { Widen } from "../../types";

export default {
  status: {
    prepared: "listo",
    withheld: "retenido",
    released: "liberado",
    paid: "pagado",
    failed: "fallido",
    cancelled: "cancelado",
  },
  statementNumber: "Liquidación {number}",
  yourPayouts: "Pagos",
} satisfies Widen<typeof en>;
