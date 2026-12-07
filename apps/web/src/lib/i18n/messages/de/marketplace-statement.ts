// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/marketplace-statement";
import type { Widen } from "../../types";

export default {
  title: "Marktplatz-Abrechnung",
  sellsThrough: "verkauft über den Marktplatz",
  terms: {
    agency: "Ihre Organisation ist Verkäufer; die Plattform vermittelt den Verkauf.",
    resale: "Die Plattform verkauft im eigenen Namen und zahlt Ihrer Organisation ihren Anteil.",
    commission:
      "Provision: {percent} % vom Nettopreis plus {fixed} pro Verkauf. Ein Anteil ist {days} Tage nach der Zahlung auszahlbar, bei Live-Terminen nicht vor dem Termin.",
  },
  balance: {
    held: "Gesperrt",
    available: "Auszahlbar",
    total: "Gesamt geschuldet",
  },
  payoutsLater: "Auszahlungen verfügbarer Anteile laufen so, wie die Plattform sie eingerichtet hat.",
  noEntries: "Noch keine Verkäufe über den Marktplatz.",
  kinds: {
    opening: "Anfangssaldo",
    sale: "Verkauf",
    refund: "Erstattung",
    dispute: "Streitfall",
    dispute_won: "Streitfall gewonnen",
    adjustment: "Korrektur",
    payout: "Auszahlung",
  },
  cols: {
    date: "Datum",
    item: "Was",
    gross: "Brutto",
    tax: "Steuer",
    commission: "Provision",
    share: "Anteil",
    available: "Auszahlbar ab",
  },
  sellerMissing: "Verkäuferdaten fehlen noch: {fields}.",
  selfBillingMissing: "Dem Gutschriftverfahren wurde noch nicht zugestimmt.",
  negative:
    "Ihr Marktplatz-Guthaben liegt {amount} unter null (eine Erstattung oder ein Streitfall nach einer Auszahlung). Es wird mit Ihren nächsten Auszahlungen verrechnet; gleichen diese es innerhalb der Frist der Plattform nicht aus, fordert die Plattform den Betrag ein.",
  commissionTitle: "Provisionsrechnungen",
  commissionInvoice: "Rechnung {number}",
  commissionIssue: "Rechnung ausstellen",
  commissionCredit: "Gutschrift {number}",
  commissionIssueCredit: "Gutschrift ausstellen",
  commissionRunning: "Monat läuft noch",
  commissionFrom: "ausstellbar ab {day}",
  commissionCorrection: "Korrekturrechnung {number} zu {corrects}",
  commissionCorrectionPending: "Korrektur zu {corrects}: wird binnen sechs Stunden ausgestellt",
  report: {
    title: "Jährlicher Verkäuferbericht",
    year: "Jahr",
    quarter: "Quartal",
    consideration: "Ausgezahlt oder gutgeschrieben",
    activities: "Verkäufe",
    csv: "CSV",
    none: "Keine Marktplatzverkäufe in diesem Jahr.",
    noteOrganisation:
      "Das ist der Bericht der Plattform über Ihre Marktplatzverkäufe. Plattformen in der EU müssen ihn unter Umständen an ihre Steuerbehörde senden; Ihre eigenen Pflichten klären Sie mit Ihrer Steuerberatung.",
  },
} satisfies Widen<typeof en>;
