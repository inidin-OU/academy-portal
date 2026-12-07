// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/marketplace-statement";
import type { Widen } from "../../types";

export default {
  title: "Turuplatsi väljavõte",
  sellsThrough: "müüb turuplatsi kaudu",
  terms: {
    agency: "Teie organisatsioon on müüja; platvorm korraldab müügi.",
    resale: "Platvorm müüb oma nimel ja maksab teie organisatsioonile selle osa.",
    commission:
      "Komisjonitasu: {percent} % netohinnast pluss {fixed} iga müügi kohta. Osa saab välja maksta {days} päeva pärast makset, otsetunni puhul mitte enne otsetunni toimumist.",
  },
  balance: {
    held: "Kinni peetud",
    available: "Saadaval",
    total: "Kokku võlgnetav summa",
  },
  payoutsLater: "Kättesaadavad osad makstakse välja platvormi seadistatud korra järgi.",
  noEntries: "Turuplatsil pole veel müüke toimunud.",
  kinds: {
    opening: "Algsaldo",
    sale: "Müük",
    refund: "Tagasimakse",
    dispute: "Vaidlus",
    dispute_won: "Vaidlus võidetud",
    adjustment: "Korrigeerimine",
    payout: "Väljamakse",
  },
  cols: {
    date: "Kuupäev",
    item: "Kirjeldus",
    gross: "Bruto",
    tax: "Maks",
    commission: "Komisjonitasu",
    share: "Osa",
    available: "Saadaval alates",
  },
  sellerMissing: "Müüja andmed puuduvad endiselt: {fields}.",
  selfBillingMissing: "Isearveldamisega pole veel nõustutud.",
  negative:
    "Teie turuplatsi saldo on {amount} miinuses (tagasimakse või vaidlus pärast väljamakset). See arvatakse maha teie järgmistest väljamaksetest; kui seda ei tasuta platvormi nõuete esitamise tähtaja jooksul, nõuab platvorm selle sisse.",
  commissionTitle: "Komisjonitasu arved",
  commissionInvoice: "Arve {number}",
  commissionIssue: "Väljasta arve",
  commissionCredit: "Kreeditarve {number}",
  commissionIssueCredit: "Väljasta kreeditarve",
  commissionRunning: "kuu on veel pooleli",
  commissionFrom: "saab väljastada alates {day}",
  commissionCorrection: "Korrigeeriv arve {number} arvele {corrects}",
  commissionCorrectionPending: "Arve {corrects} korrigeerimine: väljastatakse kuue tunni jooksul",
  report: {
    title: "Müüjate aastaaruanne",
    year: "Aasta",
    quarter: "Kvartal",
    consideration: "Makstud või krediteeritud",
    activities: "Müükide arv",
    csv: "CSV",
    none: "Sel aastal turuplatsil müüke ei toimunud.",
    noteOrganisation:
      "See on platvormi aruanne teie turuplatsil toimunud müügi kohta. ELis asuvad platvormid võivad olla kohustatud selle saatma oma maksuametile; kontrollige oma kohustusi oma maksunõustaja juures.",
  },
} satisfies Widen<typeof en>;
