// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/premium";
import type { Widen } from "../../types";

export default {
  title: "Pro",
  subtitle:
    "Academy est gratuite, IA comprise. Pro ajoute des fonctions pour apprendre de façon mieux organisée et plus personnelle, contre un abonnement mensuel ou annuel.",
  what: "Pro pour les apprenants",
  activeBadge: "Pro actif",
  freeBadge: "Gratuit",
  features: {
    planner: "Agenda d’apprentissage personnel avec objectifs, plan hebdomadaire et rappels",
    ownDocuments: "Vos propres documents dans le compagnon d’apprentissage IA",
    flashcards: "Fiches de révision avec répétition espacée",
    insights: "Analyses d’apprentissage personnelles dans toutes vos organisations",
    lab: "Laboratoire : pages web avec aperçu en direct et vos propres programmes, conservés avec leur historique de versions",
  },
  notEligible: "Vous apprenez avec une organisation : c’est elle qui décide des fonctions auxquelles vous avez accès.",
  manual: "L'équipe de la plateforme vous a donné Pro.",
  manualUntil: "L’équipe de la plateforme vous a attribué Pro jusqu’au {date}.",
  yourPlan: "Votre compte Pro : {price} {interval}",
  per: {
    month: "par mois",
    year: "par an",
  },
  plans: {
    month: "Mensuel",
    year: "Annuel",
  },
  trialUntil: "Essai gratuit jusqu’au {date}. Si vous ne résiliez pas avant, l’abonnement commence et est facturé.",
  renews: "Renouvellement le {date}.",
  pastDue:
    "Le dernier paiement a échoué. Stripe va réessayer ; mettez à jour vos informations de carte sur le portail afin que l'abonnement Pro se poursuive.",
  endsOn: "Résilié : Pro prend fin le {date}. Plus aucun prélèvement ne sera effectué.",
  ended: "Votre abonnement est terminé.",
  resume: "Conserver la version Pro",
  cancel: "Résilier",
  cancelConfirm:
    "Résilier Pro ? Il reste actif jusqu’au {date}, puis prend fin ; plus aucun prélèvement ne sera effectué.",
  portal: "Factures et moyen de paiement",
  cancelRule:
    "Mensuel : résiliable à tout moment jusqu’au dernier jour avant le renouvellement, avec effet à la fin du mois payé. Annuel : dure un an, puis se poursuit au mois et peut être résilié chaque mois. Après un renouvellement, le nouveau mois est dû.",
  unavailable: "Il n’est pas encore possible de souscrire à Pro. Veuillez réessayer plus tard.",
  choose: "Choisissez votre formule",
  trial: "Essai gratuit de {days} jours. Ensuite {price} {interval}, sauf si vous résiliez pendant l’essai.",
  noTrial: "Vous avez déjà eu votre essai gratuit : l’abonnement commence tout de suite.",
  accept:
    "J’accepte les <terms>conditions de Pro</terms> et je sais que l’abonnement se renouvelle automatiquement jusqu’à ce que je le résilie.",
  startTrial: "Commencer l’essai gratuit",
  buy: "Souscrire à Pro",
  stripe: "Vous payez sur la page sécurisée de Stripe ; l’académie ne voit jamais votre carte.",
  yearThen:
    "Valable jusqu’au {date}, puis se poursuit au mois à {price}, résiliable chaque mois. Vous pouvez résilier jusqu’au {date}.",
  yearNote: "Première année ferme, puis au mois à {price}, résiliable chaque mois.",
  terminate: {
    cancelTitle: "Résilier les contrats ici",
    withdrawTitle: "Se rétracter du contrat ici",
    kinds: {
      cancel: "Résiliation",
      withdraw: "Rétractation",
    },
    cancelIntro:
      "Résiliez votre abonnement Pro. Vous verrez ensuite une page de confirmation, et nous confirmons la réception par e-mail.",
    withdrawIntro:
      "Dans les 14 jours suivant la réservation, vous pouvez vous rétracter du contrat Pro sans donner de motif. Pro prend fin immédiatement et vous êtes remboursé de ce que vous avez payé.",
    contract: "Contrat",
    account: "Votre compte",
    ticket: "Vous avez une autre question ou ne savez pas quel contrat annuler ?",
    openTicket: "Créer un ticket",
    contractLabel: "De quel contrat s’agit-il ?",
    contracts: {
      premium: "Academy Pro",
      organisation:
        "Un achat auprès d'une organisation : un cours, un abonnement à un cours, une séance en direct ou du mentorat",
      academy: "Un cours sur demande ou un pack de points d'Academy",
    },
    reference: "De quel contrat s’agit-il exactement (facultatif)",
    referenceHint:
      "L'organisation, le cours ou le numéro de commande. Nous transmettons votre déclaration au vendeur du contrat.",
    cancelIntroOther:
      "Résiliez un contrat. Vous verrez ensuite une page de confirmation, et nous confirmons la réception par e-mail.",
    withdrawIntroOther:
      "Dans les 14 jours suivant la conclusion du contrat, vous pouvez en général vous rétracter sans donner de motif. Pour un contenu numérique que vous avez accepté de recevoir immédiatement, le droit de rétractation peut s'être éteint. Nous transmettons votre déclaration au vendeur du contrat.",
    type: "Type de résiliation",
    ordinary: "Résiliation ordinaire",
    extraordinary: "Résiliation pour motif grave (extraordinaire)",
    when: "La résiliation ordinaire prend effet à la prochaine échéance possible : la fin de la période payée.",
    reasonRequired: "Motif de la résiliation extraordinaire",
    reasonOptional: "Motif (facultatif)",
    next: "Continuer",
    check: "Vérifiez votre déclaration",
    what: "Déclaration",
    who: "Nom et e-mail",
    whenLabel: "Date d’effet",
    next_possible: "à la prochaine échéance possible",
    confirmCancel: "Résilier maintenant",
    confirmWithdraw: "Confirmer la rétractation",
    back: "Retour",
    other: "Vous pouvez aussi résilier ou vous rétracter par e-mail à {email}.",
    withdrawalInfo: "Droit de rétractation et formulaire type",
    received: "Reçue le",
    endsOn: "La version Pro expire le",
    endedOn: "L'abonnement Pro s'est terminé le",
    refund: "Remboursement",
    done: {
      cancelled: "Votre résiliation a été reçue",
      withdrawn: "Votre rétractation a été reçue",
      already_ended: "Votre déclaration a été reçue : votre abonnement est déjà terminé",
      not_found: "Votre déclaration a été reçue",
      late_withdrawal: "Votre rétractation a été reçue",
      received: "Votre demande a bien été enregistrée",
    },
    review: "Notre équipe l’examine et vous répond par e-mail.",
    mailed:
      "Nous avons envoyé cette confirmation à l’adresse e-mail de votre compte. Vous pouvez aussi enregistrer ou imprimer cette page.",
    receivedHint:
      "Si l'adresse appartient à un compte chez nous, nous y avons envoyé la confirmation ; elle indique qui traite votre déclaration. Vous pouvez aussi enregistrer ou imprimer cette page comme justificatif.",
    notFoundHint:
      "Nous n’avons trouvé aucun contrat Pro en cours pour cette adresse. Si vous en avez un, écrivez à {email}. Vous pouvez enregistrer ou imprimer cette page comme preuve.",
    print: "Enregistrer ou imprimer",
  },
  aiFree:
    "Le compagnon d’apprentissage IA, les questions d’entraînement et la traduction des messages de la communauté sont gratuits pour tous, jusqu’à {count} requêtes d’IA par jour.",
  reworking:
    "Pro est en cours de refonte : des fonctions pour apprendre de façon plus organisée et plus personnelle, comme un agenda d’apprentissage, vos propres documents dans le compagnon, des fiches de révision et des analyses personnelles. Nous vous préviendrons au lancement.",
} satisfies Widen<typeof en>;
