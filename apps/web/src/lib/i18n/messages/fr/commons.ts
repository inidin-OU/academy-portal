// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/commons";
import type { Widen } from "../../types";

export default {
  media: {
    illustrate: "Ajouter des images",
    working: "En cours…",
    narrateProgress: "{n, plural, one {# diapositive sonorisée…} other {# diapositives sonorisées…}}",
    narrateDone:
      "{n, plural, =0 {Plus rien à sonoriser.} one {# diapositive sonorisée.} other {# diapositives sonorisées.}}",
    illustrateProgress: "{n, plural, one {# image ajoutée…} other {# images ajoutées…}}",
    illustrateDone:
      "{n, plural, =0 {Aucune nouvelle image : chaque diapositive de titre en a une, ou rien de libre n’a été trouvé.} one {# image ajoutée, avec son crédit.} other {# images ajoutées, avec leurs crédits.}}",
    videosStarted:
      "{n, plural, =0 {Aucune leçon n’a de notes du présentateur pour une vidéo.} one {# vidéo lancée ; elle apparaît dans la bibliothèque du Studio.} other {# vidéos lancées ; elles apparaissent dans la bibliothèque du Studio.}}",
    provider: "Fournisseur vidéo",
    avatar: "Avatar",
  },
  runStatus: {
    queued: "En attente",
    waiting: "En attente de validation",
    running: "En cours",
    done: "Terminé",
    failed: "Échec",
    cancelled: "Annulé",
  },
  owned: {
    features: {
      title: "Fonctions",
      hint: "Lecture à voix haute, version audio et plus : à ajouter avec des points ou de l’argent",
      transcript:
        "La transcription de tout ce qui est dit accompagne chaque fonction, sans frais. Les voix sont des voix d’IA.",
      none: "Vous n’avez pas encore de points, et le paiement n’est pas possible ici pour le moment. Avec un bon de points, vous pouvez quand même ajouter des fonctions : saisissez son code ci-dessous.",
      payMoney: "Payer plutôt en argent",
      payMoneyPro: "Payer plutôt en argent ({percent} % de remise Pro)",
      orderMoney: "Ajouter pour {price}",
      orderPoints: "Ajouter pour {points} points",
      short: "Pas assez de points.",
      voucher: "Utiliser un bon de points",
      voucherPlaceholder: "Code du bon",
      voucherDone: "{points} points ajoutés.",
      ordered: "Ajouté. L’audio est en cours de création ; vous le verrez ici dès qu’il sera prêt.",
      failed: "Cela n’a pas pu être créé ; vos points ou votre argent vous ont été rendus.",
      status: {
        pending: "en attente de paiement",
        ordered: "en cours de création",
        ready: "prêt",
        failed: "rendu",
        returned: "repris",
      },
    },
    title: "Mes cours sur demande",
    hint: "Des cours créés pour vous. Ils vous appartiennent : pour apprendre et télécharger, même après la fin de Pro.",
    downloads: "Télécharger",
    ai: "Créé par IA",
    revised: "mis à jour le {date}",
    meta: "{lessons, plural, one {# leçon} other {# leçons}} · créé le {date}",
    organisation: "De votre organisation",
    shared: "Partagé avec les formateurs",
    share: "Partager avec les formateurs",
    shareHint: "Les formateurs pourront aussi l’utiliser pour d’autres ; il reste dans vos cours.",
    noDownloads: "Votre organisation n’autorise pas le téléchargement de ce cours.",
    preparing: "Préparation…",
    formats: {
      script_pdf: "Support (PDF)",
      slides_pdf: "Diapositives (PDF)",
      quizzes_pdf: "Questions (PDF)",
      solutions_pdf: "Questions avec solutions (PDF)",
      cards_tsv: "Fiches de révision (Anki)",
      archive_zip: "Tout en Markdown (ZIP)",
      cmi5_zip: "Paquet cmi5",
    },
  },
  org: {
    order: {
      title: "Demander un cours",
      hint: "La fabrique de cours de votre organisation crée un cours pour vous, d’abord à partir de son propre matériel, et vous le remet dès qu’il est prêt.",
      topic: "Sujet",
      topicPlaceholder: "p. ex. Le télétravail selon nos règles",
      language: "Langue",
      submit: "Demander le cours",
      orders: "Vos demandes",
      steps: {
        design: "Conception du thème",
        blocks: "Rédaction et vérification des blocs",
        compose: "Assemblage du cours",
      },
      failed: "Ce cours n’a pas pu être créé. Rien ne vous a été facturé.",
    },
    runs: {
      cancel: "Annuler",
      open: "Ouvrir le cours",
    },
    settings: {
      title: "Cours sur demande",
      hint: "Vos collaborateurs peuvent demander un cours pour eux-mêmes. Il est créé sur l’IA de votre organisation, d’abord à partir de vos documents ; ce qui est trouvé reste dans votre organisation.",
      requests: "Les collaborateurs peuvent demander des cours",
      requestsHint: "Ils les demandent sous Mes cours.",
      costCap: "Budget par cours (€)",
      hardCap: "Plafond strict par cours (€)",
      capsHint:
        "Jusqu’au budget, un cours est créé sans demander ; jusqu’au plafond strict il continue en étant signalé ; ensuite il attend votre accord ci-dessous.",
      downloads: "Les cours peuvent être téléchargés",
      downloadsHint:
        "Support, diapositives, questions, fiches de révision et cmi5. Les formateurs peuvent le changer par cours.",
      limit: "Limite par personne et par mois",
      limitHint:
        "Combien de cours une personne peut demander par mois, via le compagnon ou directement. Les cours en échec ou annulés ne comptent pas.",
      perMonth: "Cours par personne et par mois",
      save: "Enregistrer",
      saved: "Enregistré.",
    },
    studio: {
      title: "Studio de cours",
      intro:
        "La fabrique de cours de votre organisation : faites créer un cours pour vos équipes, ou construisez un thème étape par étape. Les cours arrivent en brouillon sous Cours, pour que vous les vérifiiez et les publiiez.",
      form: {
        title: "Nouveau cours",
        hint: "La fabrique prend le thème correspondant de votre organisation ou en crée un, rédige et vérifie ce qui manque avec l’IA de votre organisation, dans ses plafonds par cours, et laisse un brouillon de cours.",
        goal: "Objectif",
        start: "Démarrer",
      },
      tabs: {
        topics: "Thèmes",
        orders: "Commandes de cours",
        ordersRunning: "Commandes de cours ({count} en cours)",
      },
      noOrders: "Aucun cours n’a encore été commandé.",
    },
    downloads: {
      title: "Téléchargements",
      hint: "Si les personnes pour qui ce cours a été créé peuvent le télécharger.",
      org: "Comme réglé par l’organisation ({state})",
      stateOn: "autorisé",
      stateOff: "non autorisé",
      on: "Autorisé",
      off: "Non autorisé",
    },
  },
  runs: {
    course: {
      courseTitle: "Titre du cours",
      level: "Niveau",
      levels: {
        beginner: "Débutant",
        intermediate: "Intermédiaire",
        advanced: "Expert",
      },
      size: "Durée",
      sizes: {
        short: "Court – environ 2 modules de 2 leçons",
        medium: "Moyen – environ 4 modules de 3 leçons",
        long: "Long – environ 6 modules de 4 leçons",
      },
    },
  },
} satisfies Widen<typeof en>;
