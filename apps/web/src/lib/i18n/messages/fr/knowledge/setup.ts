// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../../en/knowledge/setup";
import type { Widen } from "../../../types";

export default {
  title: "Sources de connaissances",
  settingsFold: "Activé : qui peut l’utiliser, restrictions, notifications",
  subtitle:
    "Connectez vos serveurs de fichiers, SharePoint, S3 et d’autres sources. Les documents sont lus et catalogués ; le portail ne conserve que ce qu’il en tire, jamais les originaux.",
  off: "La plateforme ne les a pas encore autorisées pour votre organisation. Demandez-le aux administrateurs de la plateforme.",
  offTitle: "Les sources de connaissances ne sont pas autorisées",
  offWhat:
    "Avec les sources de connaissances, Academy lit les documents de votre organisation (serveurs de fichiers, SharePoint et OneDrive, Confluence, Google Drive, S3), conserve les autorisations de chacun d’eux et permet aux formateurs d’en tirer des ébauches de cours, et à chacun de poser des questions à leur sujet.",
  settings: {
    offTitle: "Les sources de connaissances sont désactivées",
    allowedHint:
      "La plateforme autorise les sources de connaissances pour votre organisation. Activez-les pour ajouter des connecteurs et des sources. Ces limites s’appliquent :",
    switchOn: "Activer les sources de connaissances",
    onTitle: "Les sources de connaissances sont activées",
    limitsHint: "Ce que votre organisation occupe, et ses limites (fixées par la plateforme).",
    switchOff: "Désactiver",
    switchOffConfirm:
      "Désactiver les sources de connaissances ? Les connecteurs sont refusés ; ce qui a été traité reste jusqu’à ce que vous le supprimiez.",
    documents: "Documents",
    storage: "Stockage",
    fileReads: "Fichiers lus aujourd’hui",
  },
  kitTopics: {
    title: "Thèmes de la fabrique de cours",
    none: "Aucun choisi : chaque thème interne de la fabrique de cours lit cette source, aucun thème pour des cours publics.",
    chosen:
      "Seuls les thèmes choisis lisent cette source. Dans un thème pour des cours publics, les documents déclarés comme votre propre matériel ou sous licence de conservation peuvent être cités ; tout le reste est formulé avec ses propres mots.",
    empty: "La fabrique de cours n'a pas encore de thèmes.",
    path: {
      org_internal: "interne",
      org_public: "cours publics",
    },
  },
  uploads: {
    copyProtectedConfirm: "Confirmer les droits et renvoyer",
    pageTitle: "Déposer des fichiers",
    pageIntro:
      "Apportez votre propre matériel dans les connaissances de votre organisation : des fichiers isolés ou un dossier entier. Chaque fichier est vérifié, lu puis supprimé ; seul le texte lu est conservé.",
    off: "Les sources de connaissances ne sont pas activées pour votre organisation. Demandez à un administrateur.",
    title: "Déposer des fichiers",
    introAdmin:
      "Des fichiers ou un dossier entier vont dans l'espace de dépôt choisi. Chaque fichier est analysé (logiciels malveillants, contenu actif), lu puis supprimé aussitôt ; le texte lu est analysé comme tout document.",
    introTrainer:
      "Des fichiers ou un dossier entier vont dans l'espace de dépôt choisi. Chaque fichier est analysé (logiciels malveillants, contenu actif), lu puis supprimé aussitôt. Le texte lu attend un administrateur : il n'est utilisé qu'après approbation et il est supprimé si personne ne décide dans les {days} jours. Vous recevez un e-mail dans tous les cas.",
    area: "Espace de dépôt",
    rights: "De quel matériel s'agit-il ?",
    origin: {
      licensed_analysis: "Pour analyse uniquement – supprimé après approbation",
      own: "Permanent – notre propre matériel",
      licensed_permanent: "Permanent – la licence permet de le conserver",
    },
    originShort: {
      licensed_analysis: "Analyse seule",
      own: "Propre",
      licensed_permanent: "Sous licence",
    },
    originHint: {
      licensed_analysis:
        "Pour un matériel que vous pouvez seulement exploiter, comme un livre acheté ou une norme. Son texte est supprimé au plus tard après {days} jours.",
      own: "Le matériel propre de votre organisation. Son texte reste jusqu'à ce que vous le supprimiez ou déposiez une nouvelle version.",
      licensed_permanent:
        "Un matériel sous licence dont la licence permet la conservation et l'exploitation. Son texte reste jusqu'à ce que vous le supprimiez ; indiquez ce qui prouve la licence.",
    },
    proof: "Preuve de licence",
    proofHint:
      "En quelques mots, par ex. le contrat avec son numéro et sa date, ou l'endroit où la licence le précise.",
    declaration:
      "Nous confirmons que ce matériel nous appartient ou que nous disposons d'une licence pour le conserver et l'exploiter durablement. Cette responsabilité nous incombe.",
    notice:
      "Les fichiers déposés ne sont jamais conservés : chacun est supprimé juste après sa lecture. Les données personnelles, les logiciels malveillants et le contenu actif (macros, scripts) ne sont pas repris.",
    chooseFiles: "Choisir des fichiers",
    chooseFolder: "Choisir un dossier",
    start: "{count, plural, one {Déposer # fichier} other {Déposer # fichiers}}",
    sending: "Dépôt en cours…",
    clear: "Vider la liste",
    summary: "{done} sur {total} envoyés, {refused} refusés",
    waiting: "En attente",
    held: "Attend un administrateur",
    all: "Fichiers déposés",
    mine: "Mes dépôts",
    keepNotice:
      "Le matériel propre et sous licence reste jusqu'à sa suppression ici ; le matériel pour analyse uniquement est supprimé au plus tard après {days} jours. La suppression retire aussitôt tout ce qui a été lu du fichier ; les sauvegardes expirent selon les engagements du service de sauvegarde souscrit.",
    none: "Rien n'a encore été déposé.",
    deleteConfirm: "Supprimer « {name} » et tout ce qui en a été lu ?",
    heldUntil: "attend jusqu'au {date}",
    deletedOn: "supprimé le {date}",
    heldTitle: "Dépôts en attente de décision",
    heldIntro:
      "Les dépôts des formateurs sont lus mais ne sont utilisés qu'après approbation d'un administrateur. Consultez le texte lu, puis approuvez ou refusez ; les dépôts sans décision sont supprimés après {days} jours. Le formateur est informé par e-mail.",
    heldNone: "Aucun dépôt n'attend de décision.",
    look: "Consulter et décider",
    more: "D'autres passages suivent ; voici les premiers.",
    note: "Note (facultative, pour le journal)",
    approve: "Approuver",
    reject: "Refuser et supprimer",
    noAreas: "Il n'y a pas encore d'espace de dépôt. Demandez à un administrateur d'en créer un.",
    noAreasAdmin: "Commencez par créer une zone de téléchargement, dans « Zones de téléchargement ».",
    parts: {
      upload: "Téléversement",
      held: "En attente d'une décision",
    },
    areas: {
      title: "Espaces de dépôt",
      intro:
        "Un espace de dépôt accueille des fichiers déposés avec son propre public : toute l'organisation ou des classes choisies.",
      add: "Ajouter un espace de dépôt",
      name: "Nom",
      nameHint: "par ex. Processus, Formation sécurité, Directives",
      classes: "{count, plural, one {# classe} other {# classes}}",
      documents: "{count, plural, one {# document} other {# documents}}",
      deleteConfirm: "Supprimer l'espace de dépôt « {name} » et tout ce qui a été lu de ses fichiers ?",
    },
  },
  tabs: {
    privacy: "Protection des données",
    uploads: "Dépôts",
    connectors: "Connecteurs",
    sources: "Sources",
    documents: "Documents",
    review: "Vérification",
    topics: "Thèmes",
    access: "Domaines d’accès",
  },
  common: {
    save: "Enregistrer",
    saving: "Enregistrement…",
    cancel: "Annuler",
    delete: "Supprimer",
    edit: "Modifier",
    close: "Fermer",
    loading: "Chargement…",
    choose: "Choisir…",
    onePerLine: "Un par ligne.",
    previous: "Précédent",
    next: "Suivant",
  },
  connectors: {
    intro:
      "Un connecteur est le point de connexion à un type de source. Exécutez-le là où se trouvent vos sources (serveurs de fichiers, systèmes internes), ou laissez le portail l’exécuter pour les sources cloud. Les deux fonctionnent de la même manière.",
    empty: "Aucun connecteur pour l’instant.",
    add: "Ajouter un connecteur",
    kind: "Type",
    other: "Autre connecteur",
    otherHint:
      "Un connecteur qui ne figure pas ici, p. ex. développé par votre équipe ; il se décrit lui-même lorsqu’il se connecte.",
    otherType: "Son identifiant (tel que dans son manifeste)",
    mode: "Où il s’exécute",
    modeCustomer: "Dans votre organisation",
    modeCustomerHint:
      "Les identifiants restent auprès du connecteur ; il se connecte uniquement vers le portail. Nécessaire pour les serveurs de fichiers et les systèmes internes.",
    modeHosted: "Exécuté par le portail",
    modeHostedHint: "Rien à installer. Les identifiants sont stockés chiffrés avec la clé de votre organisation.",
    hostedUnavailable: "Non disponible pour ce connecteur ou sur ce portail.",
    name: "Nom",
    create: "Ajouter",
    online: "En ligne",
    offline: "Hors ligne",
    revoked: "Bloqué",
    missing: "{count, plural, one {# paramètre manquant} other {# paramètres manquants}}",
    missingList: "Manquant : {fields}.",
    lastSeen: "Vu pour la dernière fois {time}",
    neverSeen: "Pas encore connecté",
    version: "Version {version}",
    host: "sur {host}",
    sources: "{count, plural, =0 {Aucune source} one {# source} other {# sources}}",
    tokenTitle: "Jeton du connecteur",
    tokenOnce:
      "Affiché uniquement maintenant. Le connecteur s’en sert pour s’authentifier ; s’il est perdu, créez-en un nouveau.",
    copy: "Copier",
    copied: "Copié",
    tokenDone: "Terminé",
    runDocker: "Démarrez-le en tant que conteneur (avec le partage ou les dossiers montés en lecture seule) :",
    runNode:
      "Ou exécutez son fichier unique avec Node.js 26 ou une version ultérieure et ces paramètres : {env}. Voir docs/connectors.md.",
    localField: "Défini là où le connecteur s’exécute ({env}).",
    localSet: "Défini sur le connecteur",
    localMissing: "Non défini sur le connecteur",
    secretSet: "Défini. Laissez vide pour le conserver.",
    settings: "Paramètres",
    saved: "Paramètres enregistrés.",
    test: "Tester",
    testing: "Test en cours…",
    testOk: "Fonctionne : {account}",
    renew: "Nouveau jeton",
    renewConfirm:
      "Créer un nouveau jeton ? L’ancien cesse immédiatement de fonctionner ; redémarrez le connecteur avec le nouveau.",
    revoke: "Bloquer",
    revokeConfirm:
      "Bloquer le connecteur ? Il est déconnecté et ne peut plus s’authentifier tant qu’il n’a pas reçu un nouveau jeton.",
    removeConfirm: "Supprimer {name} ? Ses sources et tout ce qui en a été tiré sont également supprimés.",
  },
  sources: {
    intro:
      "Une source est ce que lit un connecteur : un dossier, une bibliothèque de documents, un bucket. Choisissez ce qui y entre, pour qui et à quelle fréquence la synchronisation a lieu.",
    empty: "Aucune source pour l’instant.",
    add: "Ajouter une source",
    needsConnector:
      "Ajoutez d’abord un connecteur ; un connecteur dans votre organisation doit s’être connecté au moins une fois.",
    connector: "Connecteur",
    name: "Nom",
    browseOffline: "Les dossiers peuvent être choisis en direct dès que le connecteur est en ligne.",
    contentPolicy: "Ce qui quitte la source",
    policy: {
      files_allowed: "Fichiers autorisés",
      markdown_only: "Texte uniquement",
    },
    policyHint: {
      files_allowed: "Le portail lit lui-même les fichiers PDF et Office et les supprime aussitôt après.",
      markdown_only:
        "Les fichiers sont lus à côté du connecteur (avec un lecteur de documents sur place) ; seul leur texte parvient au portail.",
    },
    audience: "Pour qui",
    audienceAll: "Toute l’organisation",
    audienceClasses: "Classes choisies",
    noClasses: "Il n’y a pas encore de classes.",
    interval: "Synchronisation",
    everyHours:
      "{hours, plural, one {toutes les heures} =24 {chaque jour} =168 {chaque semaine} other {toutes les # heures}}",
    paused: "En pause",
    pause: "Mettre en pause",
    resume: "Reprendre",
    sync: "Synchroniser maintenant",
    syncAsked: "Le connecteur la synchronise maintenant.",
    fullSync: "Tout resynchroniser",
    fullSyncHint:
      "Relit toute la source, pas seulement les changements – par exemple après l’élargissement d’un filtre de fichiers. Les documents inchangés ne sont pas réanalysés.",
    fullSyncAsked: "Le connecteur relit maintenant toute la source.",
    lastSync: "Synchronisée {time}",
    neverSynced: "Pas encore synchronisée",
    documents: "{count, plural, one {# document} other {# documents}}",
    run: {
      ok: "Dernière synchronisation réussie",
      partial: "Dernière synchronisation partiellement échouée",
      failed: "Dernière synchronisation échouée",
    },
    runErrors: "{count, plural, one {# problème} other {# problèmes}} lors de la dernière synchronisation",
    removeConfirm:
      "Supprimer {name} ? Tout ce qui en a été tiré est supprimé ; la source elle-même n’est pas modifiée.",
  },
} satisfies Widen<typeof en>;
