// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/viva";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Viva",
    about:
      "La plateforme vous verse votre part de la place de marché via Viva : un cycle de versement la transfère sur votre compte chez Viva, qui la reverse sur votre compte bancaire. Ouvrez votre compte chez Viva une seule fois : Academy lance la procédure à partir de vos données de vendeur, et vous la finalisez sur la page de Viva, où Viva vérifie votre organisation.",
    aboutAgency:
      "Votre organisation vend elle-même : les acheteurs vous paient via Viva, qui prélève la commission de la plateforme sur chaque paiement et la reverse à celle-ci. Ouvrez votre compte marchand chez Viva une seule fois, via l’invitation de la plateforme ; Viva y vérifiera votre organisation.",
    platformMissing: "La plateforme n’a pas encore configuré Viva pour cela.",
    connected: "ouvert",
    notConnected: "non ouvert",
    kindMismatch:
      "Ce compte Viva a été ouvert pour l’autre modèle de vente. Retirez-le d’Academy avec « Oublier le compte », puis rouvrez le compte.",
    sellerMissing:
      "Viva a d’abord besoin de vos données de vendeur : {fields}. Saisissez-les dans la rubrique « Données du vendeur ».",
    start: "Ouvrir le compte chez Viva",
    continue: "Continuer chez Viva",
    verifiedOn: "Vérifié par Viva : oui",
    verifiedOff: "Vérifié par Viva : pas encore",
    paymentsOn: "Accepte les paiements : oui",
    paymentsOff: "Accepte les paiements : pas encore",
    demo: "Démo de Viva : sa page d’invitation n’y fonctionne pas. Inscrivez-vous dans la démo et saisissez l’identifiant du compte associé {id}.",
    checked: "Vérifié auprès de Viva le {date}",
    ready: "Prêt : votre part est versée via Viva.",
    readyAgency: "Prêt : les acheteurs vous paient via Viva.",
    back: "De retour de Viva. L’état ci-dessous est relu chez Viva.",
    disconnect: "Oublier le compte",
    disconnectConfirm:
      "Oublier votre compte Viva dans Academy ? Les ventes et les versements via Viva s’arrêtent jusqu’à une nouvelle ouverture. Le compte et son solde restent chez Viva.",
  },
  own: {
    title: "Viva (votre propre compte)",
    about:
      "Vendez via votre propre compte marchand Viva : les acheteurs vous paient directement, la plateforme ne prélève aucun frais et l’Academy émet les factures en votre nom. Saisissez une seule fois les identifiants de votre compte ; l’Academy les vérifie auprès de Viva et configure sa source de paiement dans votre compte. Les packs de cours, les abonnements et le paiement sur facture ne sont pas proposés avec Viva.",
    notConnected: "Non connecté",
    notReady: "pas encore disponible",
    ready: "prêt",
    demo: "Démonstration de Viva",
    merchant: "Identifiant du commerçant : {id}",
    client: "Client Smart Checkout : {id} (clé secrète {hint})",
    sourceOn: "Source de paiement dans votre compte Viva : configurée",
    sourceOff: "Source de paiement dans votre compte Viva : pas encore configurée",
    checked: "Vérifié avec Viva le {date}",
    webhookTitle: "Webhook dans votre tableau de bord Viva",
    webhookHow:
      "Dans votre tableau de bord Viva, allez dans Paramètres → Accès API → Webhooks et créez un webhook avec cette adresse pour chaque événement : {events}. Viva vérifie l’adresse lorsque vous l’enregistrez.",
    webhookUrl: "Adresse du webhook",
    webhookChecked: "Viva a vérifié l’adresse le {date}.",
    webhookWaiting:
      "Viva n’a pas encore vérifié l’adresse. Tant que cela n’aura pas été fait, vous ne pourrez pas vendre via Viva.",
    webhookRefresh: "Actualiser",
    klarna: "Klarna est activé dans mon compte Viva",
    klarnaHint: "Activez d’abord Klarna sur Viva. Les acheteurs le verront alors sur la page de paiement de Viva.",
    credentialsHint:
      "Vous les trouverez dans votre tableau de bord Viva, dans Paramètres → Accès à l’API. Ils sont stockés de façon chiffrée et ne sont saisis qu’à cet endroit.",
    merchantId: "Identifiant du marchand",
    apiKey: "Clé API",
    clientId: "ID client Smart Checkout",
    clientSecret: "Clé secrète du client Smart Checkout",
    useDemo: "Il s’agit d’un compte de la démo de Viva (pour essayer)",
    save: "Vérifier et enregistrer",
    cancel: "Annuler",
    change: "Modifier les identifiants",
    connect: "Saisissez vos identifiants",
    disconnect: "Oublier le compte",
    disconnectConfirm:
      "Souhaitez-vous supprimer votre compte Viva de Academy ? Cette action effacera vos identifiants dans Academy et les nouveaux achats seront à nouveau réglés via Stripe. Le compte lui-même restera chez Viva. Les remboursements que vous effectuerez par la suite ne transiteront plus par Academy.",
  },
} satisfies Widen<typeof en>;
