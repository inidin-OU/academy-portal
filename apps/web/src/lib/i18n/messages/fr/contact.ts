// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/contact";
import type { Widen } from "../../types";

export default {
  links: {
    contact: "Contact",
    dataRequest: "Vos données",
  },
  form: {
    name: "Votre nom",
    email: "Adresse e-mail",
    optional: "facultatif",
    website: "Site web",
    sending: "Envoi en cours…",
    rateLimit: "Trop de tentatives. Veuillez réessayer dans une heure.",
    invalid: "Veuillez vérifier vos informations.",
    error: "Cela n’a pas fonctionné. Veuillez réessayer dans un instant.",
    privacyNotice:
      "Nous utilisons vos informations uniquement pour vous répondre. Plus d’informations dans notre {privacyLink}.",
    privacyLink: "politique de confidentialité",
  },
  contact: {
    badge: "Contact",
    title: "Écrivez-nous.",
    intro:
      "Une question sur {product}, une démo pour votre organisation ou autre chose ? Nous lisons tous les messages et y répondons par e-mail.",
    topics: {
      general: "Question générale",
      organisations: "{product} pour mon organisation",
      press: "Presse",
      other: "Autre chose",
    },
    message: "Votre message",
    supportHint: "Vous êtes connecté ? Sous Aide, vous pouvez ouvrir un ticket d’assistance et en suivre les réponses.",
    privacyHint: "Il s’agit des données que nous détenons sur vous ? Utilisez la {dataRequestLink}.",
    dataRequestLink: "demande de données",
    response: "Nous répondons généralement sous deux jours ouvrés.",
    successTitle: "Merci, nous avons bien reçu votre message.",
    success: "Nous vous répondrons par e-mail. Vous allez recevoir une courte confirmation.",
    direct: "Vous pouvez aussi nous écrire directement à {email}.",
  },
  dataRequest: {
    badge: "Vos données",
    title: "Demandez quelles données nous détenons sur vous.",
    intro:
      "Vous pouvez savoir quelles données personnelles nous détenons sur vous, en obtenir une copie, les faire rectifier ou effacer, en limiter l’utilisation ou vous y opposer. Nous répondons dans un délai d’un mois.",
    kind: "Que souhaitez-vous ?",
    kinds: {
      access: "Savoir quelles données vous détenez sur moi",
      portability: "Une copie de mes données dans un format lisible par machine",
      correction: "Rectifier des données inexactes ou incomplètes",
      deletion: "Effacer mes données",
      restriction: "Limiter l’utilisation de mes données",
      objection: "M’opposer à l’utilisation de mes données",
      optOut: "Ne pas vendre ni partager mes données",
      other: "Une autre question sur mes données",
    },
    details: "Précisions {optional}",
    detailsHint: "Par exemple la période, l’organisation ou ce qui doit être rectifié.",
    emailHint: "Utilisez l’adresse de votre compte ou de nos échanges. Nous y envoyons un lien de confirmation.",
    submit: "Envoyer la demande",
    successTitle: "Veuillez confirmer votre demande.",
    success:
      "Nous avons envoyé un lien à {email}. Votre demande est prise en compte dès que vous l’ouvrez. Le lien est valable sept jours.",
    successHint: "Pas d’e-mail ? Vérifiez vos courriers indésirables. Rien n’arrive si l’adresse est mal saisie.",
    confirming: "Confirmation de votre demande…",
    confirmedTitle: "Merci, votre demande est confirmée.",
    confirmed: "Nous répondons dans un délai d’un mois et vous envoyons maintenant une confirmation par e-mail.",
    invalidLink: "Ce lien n’est pas valide ou a expiré. Veuillez envoyer à nouveau la demande.",
    newRequest: "Nouvelle demande",
    accountHint:
      "Vous avez un compte ? Connectez-vous et faites la demande sous {accountLink} : sans e-mail de confirmation, et vous pouvez y télécharger vos données immédiatement.",
    accountLink: "Mon compte → Mes données",
  },
  account: {
    title: "Demande concernant vos données",
    hint: "Demandez quelles données nous détenons sur vous, ou une copie, une rectification ou un effacement. Nous répondons dans un délai d’un mois par e-mail à {email}.",
    requestFor: "Demande pour {name} ({email})",
    sent: "Nous avons bien reçu votre demande (numéro {id}). Nous répondons dans un délai d’un mois et vous avons envoyé une confirmation par e-mail.",
    another: "Nouvelle demande",
  },
  gpc: {
    detected:
      "Votre navigateur envoie Global Privacy Control. Nous le respectons : nous le considérons comme votre opposition à toute vente ou tout partage de vos données personnelles.",
    always:
      "Nous ne vendons pas de données personnelles, ne les partageons pas à des fins publicitaires et n’utilisons aucun système de suivi. Le « Global Privacy Control » est respecté sur chaque page de {product}.",
  },
} satisfies Widen<typeof en>;
