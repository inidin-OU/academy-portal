// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/catalog";
import type { Widen } from "../../types";

export default {
  signIn: "Se connecter",
  myCourses: "Accéder à mes cours",
  headline: "Apprenez quelque chose de nouveau avec {organisation}",
  intro: "Des cours en ligne à suivre à votre rythme. Choisissez-en un et commencez dès aujourd’hui.",
  coursesHeading: "Nos cours",
  browse: "Découvrir les cours",
  courseCount: "{count, plural, one {# cours} other {# cours}}",
  empty: "Aucun cours n’est encore disponible. Revenez bientôt.",
  loading: "Chargement…",
  notFound: "Cette page est introuvable. Le lien n’est peut-être plus à jour.",
  loadFailed: "Cette page n’a pas pu être chargée.",
  tryAgain: "Réessayer",
  backHome: "Aller à la page d’accueil",
  free: "Gratuit",
  lessons: "{count, plural, one {# leçon} other {# leçons}}",
  minutes: "{count} min",
  hours: "{count, plural, one {# heure} other {# heures}}",
  hoursMinutes: "{hours} h {minutes} min",
  viewCourse: "Voir le cours",
  pageTitle: "Cours proposés par {organisation}",
  footer: "Cours en ligne proposés par {organisation}",
  platform: {
    headline: "Cours et séminaires d’organismes de formation",
    intro:
      "Apprenez en ligne à votre rythme, avec des organismes qui maîtrisent leur sujet. Trouvez un cours ou découvrez les organismes.",
    findProvider: "Trouver un organisme",
    providerCount: "{count, plural, one {# organisme} other {# organismes}}",
    coursesHeading: "Cours",
    providersHeading: "Organismes de formation",
    searchCourses: "Rechercher des cours",
    searchProviders: "Rechercher des organismes",
    noCourseMatch: "Aucun cours ne correspond à votre recherche.",
    noProviderMatch: "Aucun organisme ne correspond à votre recherche.",
    noProviders: "Aucun organisme n’a encore publié sa page.",
    shown: "{shown} sur {total}",
    more: "Afficher plus",
    visit: "Voir l’organisme",
    ranking: "Comment les formations et les prestataires sont-ils classés ici",
    rankingTitle: "Classement dans le catalogue",
  },
  rankingPage: {
    intro:
      "Voici les principaux paramètres qui déterminent l’ordre des formations et des prestataires dans le catalogue :",
    courses:
      "La liste des formations affiche les formations publiées par tous les prestataires qui correspondent aux mots-clés figurant dans le titre, le résumé ou le nom du prestataire. La formation publiée le plus récemment apparaît en premier.",
    providers:
      "La liste des prestataires affiche ceux dont le nom ou le slogan contient les mots-clés, triés par ordre alphabétique.",
    home: "Si la page d’accueil affiche le catalogue d’un prestataire et que la plateforme n’a défini aucun critère, il s’agit du prestataire proposant le plus grand nombre de formations publiques.",
    providerPage:
      "Sur la page d’un prestataire, ses formations sont classées de la plus récente à la plus ancienne ; ses formateurs apparaissent dans l’ordre défini par le prestataire ; ses sessions publiques en direct sont classées par date de début (pour une série en une seule session, par la date suivante).",
    ratings: "Les notes apparaissent à côté de chaque cours, mais n’influencent pas le classement.",
    paid: "Aucun paiement ne permet d'améliorer son classement, et les offres de la plateforme ne sont pas privilégiées par rapport aux formations des prestataires.",
    binding:
      "La version anglaise de l’annexe F des Conditions générales pour les organisations fait foi. Toute modification est notifiée aux prestataires au moins 15 jours à l’avance.",
    terms: "Consultez les Conditions générales destinées aux organisations",
  },
  about: {
    heading: "À propos de {organisation}",
    contact: "Contact",
    website: "Site web",
    email: "E-mail",
    phone: "Téléphone",
  },
  checkout: {
    open: "Réserver",
    title: "Votre réservation",
    summary: "Ce que vous réservez",
    total: "Prix total : {price}",
    totalWithVoucher: "Prix total avec votre bon de réduction : {price}",
  },
  legal: {
    heading: "Mentions légales",
    title: "Textes juridiques de {organisation}",
    intro:
      "Ces documents sont la propriété de {organisation}. Pour l’utilisation de l’Academy, ses conditions d’utilisation et sa politique de confidentialité s’appliquent.",
    none: "{organisation} n'a pas encore publié de textes juridiques ici.",
    opensExternal: "Ouvre la page de {organisation}",
    opensTermly: "Afficher le texte de {organisation} sur Termly",
    opensOwn: "Ouvre le texte de {organisation}",
    onWebsite: "{organisation} sur le site web",
    updated: "Dernière modification {date}",
    open: "Ouvrir {document}",
    back: "Retour à {organisation}",
    seller: "Vendeur : {organisation}",
    sellerPlatform: "Vendu par l’Academy pour le compte de {organisation}",
    trader:
      "{organisation} vend en tant qu’entreprise ; vos droits de consommateur s’appliquent donc, y compris le droit de rétractation lorsque la loi le prévoit. {organisation} est responsable du cours et de ces droits ; l’Academy gère la plateforme.",
    traderPlatform:
      "Academy vend en tant qu’entreprise ; vos droits de consommateur s’appliquent donc, y compris le droit de rétractation lorsque la loi le prévoit. Academy en assume la responsabilité ; {organisation} fournit la formation.",
    traderSession:
      "{organisation} vend en tant qu’entreprise ; vos droits de consommateur s’appliquent donc, y compris le droit de rétractation lorsque la loi le prévoit. {organisation} est responsable de la séance et de ces droits ; l’Academy gère la plateforme.",
    traderSessionPlatform:
      "Academy vend en tant qu’entreprise ; vos droits de consommateur s’appliquent donc, y compris le droit de rétractation lorsque la loi le prévoit. Academy en assume la responsabilité ; {organisation} assure la séance.",
    requirements:
      "Pour y accéder, vous avez besoin d’un navigateur Web récent et d’une connexion Internet. Le cours est également compatible avec les téléphones.",
    contract: "Votre contrat de formation est conclu avec {organisation}. Ses conditions s’appliquent :",
    contractPlatform:
      "Votre contrat pour cette formation est conclu avec l’Academy ; ses conditions de vente et ses informations relatives au droit de rétractation s’appliquent. {organisation} assure la formation.",
    requirementsSession:
      "Pour y participer, vous avez besoin d’un navigateur Web récent et d’une connexion Internet. La séance est également compatible avec les téléphones.",
    contractSession: "Votre contrat pour cette séance est conclu avec {organisation}. Ses conditions s’appliquent :",
    contractSessionPlatform:
      "Votre contrat pour cette séance est conclu avec l’Academy ; ses conditions de vente et ses informations relatives au droit de rétractation s’appliquent. {organisation} assure la séance.",
    joining: "Adhésion à {organisation} : sa politique de confidentialité précise comment vos données sont traitées.",
    platformTexts:
      "Les conditions d’utilisation et la politique de confidentialité de l’Academy s’appliquent à l’utilisation de l’Academy.",
  },
  waiver: {
    content:
      "Je demande que l’accès soit activé immédiatement, avant l’expiration du délai de rétractation de 14 jours. Je reconnais que je perds mon droit de rétractation dès le début de l’accès.",
    service:
      "Je demande que le service commence avant l’expiration du délai de rétractation de 14 jours. Si je me rétracte, je paierai la partie du service fournie jusqu’à ce moment-là ; une fois le service entièrement fourni, mon droit de rétractation prendra fin.",
    consent:
      "Je consens expressément à ce que {seller} commence la fourniture des contenus de cours numériques achetés avant la fin du délai de rétractation de 14 jours.",
    acknowledge:
      "Je reconnais que je perdrai mon droit de rétractation dès que la fourniture des contenus numériques aura commencé.",
  },
  trainers: {
    heading: "Nos formateurs",
    at: "Formateur chez {organisation}",
    courses: "Cours de {name}",
    noCourses: "Pas encore de cours publics.",
  },
  course: {
    back: "Tous les cours",
    whatsInside: "Au programme",
    outlineEmpty: "Les leçons de ce cours sont en préparation.",
    price: "Prix",
    oneTime: "Paiement unique",
    freeNote: "Inscription gratuite. Il vous suffit d’un compte.",
    securePayment: "Le paiement est traité en toute sécurité par Stripe.",
  },
  register: {
    subtitle: "Il vous servira à vous connecter et à suivre votre progression.",
    name: "Votre nom",
    submitPaid: "S’inscrire et payer {price}",
    haveAccount: "Vous avez déjà un compte ?",
    signIn: "Se connecter",
    exists: "Un compte existe déjà avec cette adresse e-mail. Veuillez vous connecter pour continuer.",
  },
  access: {
    joinWithAccount:
      "Vous êtes connecté. Continuez comme apprenant chez {organisation} avec votre compte : l’organisation voit votre nom, votre e-mail et votre progression dans ses cours, rien d’autre.",
    joinButton: "Continuer chez {organisation}",
    youHaveIt: "Vous avez ce cours.",
    open: "Ouvrir le cours",
    join: "S’inscrire gratuitement",
    joining: "Inscription…",
    buy: "Acheter pour {price}",
    vatIncluded: "Prix total TTC.",
    vatByCountry: "Prix total TTC. Le taux dépend de votre pays.",
    vatNone: "Prix total. Le vendeur ne facture pas de TVA.",
    redirecting: "Redirection vers la page de paiement…",
    paymentsUnavailable:
      "Le paiement en ligne n’est pas encore disponible. Veuillez contacter {organisation} pour obtenir ce cours.",
    welcomeTitle: "C’est fait !",
    welcomeText: "Votre cours est prêt. Bon apprentissage !",
    start: "Commencer le cours",
    confirming: "Confirmation de votre paiement…",
    confirmingHint: "Cela ne prend généralement que quelques secondes. Veuillez garder cette page ouverte.",
    processingTitle: "Votre paiement est en cours de traitement",
    processingText:
      "Certains moyens de paiement prennent plus de temps, parfois quelques jours. Vous aurez accès automatiquement dès réception du paiement.",
    goHome: "Aller à ma page d’accueil",
    cancelled: "Le paiement a été annulé et rien n’a été débité. Vous pouvez réessayer quand vous le souhaitez.",
    paidSignIn: "Merci pour votre paiement ! Connectez-vous pour ouvrir votre cours.",
  },
  events: {
    heading: "Prochaines sessions en direct",
    meta: "{minutes} min · avec {host}",
    seatsLeft: "{count, plural, one {Encore # place} other {Encore # places}}",
    full: "Complet",
    notFound: "Cette session n’existe pas (ou plus), ou le lien d’invitation n’est plus valable.",
    kicker: "Session en direct",
    about: "De quoi il s’agit",
    noDescription: "Pas encore de description.",
    when: "Quand",
    duration: "Durée",
    minutes: "{count, plural, one {# minute} other {# minutes}}",
    host: "Animée par",
    course: "Cours",
    places: "Places",
    privacy:
      "Vous participez dans votre navigateur, sans rien installer. L’image et le son passent par le propre serveur média de l’organisation ; c’est vous qui décidez d’activer ou non votre caméra.",
    ended: "Cette session est terminée.",
    registered: "Vous êtes inscrit. Nous vous avons envoyé les détails et une entrée de calendrier par e-mail.",
    joinNow: "Rejoindre maintenant",
    openRoom: "Ouvrir la salle d’attente",
    cancel: "Annuler mon inscription",
    register: "S’inscrire",
    registerTitle: "S’inscrire",
    registerSubtitle: "Créez votre compte : il vous permet de participer et de retrouver la session plus tard.",
    book: "Réserver avec obligation de paiement ({price})",
    registerSubmitPaid: "Créer un compte et payer {price}",
    paymentsUnavailable:
      "Le paiement en ligne n’est pas encore disponible. Contactez {organisation} pour réserver cette session.",
    replay: "Enregistrement",
    replaySignIn: "Se connecter pour regarder l’enregistrement",
    recorded: "Cette session est enregistrée.",
    seriesDates: "{count, plural, other {Les # dates}}",
    seriesOneRegistration: "Une inscription vaut pour toutes les dates.",
    cancelled: "Cette session a été annulée.",
  },
  consent: {
    notice:
      "Avec la réservation, {organisation} reçoit votre nom, votre e-mail et votre progression dans ce que vous réservez ; rien qui provienne d’autres organisations.",
  },
  shared: {
    title: {
      course: "Ce que {organisation} obtient pour cette formation",
      event: "Ce que {organisation} obtient pour cette session en direct",
      class: "Ce que {organisation} obtient pour cette classe",
    },
    items: {
      identity: "Votre nom et votre adresse e-mail, la date de votre inscription et celle de votre dernière connexion",
      bookings: "Vos réservations et vos paiements",
      progress: "Votre progression dans les leçons",
      quizzes: "Vos réponses et résultats aux quiz, ainsi que les estimations de compétences associées",
      submissions: "Vos devoirs, avec notes et commentaires",
      labs: "Votre code et ses exécutions dans les exercices de programmation",
      modules:
        "Les informations fournies par les modules du cours et les contenus externes, telles que les notes et le statut d’achèvement",
      policies: "Votre acceptation des conditions générales",
      live: "Votre inscription et votre participation aux sessions en direct, vos messages dans le chat et, lorsque les sous-titres sont activés, ce que vous dites",
      class:
        "Dans la classe : votre nom et votre photo sont visibles par les formateurs et les autres apprenants ; les formateurs voient également vos devoirs",
      mentoring:
        "Si vous bénéficiez d’un accompagnement : les tâches, les étapes clés et le titre de votre espace, ainsi que les thèmes abordés lors de vos rendez-vous (les messages, fichiers et notes restent confidentiels entre vous et votre mentor)",
      certificate: "Votre certificat à la fin de la formation",
      rating: "Une note ou un commentaire que vous donnez",
      forwarding:
        "{organisation} transmet les inscriptions, les validations de formation et les certificats à ses propres systèmes",
    },
    notShared:
      "Non partagés : vos conversations avec l’assistant d’apprentissage IA, les informations que vous lui communiquez à votre sujet et la fréquence de votre utilisation, vos identifiants de connexion, vos notes et messages privés, ainsi que vos activités d’apprentissage avec d’autres organisations.",
  },
} satisfies Widen<typeof en>;
