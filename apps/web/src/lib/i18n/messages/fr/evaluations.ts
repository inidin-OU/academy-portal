// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/evaluations";
import type { Widen } from "../../types";

export default {
  title: "Évaluations des cours",
  answer: "Répondez",
  questionCount: "{count, plural, other {# questions} one {# question}}",
  noForms: "Aucun questionnaire pour le moment.",
  noRounds: "Aucune session n’est encore ouverte.",
  noResults:
    "Consultez les résultats d’un cycle clôturé dans la rubrique « Cycles », ou comparez les cycles d’un même questionnaire ci-dessus.",
  closed: "Clôturé",
  answersCount: "{count, plural, other {# réponses} one {# réponse}}",
  intro:
    "Donnez votre avis après votre apprentissage. Les formateurs utilisent les questionnaires pour améliorer les cours et les sessions.",
  mine: "Vos invitations",
  none: "Aucun questionnaire ne vous attend.",
  privacy:
    "Vos réponses sont conservées sans lien avec votre compte. Les résultats ne s’affichent qu’après la clôture de la campagne, et seulement si au moins {count} personnes ont répondu. Les réponses envoyées ne peuvent plus être modifiées ni retrouvées pour être supprimées.",
  textHint:
    "Facultatif. Ne mentionnez aucun nom ni détail permettant de vous identifier ou d’identifier une autre personne.",
  scaleHint: "1 = note la plus basse, 5 = note la plus haute.",
  choose: "Choisir…",
  submit: "Envoyer un avis anonyme",
  forms: "Questionnaires réutilisables",
  versionHint:
    "Une modification crée une nouvelle version. Les campagnes existantes conservent leurs questions d’origine.",
  version: "Version {version}",
  revise: "Modifier une nouvelle version",
  formTitle: "Titre du questionnaire",
  question: "Question {index}",
  kind: "Type de réponse",
  scale: "Échelle de 1 à 5",
  text: "Texte libre",
  remove: "Retirer",
  add: "Ajouter une question",
  saveVersion: "Enregistrer la nouvelle version",
  createForm: "Créer un questionnaire",
  cancel: "Annuler",
  saved: "Enregistré.",
  openRound: "Ouvrir une campagne",
  roundHint:
    "Les invitations apparaissent dans le portail après chaque cours terminé ou présence confirmée à une session. Les cours terminés auparavant ne sont pas pris en compte. Chaque personne répond une fois par campagne. Le seuil ne peut pas être modifié.",
  target: "Objet",
  course: "Cours",
  session: "Session",
  minimum: "Nombre minimum de réponses (au moins 5)",
  rounds: "Campagnes d’évaluation",
  open: "Ouverte",
  results: "Résultats",
  closeWarning:
    "La clôture est définitive. Aucune autre réponse ne sera acceptée. Si trop peu de personnes ont répondu, les résultats restent masqués.",
  confirmClose: "Clôturer définitivement",
  close: "Clôturer",
  compare: "Comparer les campagnes",
  compareHint:
    "Comparez jusqu’à 20 campagnes clôturées récentes utilisant la même version du questionnaire. Leurs dates de début et de fin définissent les périodes comparées.",
  period: "Période",
  responses: "Réponses",
  insufficient: "Trop peu de réponses",
  ready: "Disponible",
  textHidden: "Trop peu de réponses non vides pour afficher cette question à réponse libre.",
  truncated: "Seuls les 200 premiers commentaires par ordre alphabétique sont affichés.",
  pending: "{count, plural, one {# questionnaire attend votre avis} other {# questionnaires attendent votre avis}}",
} satisfies Widen<typeof en>;
