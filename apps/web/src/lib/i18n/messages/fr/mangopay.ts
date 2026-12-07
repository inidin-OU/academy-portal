// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/mangopay";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Mangopay",
    about:
      "La plateforme verse votre part de la place de marché via Mangopay sur votre compte bancaire. Ouvrez votre compte chez Mangopay une fois : vous vous y authentifiez, Mangopay vérifie votre organisation et vous confirmez votre compte bancaire.",
    aboutAgency:
      "Votre organisation vend elle-même : les acheteurs paient via Mangopay, la plateforme garde sa commission et votre part va sur votre compte bancaire. Ouvrez votre compte chez Mangopay une fois : vous vous y authentifiez, Mangopay vérifie votre organisation et vous confirmez votre compte bancaire.",
    platformMissing: "La plateforme n’a pas encore configuré Mangopay.",
    connected: "ouvert",
    notConnected: "non ouvert",
    sellerMissing:
      "Mangopay a d’abord besoin de vos données de vendeur : {fields}. Saisissez-les sous Données de vendeur.",
    form: {
      title: "Ouvrir le compte chez Mangopay",
      intro:
        "Mangopay ouvre le compte de votre organisation avec vos données de vendeur et son représentant légal. Les données du représentant vont uniquement à Mangopay ; Academy ne les conserve pas. L’ouverture vaut acceptation des conditions de Mangopay.",
      type: "Type d’organisation",
      types: {
        BUSINESS: "Société",
        ORGANIZATION: "Association ou fondation",
        SOLETRADER: "Entrepreneur individuel",
        PARTNERSHIP: "Société de personnes",
      },
      firstName: "Prénom du représentant",
      lastName: "Nom du représentant",
      email: "E-mail du représentant",
      birthday: "Date de naissance",
      nationality: "Nationalité (deux lettres, p. ex. FR)",
      residence: "Pays de résidence (deux lettres)",
      submit: "Ouvrir le compte et s’authentifier",
    },
    steps: {
      authenticate: "S’authentifier chez Mangopay",
      verify: "Faire vérifier l’organisation",
      recipient: "Confirmer le compte bancaire",
    },
    stepsAbout: {
      authenticate: "Le représentant confirme son identité chez Mangopay (le lien est valable dix minutes).",
      verify:
        "Mangopay vérifie l’organisation et ses documents sur ses propres pages ; cela peut prendre quelques jours.",
      recipient:
        "L’IBAN de vos données de vendeur devient le compte sur lequel Mangopay verse ; vous le confirmez chez Mangopay.",
    },
    user: {
      ACTIVE: "Authentifié : oui",
      PENDING_USER_ACTION: "Authentifié : pas encore",
    },
    verifiedOn: "Vérifié : oui",
    verifiedOff: "Vérifié : pas encore",
    verification: "Vérification : {status}",
    recipientOn: "Compte bancaire confirmé : oui",
    recipientOff: "Compte bancaire confirmé : pas encore",
    ready: "Prêt : les paiements et les versements passent par Mangopay.",
    checked: "Vérifié auprès de Mangopay le {date}",
    back: "De retour de Mangopay. L’état ci-dessous est relu chez Mangopay.",
    disconnect: "Oublier le compte",
    disconnectConfirm:
      "Oublier votre compte Mangopay dans Academy ? Les ventes et les versements via Mangopay s’arrêtent jusqu’à une nouvelle ouverture. Le compte et le contenu de son portefeuille restent chez Mangopay.",
  },
} satisfies Widen<typeof en>;
