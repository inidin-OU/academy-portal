// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/klarna";
import type { Widen } from "../../types";

export default {
  onPage: "Vous pouvez également payer avec Klarna sur la page de paiement.",
  choose: "Ou payer avec Klarna",
  hint: "Klarna a besoin de votre nom et de votre adresse de facturation. Nous transmettons ces informations au prestataire de paiement pour cette transaction et ne les conservons pas.",
  givenName: "Prénom",
  familyName: "Nom",
  street: "Rue et numéro",
  street2: "Ligne 2 de l'adresse",
  postalCode: "Code postal",
  city: "Ville",
  country: "Pays (2 lettres, ex. DE)",
  pay: "Commander avec obligation de paiement (avec Klarna)",
  cancel: "Annuler",
} satisfies Widen<typeof en>;
