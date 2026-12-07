// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/marketplace-statement";
import type { Widen } from "../../types";

export default {
  title: "Relevé de la place de marché",
  sellsThrough: "vend via la place de marché",
  terms: {
    agency: "Votre organisation est le vendeur ; la plateforme sert d’intermédiaire.",
    resale: "La plateforme vend en son propre nom et verse à votre organisation la part qui lui revient.",
    commission:
      "Commission : {percent} % du prix net plus {fixed} par vente. Une part peut être versée {days} jours après le paiement ; pour une session en direct, pas avant que celle-ci ait eu lieu.",
  },
  balance: {
    held: "Bloqué",
    available: "Disponible",
    total: "Total dû",
  },
  payoutsLater: "Les versements des parts disponibles se font comme la plateforme les a configurés.",
  noEntries: "Aucune vente via la place de marché pour l’instant.",
  kinds: {
    opening: "Solde d’ouverture",
    sale: "Vente",
    refund: "Remboursement",
    dispute: "Litige",
    dispute_won: "Litige gagné",
    adjustment: "Correction",
    payout: "Versement",
  },
  cols: {
    date: "Date",
    item: "Objet",
    gross: "Brut",
    tax: "Taxe",
    commission: "Commission",
    share: "Part",
    available: "Disponible à partir du",
  },
  sellerMissing: "Données du vendeur manquantes : {fields}.",
  selfBillingMissing: "L’autofacturation n’est pas encore acceptée.",
  negative:
    "Votre solde sur la place de marché est négatif de {amount} (remboursement ou litige survenu après un versement). Il est compensé sur vos prochains versements ; si ceux-ci ne le couvrent pas dans le délai de recouvrement de la plateforme, celle-ci vous le réclame.",
  commissionTitle: "Factures de commission",
  commissionInvoice: "Facture {number}",
  commissionIssue: "Émettre la facture",
  commissionCredit: "Avoir {number}",
  commissionIssueCredit: "Émettre l’avoir",
  commissionRunning: "mois en cours",
  commissionFrom: "peut être émise à partir du {day}",
  commissionCorrection: "Facture rectificative {number} pour {corrects}",
  commissionCorrectionPending: "Rectification de {corrects} : émise sous six heures",
  report: {
    title: "Rapport annuel des vendeurs",
    year: "Année",
    quarter: "Trimestre",
    consideration: "Versé ou crédité",
    activities: "Ventes",
    csv: "CSV",
    none: "Aucune vente sur la place de marché cette année.",
    noteOrganisation:
      "Voici le rapport de la plateforme sur vos ventes sur la place de marché. Les plateformes de l’UE peuvent être tenues de le transmettre à leur administration fiscale ; vérifiez vos propres obligations auprès de votre conseiller fiscal.",
  },
} satisfies Widen<typeof en>;
