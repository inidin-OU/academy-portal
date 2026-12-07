// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/marketplace-stripe";
import type { Widen } from "../../types";

export default {
  title: "Versements via Stripe",
  about:
    "La plateforme verse votre part de la place de marché sur votre propre compte Stripe. Associez-le une fois via Stripe : Stripe vérifie votre identité et enregistre votre compte bancaire, puis effectue les virements vers votre banque selon son propre calendrier.",
  aboutAgency:
    "Votre organisation vend elle-même : les acheteurs paient sur votre propre compte Stripe, et la plateforme prélève sa commission au passage. Associez-le une fois via Stripe : Stripe vérifie votre identité et enregistre votre compte bancaire, puis effectue les virements vers votre banque selon son propre calendrier.",
  ready: "prêt",
  notReady: "pas encore prêt",
  platformMissing: "La plateforme n’a pas encore associé son compte Stripe.",
  chargesOn: "Accepte les paiements : oui",
  chargesOff: "Accepte les paiements : pas encore",
  transfersOn: "Reçoit les versements de la plateforme : oui",
  transfersOff: "Reçoit les versements de la plateforme : pas encore",
  payoutsOn: "Virements vers votre banque : oui",
  payoutsOff: "Virements vers votre banque : pas encore",
  due: "Stripe a encore besoin de {count} informations de votre part.",
  checked: "Vérifié auprès de Stripe le {date}",
  connect: "Associer avec Stripe",
  continue: "Continuer chez Stripe",
  update: "Modifier les informations chez Stripe",
  dashboard: "Ouvrir votre tableau de bord Stripe",
  provider: "Versé via",
  providerHint: "Si la plateforme propose plusieurs voies, choisissez comment votre organisation est payée.",
  providerAuto: "Automatiquement (Stripe dès qu’il est prêt, sinon la voie suivante)",
  providerNames: {
    stripe: "Stripe Connect",
    mollie: "Mollie Connect",
    mangopay: "Mangopay",
    adyen: "Adyen for Platforms",
    viva: "Viva.com",
    manual: "Manuel : relevés et un fichier de virement",
  },
} satisfies Widen<typeof en>;
