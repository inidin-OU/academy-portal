// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/ownProviders";
import type { Widen } from "../../types";

export default {
  title: "Fournisseur pour votre propre compte",
  hint: "Les nouveaux achats sont réglés via ce prestataire. Les packs de cours et les abonnements nécessitent Stripe ou Mollie ; le paiement sur facture nécessite Stripe.",
  saved: "Fournisseur enregistré.",
  choose: "Choisissez un prestataire",
  providers: {
    stripe: "Stripe",
    mollie: "Mollie",
    viva: "Viva",
    adyen: "Adyen",
  },
  tax: {
    title: "Taux d’imposition pour vos factures",
    about:
      "Academy émet les factures de vos ventes en votre nom. Ces taux s’appliquent à celles-ci, en fonction du pays de l’acheteur et du type de vente ; * désigne tout autre cas. Les prix s’entendent TTC : la taxe correspond à la part du prix correspondant au taux. Si vous ne disposez pas de vos propres taux, ce sont ceux de la plateforme qui s’appliquent.",
    none: "Si vous n’avez défini aucun taux, ce sont ceux de la plateforme qui s’appliquent.",
    country: "Pays",
    kind: "Type",
    kinds: {
      any: "Tout",
      course: "Cours",
      live: "Séances en direct",
      mentoring: "Accompagnement",
    },
    rate: "Taux (%)",
    note: "Remarque sur la facture",
    add: "Ajouter un taux",
    remove: "Supprimer",
    save: "Enregistrer les taux",
    saved: "Taux d'imposition enregistrés.",
  },
} satisfies Widen<typeof en>;
