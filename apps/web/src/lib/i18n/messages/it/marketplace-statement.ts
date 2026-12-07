// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/marketplace-statement";
import type { Widen } from "../../types";

export default {
  title: "Estratto del marketplace",
  sellsThrough: "vende tramite il marketplace",
  terms: {
    agency: "La Sua organizzazione è il venditore; la piattaforma fa da intermediaria.",
    resale: "La piattaforma vende a proprio nome e paga alla Sua organizzazione la quota spettante.",
    commission:
      "Commissione: {percent} % del prezzo netto più {fixed} per vendita. Una quota è pagabile {days} giorni dopo il pagamento, per le sessioni dal vivo non prima della sessione.",
  },
  balance: {
    held: "Bloccato",
    available: "Disponibile",
    total: "Totale dovuto",
  },
  payoutsLater: "I pagamenti delle quote disponibili avvengono come li ha impostati la piattaforma.",
  noEntries: "Ancora nessuna vendita tramite il marketplace.",
  kinds: {
    opening: "Saldo iniziale",
    sale: "Vendita",
    refund: "Rimborso",
    dispute: "Contestazione",
    dispute_won: "Contestazione vinta",
    adjustment: "Rettifica",
    payout: "Pagamento",
  },
  cols: {
    date: "Data",
    item: "Cosa",
    gross: "Lordo",
    tax: "Imposta",
    commission: "Commissione",
    share: "Quota",
    available: "Disponibile dal",
  },
  sellerMissing: "Mancano dati del venditore: {fields}.",
  selfBillingMissing: "L’autofatturazione non è ancora accettata.",
  negative:
    "Il Suo saldo del marketplace è {amount} sotto zero (un rimborso o una contestazione dopo un pagamento). Viene compensato con i prossimi pagamenti; se non lo coprono entro i giorni di recupero della piattaforma, la piattaforma lo richiede.",
  commissionTitle: "Fatture di commissione",
  commissionInvoice: "Fattura {number}",
  commissionIssue: "Emetti la fattura",
  commissionCredit: "Nota di credito {number}",
  commissionIssueCredit: "Emetti la nota di credito",
  commissionRunning: "mese in corso",
  commissionFrom: "emettibile dal {day}",
  commissionCorrection: "Fattura di rettifica {number} per {corrects}",
  commissionCorrectionPending: "Rettifica di {corrects}: emessa entro sei ore",
  report: {
    title: "Rapporto annuale sui venditori",
    year: "Anno",
    quarter: "Trimestre",
    consideration: "Pagato o accreditato",
    activities: "Vendite",
    csv: "CSV",
    none: "Nessuna vendita sul marketplace in quest’anno.",
    noteOrganisation:
      "Questo è il rapporto della piattaforma sulle Sue vendite sul marketplace. Le piattaforme nell’UE potrebbero doverlo inviare alla propria autorità fiscale; verifichi i Suoi obblighi con il Suo consulente fiscale.",
  },
} satisfies Widen<typeof en>;
