// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/welcome";
import type { Widen } from "../../types";

export default {
  skip: "Passer",
  back: "Retour",
  next: "Suivant",
  notSure: "Je ne sais pas encore – faites-moi visiter",
  done: "C’est parti",
  openHelp: "Ouvrir l’aide",
  hello: {
    title: "Bienvenue, {name} !",
    admin: "Vous gérez cette académie : personnes, paramètres, ventes et services connectés.",
    adminInternal: "Vous gérez cette académie : personnes, paramètres et services connectés.",
    instructor:
      "Vous enseignez ici : vous créez des cours, enregistrez des vidéos, animez des sessions en direct et suivez la progression de vos apprenants.",
    learner:
      "Vous apprenez ici : vos cours, des sessions en direct, un compagnon d’apprentissage IA et des personnes avec qui apprendre.",
    learnerNoCompanion: "Vous apprenez ici : vos cours, des sessions en direct et des personnes avec qui apprendre.",
    intro:
      "En une minute, nous vous montrons où tout se trouve. Vous pouvez passer à tout moment et rouvrir cette introduction dans l’Aide.",
  },
  notice: {
    title: "Avant de commencer",
    dialogTitle: "Avant de continuer",
    text: "Veuillez ne pas saisir d’informations sensibles vous concernant ou concernant d’autres personnes, par exemple sur la santé, la religion ou les opinions politiques. Cela vaut pour les conversations avec le compagnon d’apprentissage IA ou le mentor, ainsi que pour les publications, messages et tickets.",
    ai: "Ce que vous saisissez dans les fonctions d’IA quitte l’Academy et est transmis au fournisseur d’IA qui répond, lequel le traite dans le cadre d’un accord de traitement des données.",
    privacy: "Lire la politique de confidentialité",
    understood: "J’ai compris",
    continue: "Continuer",
    signOut: "Se déconnecter",
  },
  goal: {
    title: "Que voulez-vous faire en premier ?",
    hint: "Choisissez-en un – nous vous y emmenons à la fin. Le reste peut attendre.",
  },
  about: {
    title: "Un peu sur vous",
    hint: "Facultatif. Le compagnon d’apprentissage IA adapte ainsi ses explications à votre niveau. Modifiable à tout moment dans Mon compte.",
    hintNoCompanion:
      "Facultatif. Cela permet d’adapter les explications à votre niveau. Modifiable à tout moment dans Mon compte.",
    level: "Quel est votre niveau dans votre domaine ?",
    levelNone: "Je préfère ne pas le dire",
    interests: "Qu’est-ce qui vous intéresse ?",
    interestsHint: "Par exemple : premiers secours au travail, management, Excel.",
  },
  tour: {
    title: "Comment Academy est organisé",
    learn: {
      title: "Apprendre (menu à gauche)",
      text: "Mes cours, sessions en direct, compagnon d’apprentissage IA, mentorat et groupes.",
      textNoCompanion: "Mes cours, sessions en direct, mentorat et groupes.",
    },
    teach: {
      title: "Enseigner",
      text: "Les cours que vous créez et modifiez, le Studio, les classes et les analyses de la progression de vos apprenants.",
    },
    studio: {
      title: "Studio",
      text: "Enregistrer l’écran ou la caméra, créer des présentations, des vidéos d’avatar IA et traduire textes et documents.",
    },
    manage: {
      title: "Gérer",
      text: "Personnes et rôles, votre organisation, ventes et paiements, intégrations et sécurité.",
      textInternal: "Personnes et rôles, votre organisation, intégrations et sécurité.",
    },
    search: {
      title: "Recherche (en haut)",
      text: "Trouve cours, leçons et ce qui est dit dans les vidéos. Ctrl+K vous y mène de partout.",
    },
    account: {
      title: "Votre photo (en haut à droite)",
      text: "Profil, connexion et sécurité, assistants IA, vos données, la langue et la déconnexion.",
    },
    help: {
      title: "Aide (en bas du menu)",
      text: "Des guides pas à pas pour chaque page, illustrés, et cette introduction.",
    },
  },
  goals: {
    "start-course": {
      title: "Commencer mon cours",
      text: "Vos cours, là où vous vous êtes arrêté.",
      go: "Aller à mes cours",
    },
    "ask-ai": {
      title: "Interroger le compagnon d’apprentissage IA",
      text: "Des questions sur votre cours, à toute heure.",
      go: "Interroger le compagnon d’apprentissage IA",
    },
    live: {
      title: "Participer à une session en direct",
      text: "Les sessions prévues avec vos formateurs.",
      go: "Voir les sessions",
    },
    mentoring: {
      title: "Trouver un mentor",
      text: "Réserver du temps avec une personne expérimentée.",
      go: "Trouver un mentor",
    },
    groups: {
      title: "Apprendre avec d’autres",
      text: "Des groupes avec notes et échanges partagés.",
      go: "Aller aux groupes",
    },
    "create-course": {
      title: "Créer un cours",
      text: "Modules, leçons, quiz et vidéos.",
      go: "Créer un cours",
    },
    record: {
      title: "Enregistrer une vidéo",
      text: "Écran, caméra ou les deux, dans le navigateur.",
      go: "Ouvrir l’enregistreur",
    },
    presentation: {
      title: "Créer une présentation",
      text: "Des diapositives sur un canevas, ou un PDF ou un PowerPoint importé.",
      go: "Ouvrir les présentations",
    },
    class: {
      title: "Créer une classe",
      text: "Regrouper des apprenants et attribuer des cours avec échéances.",
      go: "Aller aux classes",
    },
    invite: {
      title: "Inviter mon équipe",
      text: "Ajouter formateurs et apprenants, un par un ou par liste.",
      go: "Inviter des personnes",
    },
    organisation: {
      title: "Configurer mon organisation",
      text: "Nom, adresse du catalogue et présentation.",
      go: "Ouvrir les paramètres de l’organisation",
    },
    sell: {
      title: "Vendre des cours en ligne",
      text: "Associer Stripe, fixer les prix, publier un catalogue.",
      go: "Configurer les ventes",
    },
    integrations: {
      title: "Connecter des services",
      text: "DeepL, HeyGen, Synthesia, LiveAvatar, plateformes d’apprentissage.",
      go: "Ouvrir les intégrations",
    },
  },
} satisfies Widen<typeof en>;
