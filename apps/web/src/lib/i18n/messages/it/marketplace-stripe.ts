// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/marketplace-stripe";
import type { Widen } from "../../types";

export default {
  title: "Pagamenti tramite Stripe",
  about:
    "La piattaforma versa la Sua quota del marketplace sul Suo account Stripe. Lo colleghi una volta tramite Stripe: Stripe verifica la Sua identità e registra il Suo conto bancario; poi effettua i versamenti sul Suo conto secondo il proprio calendario.",
  aboutAgency:
    "La Sua organizzazione vende in proprio: gli acquirenti pagano sul Suo account Stripe e la piattaforma trattiene la sua commissione. Lo colleghi una volta tramite Stripe: Stripe verifica la Sua identità e registra il Suo conto bancario; poi effettua i versamenti sul Suo conto secondo il proprio calendario.",
  ready: "pronto",
  notReady: "non ancora pronto",
  platformMissing: "La piattaforma non ha ancora collegato il suo account Stripe.",
  chargesOn: "Accetta pagamenti: sì",
  chargesOff: "Accetta pagamenti: non ancora",
  transfersOn: "Riceve i pagamenti della piattaforma: sì",
  transfersOff: "Riceve i pagamenti della piattaforma: non ancora",
  payoutsOn: "Versa sul Suo conto bancario: sì",
  payoutsOff: "Versa sul Suo conto bancario: non ancora",
  due: "Stripe ha ancora bisogno di {count} dati da Lei.",
  checked: "Verificato con Stripe il {date}",
  connect: "Collega con Stripe",
  continue: "Continua su Stripe",
  update: "Modifica i dati su Stripe",
  dashboard: "Apri la Sua dashboard Stripe",
  provider: "Pagato tramite",
  providerHint: "Se la piattaforma offre più vie, scelga come viene pagata la Sua organizzazione.",
  providerAuto: "Automaticamente (Stripe quando è pronto, altrimenti la via successiva)",
  providerNames: {
    stripe: "Stripe Connect",
    mollie: "Mollie Connect",
    mangopay: "Mangopay",
    adyen: "Adyen for Platforms",
    viva: "Viva.com",
    manual: "Manuale: rendiconti e un file di pagamento",
  },
} satisfies Widen<typeof en>;
