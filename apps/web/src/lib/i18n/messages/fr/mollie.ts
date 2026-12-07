// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/mollie";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Mollie",
    about:
      "La plateforme verse votre part de la place de marché sur votre propre compte Mollie. Associez-le une fois : vous vous connectez chez Mollie (ou vous y inscrivez) et autorisez la plateforme à y acheminer des paiements ; Mollie effectue ensuite les virements vers votre banque.",
    aboutAgency:
      "Votre organisation vend elle-même : les acheteurs paient sur votre propre compte Mollie et la plateforme prélève sa commission au passage. Associez-le une fois : vous vous connectez chez Mollie (ou vous y inscrivez) et autorisez la plateforme à encaisser pour vous.",
    aboutOwn:
      "Vendez avec votre propre compte Mollie : les acheteurs paient sur ce compte, Mollie verse l’argent sur votre compte bancaire et la plateforme ne prélève aucuns frais. Academy émet les factures en votre nom. Connectez-le une seule fois : vous vous connectez à Mollie (ou vous y inscrivez) et autorisez la plateforme à accepter des paiements pour vous.",
    klarna: "Klarna est activé dans mon compte Mollie",
    klarnaHint:
      "Activez d’abord Klarna dans votre tableau de bord Mollie. Les acheteurs indiquent alors leur nom et leur adresse de facturation, qu’Academy transmet à Mollie sans les conserver.",
    klarnaSaved: "Enregistré.",
    subscriptionsHint:
      "Pour vendre des abonnements aux cours avec Mollie, connectez de nouveau votre compte : Mollie vous demandera alors d’autoriser également les clients, les mandats et les abonnements.",
    platformMissing: "La plateforme n’a pas encore configuré Mollie.",
    connected: "associé",
    notConnected: "non associé",
    connect: "Associer avec Mollie",
    reconnect: "Associer à nouveau",
    disconnect: "Dissocier",
    disconnectConfirm:
      "Dissocier votre compte Mollie ? Les ventes et versements via Mollie s’arrêtent jusqu’à ce que vous l’associiez de nouveau.",
    onboarding: {
      "needs-data": "Mollie a encore besoin d’informations de votre part.",
      "in-review": "Mollie vérifie vos informations.",
      completed: "Mollie a vérifié vos informations.",
    },
    paymentsOn: "Accepte les paiements : oui",
    paymentsOff: "Accepte les paiements : pas encore",
    settlementsOn: "Virements vers votre banque : oui",
    settlementsOff: "Virements vers votre banque : pas encore",
    checked: "Vérifié auprès de Mollie le {date}",
    back: {
      done: "Votre compte Mollie est associé.",
      cancelled: "L’association a été annulée chez Mollie.",
      error: "L’association n’a pas abouti. Veuillez réessayer.",
      taken: "Ce compte Mollie est déjà associé à une autre organisation.",
      inUse:
        "Votre compte Mollie connecté gère toujours les achats de formations ; un autre compte ne peut donc pas encore le remplacer.",
    },
  },
} satisfies Widen<typeof en>;
