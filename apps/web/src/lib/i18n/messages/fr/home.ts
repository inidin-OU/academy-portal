// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/home";
import type { Widen } from "../../types";

export default {
  welcome: "Bienvenue, {name}",
  welcomeBack: "Bon retour parmi nous, {name}",
  subtitle: "Reprenez là où vous vous étiez arrêté, ou commencez quelque chose de nouveau.",
  continueTitle: "Poursuivre votre apprentissage",
  continue: "Continuer",
  start: "Commencer",
  review: "Revoir",
  percentDone: "{percent} % terminé",
  completed: "Terminé",
  notStarted: "Pas encore commencé",
  coursesTitle: "Vos cours",
  stats: {
    lessonsDone: "Leçons terminées",
    inProgress: "Cours en cours",
    coursesDone: "Cours terminés",
  },
  noCoursesLearner:
    "Aucun cours ne vous est encore proposé. Dès que votre organisation en publiera un, il apparaîtra ici.",
  noCoursesStaff: "Aucun cours publié pour le moment. Créez-en un dans Enseigner.",
  due: "À terminer le {date}",
  overdue: "En retard · {date}",
  setup: {
    title: "Premiers pas",
    subtitle: "Quelques étapes pour configurer votre académie.",
    progress: "{done} sur {total} terminées",
    hide: "Masquer",
    createCourse: "Créer votre premier cours",
    createCourseHint: "Donnez-lui un titre et une courte description.",
    addContent: "Ajouter des leçons",
    addContentHint: "Lectures, vidéos, quiz ou exercices.",
    publish: "Publier le cours",
    publishHint: "Les apprenants ne voient que les cours publiés.",
    invite: "Inviter des personnes",
    inviteHint: "Envoyez des invitations par e-mail à vos apprenants et collègues.",
    live: "Planifier une session en direct",
    liveHint: "Facultatif : retrouvez vos apprenants en ligne.",
    go: "Y aller",
    allDone: "C’est prêt ! Votre académie est opérationnelle.",
  },
  badges: {
    title: "Mes badges",
    empty: "Terminez un cours pour obtenir un badge à partager.",
    revoked: "retiré",
    download: "Télécharger mes données",
  },
  activity: {
    title: "Quoi de neuf",
    empty: "Rien pour le moment. Les nouveaux cours, sessions et membres apparaîtront ici.",
    course: {
      published: "Nouveau cours : {title}",
    },
    session: {
      scheduled: "Session en direct prévue : {title}",
      started: "En direct : {title}",
    },
    user: {
      created: "Nouvelle arrivée : {role}",
    },
    roles: {
      owner: "propriétaire",
      admin: "administrateur",
      instructor: "formateur",
      learner: "apprenant",
      org_admin: "administrateur",
      trainer: "formateur",
      mentor: "mentor",
      mentee: "mentoré",
      student: "étudiant",
    },
  },
  todo: {
    evaluations: "Votre avis est demandé",
    giveFeedback: "Donner mon avis",
  },
  messages: {
    unread: "{count, plural, one {# nouveau message} other {# nouveaux messages}}",
    open: "Ouvrir les messages",
  },
  news: {
    title: "Actualités pour vous",
    markAllRead: "Tout marquer comme lu",
    unread: "Nouveau :",
    graded: "Votre rendu « {title} » a été évalué",
    labGraded: "Votre tâche de laboratoire « {title} » a été évaluée",
    labMoved: "« {title} » fonctionne désormais dans la dernière version de son environnement de laboratoire",
    labSecurity: "Votre image de laboratoire « {title} » présente un nouveau constat de sécurité élevé ou critique",
    verdict: {
      passed: "Réussi",
      failed: "Non réussi",
      returned: "Renvoyé pour modifications",
    },
  },
  team: {
    behind: "{count, plural, one {# personne est} other {# personnes sont}} en retard sur les formations obligatoires.",
    fine: "Toute votre équipe est à jour de ses formations obligatoires.",
    open: "Ouvrir mon équipe",
  },
  trainings: {
    title: "Mes formations obligatoires",
    state: {
      done: "Faite",
      open: "À faire",
      overdue: "En retard",
    },
    dueOn: "échéance le {date}",
    validUntil: "valable jusqu’au {date}",
  },
} satisfies Widen<typeof en>;
