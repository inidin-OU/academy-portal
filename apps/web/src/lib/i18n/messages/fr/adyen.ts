// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/adyen";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Adyen",
    about:
      "La plateforme verse votre part de la place de marché via Adyen sur votre compte bancaire. Ouvrez votre compte chez Adyen une seule fois : Academy lance la procédure à partir de vos données de vendeur, et vous la finalisez sur la page d’inscription d’Adyen, où Adyen vérifie votre organisation et son compte bancaire.",
    aboutAgency:
      "Votre organisation vend elle-même : les acheteurs paient via Adyen, votre part est directement versée sur votre compte de solde chez Adyen et la plateforme prélève sa commission ; les versements vont sur votre compte bancaire. Ouvrez votre compte chez Adyen une seule fois : Academy lance la procédure à partir de vos données de vendeur, et vous la finalisez sur la page d’inscription d’Adyen.",
    platformMissing: "La plateforme n’a pas encore configuré Adyen.",
    connected: "ouvert",
    notConnected: "non ouvert",
    sellerMissing:
      "Adyen a d’abord besoin de vos données de vendeur : {fields}. Saisissez-les dans la section « Données du vendeur ».",
    start: "Ouvrir le compte chez Adyen",
    continue: "Continuer chez Adyen",
    paymentsOn: "Accepte les paiements : oui",
    paymentsOff: "Accepte les paiements : pas encore",
    payoutsOn: "Virements vers votre banque : oui",
    payoutsOff: "Virements vers votre banque : pas encore",
    verification: "Vérification : {status}",
    problems: "Adyen demande encore : {problems}",
    ready: "Prêt : les paiements et les versements transitent par Adyen.",
    checked: "Vérifié auprès d’Adyen le {date}",
    back: "De retour d’Adyen. L’état ci-dessous est relu chez Adyen.",
    disconnect: "Oublier le compte",
    disconnectConfirm:
      "Oublier votre compte Adyen dans Academy ? Les ventes et les versements via Adyen s’arrêtent jusqu’à une nouvelle ouverture. Le compte et son solde restent chez Adyen.",
  },
  own: {
    title: "Adyen (votre propre compte)",
    about:
      "Vendez via votre propre compte marchand Adyen : les acheteurs vous paient directement sur la page de paiement d’Adyen, la plateforme ne prélève aucun frais et Academy émet les factures en votre nom. Les offres groupées de cours, les abonnements et le paiement sur facture ne sont pas proposés avec Adyen.",
    notConnected: "non connecté",
    notReady: "pas encore prêt",
    ready: "Prêt",
    test: "Test Adyen",
    merchant: "Compte marchand : {name}",
    key: "Clé API se terminant par {hint}",
    checked: "Vérifié auprès d’Adyen le {date}",
    webhookTitle: "Webhook dans votre Espace client",
    webhookHow:
      "Dans votre Espace client Adyen, rubrique Développeurs → Webhooks, créez un webhook standard avec cette adresse et les événements {events}. Générez la clé HMAC et saisissez-la ci-dessous. Envoyez ensuite une notification de test depuis la page du webhook.",
    webhookUrl: "Adresse du webhook",
    webhookChecked: "Dernier webhook signé reçu le {date}.",
    webhookWaiting:
      "Aucun webhook signé n’a encore été reçu. Tant que nous n’en aurons pas reçu, vous ne pourrez pas vendre via Adyen.",
    webhookRefresh: "Actualiser",
    klarna: "Klarna est activé dans mon compte Adyen",
    klarnaHint:
      "Activez d’abord Klarna sur Adyen. Les acheteurs le verront alors s’afficher sur la page de paiement d’Adyen.",
    credentialsHint:
      "Vous trouverez le compte marchand et la clé API (issue d’un identifiant API doté du rôle « Checkout ») dans votre Espace client, sous Développeurs → Identifiants API. Ils sont stockés de façon chiffrée et ne doivent être saisis qu’ici.",
    merchantAccount: "Compte marchand",
    apiKey: "Clé API",
    hmacKey: "Clé HMAC du webhook",
    useLive: "Compte en production",
    livePrefix: "Préfixe d’URL en production",
    livePrefixHint:
      "Affiché dans votre Espace client sous Développeurs → URL API, par exemple 1797a841fbb37ca7-VotreEntreprise.",
    save: "Vérifier et enregistrer",
    cancel: "Annuler",
    change: "Modifier les identifiants",
    connect: "Saisissez vos identifiants",
    disconnect: "Oublier le compte",
    disconnectConfirm:
      "Souhaitez-vous supprimer votre propre compte Adyen d’Academy ? Cette action efface vos identifiants dans Academy ; les nouveaux achats seront alors à nouveau réglés via Stripe. Le compte lui-même reste chez Adyen. Les webhooks ne seront plus acceptés, donc les remboursements que vous effectuerez par la suite ne parviendront plus à Academy.",
  },
} satisfies Widen<typeof en>;
