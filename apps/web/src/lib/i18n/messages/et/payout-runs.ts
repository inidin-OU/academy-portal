// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/payout-runs";
import type { Widen } from "../../types";

export default {
  status: {
    prepared: "valmis",
    withheld: "kinni peetud",
    released: "vabastatud",
    paid: "makstud",
    failed: "ebaõnnestunud",
    cancelled: "tühistatud",
  },
  statementNumber: "Väljavõte {number}",
  yourPayouts: "Väljamaksed",
} satisfies Widen<typeof en>;
