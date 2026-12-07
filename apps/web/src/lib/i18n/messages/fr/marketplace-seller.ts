// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/marketplace-seller";
import type { Widen } from "../../types";

export default {
  title: "Données du vendeur",
  complete: "complètes",
  incomplete: "incomplètes",
  about:
    "Les informations dont la plateforme a besoin de la part de votre organisation pour les relevés, les versements et son rapport annuel sur les vendeurs. Le numéro fiscal et l’IBAN sont enregistrés chiffrés ; seuls leurs derniers caractères sont affichés.",
  missing:
    "Il manque encore pour les versements : {fields}. Les versements sont suspendus jusqu’à ce que ces données soient complètes.",
  fields: {
    legal_name: "raison sociale",
    address: "adresse",
    country: "pays",
    tax_number: "numéro fiscal",
    vat_number: "numéro de TVA",
    registration_number: "numéro d’immatriculation",
    iban: "IBAN",
  },
  labels: {
    legalName: "Raison sociale",
    addressLine1: "Adresse",
    addressLine2: "Adresse (deuxième ligne)",
    postalCode: "Code postal",
    city: "Ville",
    country: "Pays (deux lettres, p. ex. EE)",
    vatNumber: "Numéro de TVA",
    registrationNumber: "Numéro d’immatriculation",
    taxNumber: "Numéro fiscal",
    iban: "IBAN",
    vatNote: "Votre situation de TVA, pour les relevés",
  },
  stored: "Enregistré : {hint}. Saisissez-en un nouveau pour le remplacer.",
  vatNoteHint:
    "Dans vos propres mots, p. ex. si vous facturez la TVA et selon quelle règle. Ce texte figure sur les relevés.",
  save: "Enregistrer les données du vendeur",
  edit: "Modifier les données du vendeur",
  saved: "Données du vendeur enregistrées.",
  selfBillingTitle: "Autofacturation",
  selfBillingAbout:
    "La plateforme établit elle-même la facture pour le compte de votre organisation : vous recevez un relevé au lieu d’émettre une facture. Il faut pour cela votre accord ; sa forme est fixée par le droit qui vous est applicable.",
  agree: "Nous acceptons l’autofacturation",
  agreed: "Accord enregistré.",
  agreedBy: "Accepté par {name} le {date}",
  withdraw: "Retirer l’accord",
  withdrawn: "Accord retiré.",
  chargesVat: "Nous facturons la TVA sur nos ventes",
  chargesVatHint:
    "Désactivé : les factures qu’Academy émet en votre nom ne comportent pas de TVA ; expliquez pourquoi dans votre situation de TVA ci-dessous.",
} satisfies Widen<typeof en>;
