// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../../en/account/settings";
import type { Widen } from "../../../types";

export default {
  calendar: {
    title: "Calendrier",
    intro:
      "Vos sessions en direct et vos rendez-vous de mentorat apparaissent dans votre propre application de calendrier. Abonnez-vous une seule fois ; les nouveaux rendez-vous et les modifications s’affichent automatiquement.",
    outlook: "Votre organisation ajoute également vos rendez-vous directement dans votre calendrier Outlook.",
    create: "Créer une adresse de calendrier",
    replace: "Nouvelle adresse",
    replaceConfirm:
      "Créer une nouvelle adresse ? L’ancienne cessera de fonctionner, et les calendriers qui y sont abonnés devront utiliser la nouvelle.",
    remove: "Supprimer",
    removeConfirm: "Supprimer l’adresse du calendrier ? Les calendriers abonnés ne recevront plus de rendez-vous.",
    madeHint:
      "Votre adresse personnelle. Elle n’est affichée qu’une seule fois, maintenant ; toute personne qui la possède voit vos rendez-vous. Abonnez-vous en un clic ou copiez-la :",
    address: "Adresse du calendrier",
    subscribe: "S’abonner dans {app}",
    other: "Calendrier Apple et autres",
    active: "Adresse créée le {date}.",
    lastRead: "Dernière récupération le {date}.",
    neverRead: "Aucun calendrier ne l’a encore récupérée.",
  },
  notificationMail: {
    title: "E-mails sur mon apprentissage",
    intro:
      "Vous les voyez toujours dans « Actualités pour vous », sur votre Vue d’ensemble. Ici, vous choisissez lesquelles arrivent aussi par e-mail.",
    graded: "Lorsque mon rendu a été évalué",
    saved: "Enregistré.",
  },
  delivery: {
    title: "Notifications",
    intro: "Comment vous êtes informé de vos formations : rappels, nouvelles formations obligatoires et alertes.",
    default: "Selon les paramètres définis par mon organisation",
    email: "E-mail",
    saved: "Enregistré.",
  },
  photo: {
    title: "Photo de profil",
    hint: "Affichée aux membres de votre organisation, par exemple à côté de votre nom. Un recadrage carré est effectué automatiquement.",
    upload: "Importer une photo",
    replace: "Modifier la photo",
    remove: "Supprimer la photo",
    uploading: "Importation en cours…",
    saved: "Photo enregistrée.",
  },
  trainer: {
    listed: "Affiché sur la page de l’organisation",
    notListed: "Non répertorié",
    title: "Profil public de formateur",
    hint: "Permettez aux utilisateurs de vous trouver sur la page publique des cours de votre organisation.",
    listedHint:
      "Vous pouvez être sélectionné pour apparaître sur la page publique de votre organisation, avec votre propre page de profil et vos cours publics. Ce sont vos administrateurs qui décident qui y apparaît. Vous pouvez désactiver cette option à tout moment.",
    headline: "Titre court",
    headlineHint: "Une ligne, par exemple « Formateur en secourisme depuis 2012 ».",
    bio: "À propos de moi",
    photoPrivate:
      "Votre photo n’est pas publique ; ce sont donc vos initiales qui s’affichent à la place. Vous pouvez modifier cela dans la rubrique « Photo de profil ».",
    view: "Afficher mon profil public",
  },
  voice: {
    title: "Ma voix",
    hint: "La voix qui vous lit à haute voix les réponses du mentor IA, parmi les voix disponibles dans votre langue ({language}).",
    fallbackOrganisation:
      "Aucune des voix de votre organisation ne parle {language} ; les assistants s’adressent donc à vous en anglais. Le portail reste en {language}.",
    fallbackPlatform:
      "Aucune des voix de la plateforme ne parle encore {language} ; les assistants s’adressent donc à vous en anglais. Le portail reste en {language}.",
    voice: "Voix",
    automatic: "Automatique",
    automaticIs: "Automatique ({name})",
    typedHint: "Saisissez le nom d’une voix du fournisseur. Champ vide : {automatic}.",
    moodsNote: "Le ton suit la tâche : le mentor IA lit avec chaleur lorsque la voix le permet.",
    toneNote: "La voix trouve d’elle-même le ton juste.",
    saved: "Voix enregistrée.",
    saving: "Enregistrement en cours…",
    sample: "Écouter",
    loadingSample: "Chargement en cours…",
    stop: "Arrêter",
    limited:
      "La synthèse vocale utilise actuellement un ancien modèle Mistral qui ne propose que quelques voix (aucune en allemand). D’autres voix, y compris en allemand, seront disponibles lorsque les administrateurs choisiront le modèle Voxtral TTS 3.",
    sampleHint: "Lit une courte phrase dans votre langue avec la voix choisie ; rien n’est enregistré.",
    unavailable: {
      ai_not_offered:
        "Votre organisation ne vous propose pas le compagnon d’apprentissage IA ; aucune voix ne vous fait donc la lecture non plus.",
      no_voice_organisation:
        "Aucune voix ne vous fait encore la lecture : votre organisation n’a pas configuré la synthèse vocale sous Gérer → Intégrations → IA (tâche « Voix du mentor IA » ou « Narration (studio de cours) »).",
      no_voice_platform:
        "Aucune voix ne vous lit encore le texte : la plateforme n’a pas configuré la synthèse vocale sous Platform → AI, ou l’IA de la plateforme est désactivée.",
    },
    saveFirst: "Enregistrez d’abord pour écouter la nouvelle voix.",
    playBlocked: "Votre navigateur n’a pas lu l’extrait. Cliquez à nouveau.",
  },
  learning: {
    title: "Pour votre compagnon d’apprentissage IA",
    hint: "Plus votre compagnon d’apprentissage en sait sur vous, mieux il pourra adapter ses explications et ses exemples à vos besoins. Toutes ces informations sont facultatives.",
    level: "Votre niveau de connaissances",
    levelNone: "Non spécifié",
    levels: {
      beginner: "Débutant",
      intermediate: "Intermédiaire",
      advanced: "Avancé",
      expert: "Expert",
    },
    interests: "Centres d’intérêt",
    interestsHint:
      "Par exemple, des thèmes, des loisirs ou des secteurs d’activité dont pourraient provenir les exemples.",
    background: "Connaissances préalables et parcours",
    backgroundHint: "Par exemple, votre métier, votre formation ou ce que vous savez déjà faire.",
    privacy:
      "Ces informations sont transmises au service d’IA avec vos questions ; votre nom et votre adresse e-mail ne le sont pas. Vous pouvez les modifier ou les supprimer à tout moment.",
  },
  tokens: {
    title: "Jetons d’accès pour les assistants IA",
    hint: "Confiez la gestion d’Academy à un assistant IA tel que Claude via le Model Context Protocol (MCP). Il peut effectuer toutes les actions que vous pouvez réaliser sur le portail, en fonction de votre rôle, et toutes ces actions sont consignées dans le journal d’activité.",
    name: "Nom",
    namePlaceholder: "Claude sur mon ordinateur portable",
    expires: "Expiration",
    days30: "Dans 30 jours",
    days90: "Dans 90 jours",
    days365: "Dans un an",
    never: "Jamais",
    create: "Créer un jeton",
    agentsOff: "Impossible tant que {organisation} a désactivé les agents IA.",
    created: "Copiez ce jeton dès maintenant. Vous ne pourrez plus le consulter par la suite.",
    copy: "Copier",
    copied: "Copié",
    serverUrl: "Adresse du serveur",
    setupTitle: "Comment se connecter",
    setupMeta: "Adresse du serveur, Claude Code et autres clients MCP",
    setupServer: "Copiez l’adresse du serveur pour votre assistant.",
    setupClaudeCode: "Claude Code : exécutez cette commande dans un terminal.",
    setupCodex:
      "Codex (CLI, extension IDE ou application) : ajoutez ceci à ~/.codex/config.toml, puis définissez le jeton dans la variable d’environnement ACADEMY_TOKEN avant de lancer Codex.",
    setupOther:
      "Autres clients MCP : ajoutez un serveur HTTP Streamable avec cette adresse, puis envoyez le jeton dans l’en-tête « Authorization: Bearer … ».",
    none: "Aucun jeton d’accès pour le moment.",
    lastUsed: "Dernière utilisation {when}",
    neverUsed: "Jamais utilisé",
    expiresOn: "Expire le {date}",
    noExpiry: "Sans date d’expiration",
    revoke: "Révoquer",
    revokeConfirm: "Révoquer « {name} » ? Les assistants qui l’utilisent perdent immédiatement l’accès.",
    revoked: "Jeton révoqué.",
    keepSafe:
      "Considérez un jeton comme un mot de passe : toute personne qui en dispose peut agir à votre place. Révoquez les jetons que vous n’utilisez plus.",
    readOnly: "Lecture seule",
    readOnlyHint:
      "L’assistant ne voit que les outils en lecture seule et ne peut rien modifier, même si votre rôle le permettrait.",
    orgReadOnly:
      "{organisation} n’autorise de toute façon les agents IA qu’en lecture seule : tant que c’est le cas, chaque jeton ne fait que lire, quel que soit votre choix ici.",
    confirmHint: "Un jeton peut agir en votre nom : confirmez donc qu’il s’agit bien de vous avant d’en créer un.",
    password: "Votre mot de passe",
    code: "Code de votre application d’authentification",
    recentSignIn:
      "Votre compte n’a pas de mot de passe : reconnectez-vous (par lien e-mail ou clé d’accès) moins de dix minutes avant, ou confirmez avec une clé d’accès.",
    withPasskey: "Créer avec une clé d’accès",
    readOnlyBadge: "lecture seule",
    toolsets:
      "L’assistant voit d’abord les outils des domaines correspondant à vos rôles et trouve les autres à l’aide de « search_tools ». Ajoutez ?toolsets=learn,teach ou ?toolsets=all à l’adresse pour choisir vous-même les domaines.",
  },
  passwordOutdated:
    "Votre mot de passe ne respecte pas les nouvelles règles. Veuillez en choisir un nouveau ci-dessous.",
  twoFactorRequired:
    "En tant qu’administrateur, vous devez utiliser la connexion en deux étapes. Veuillez la configurer ci-dessous.",
  twoFactorDue:
    "Les administrateurs doivent utiliser la connexion en deux étapes. Configurez-la avant le {date}, sinon vos droits d’administrateur seront suspendus jusqu’à ce que vous l’ayez fait.",
  twoFactorPaused:
    "Vos droits d’administrateur sont suspendus jusqu’à ce que vous configuriez la connexion en deux étapes (une application d’authentification ou une clé d’accès).",
  twoFactorSetUp: "La configurer maintenant",
  passkeyMove:
    "Cette plateforme a changé d’adresse. Vos clés d’accès ont été créées pour l’ancienne adresse, et certains navigateurs ne les acceptent plus ici. Ajoutez une nouvelle clé d’accès ou configurez une application d’authentification afin de pouvoir toujours vous connecter.",
  passkeyMoveSetUp: "Ajouter une nouvelle clé d'accès ou une application",
  twoFactor: {
    title: "Connexion en deux étapes",
    hint: "Après avoir saisi votre mot de passe ou cliqué sur un lien envoyé par e-mail, vous devez également saisir un code provenant d’une application d’authentification installée sur votre téléphone (par exemple, Google Authenticator ou Microsoft Authenticator). Même une personne qui aurait découvert votre mot de passe ne pourrait pas accéder à votre compte.",
    on: "Activé",
    off: "Désactivé",
    setUp: "Configurer avec une application d’authentification",
    step1: "Ouvrez votre application d’authentification et ajoutez un compte.",
    step2: "Scannez le code QR ou saisissez la clé affichée à côté.",
    step3: "Saisissez le code à 6 chiffres affiché par l’application.",
    qrAlt: "Code QR pour votre application d’authentification",
    manual: "Vous ne parvenez pas à scanner ? Saisissez cette clé :",
    code: "Code de l’application",
    turnOn: "Activer",
    enabled: "La connexion en deux étapes est activée.",
    saveCodes:
      "Conservez ces codes de récupération dans un endroit sûr (un gestionnaire de mots de passe ou sur papier). Si vous perdez votre téléphone, chaque code vous permet de vous connecter une seule fois. Ils ne s’afficheront plus par la suite.",
    copy: "Copier",
    download: "Télécharger",
    saved: "Je les ai enregistrés",
    codesLeft:
      "{count, plural, =0 {Vous n’avez plus aucun code de récupération. Créez-en de nouveaux.} other {Il vous reste # codes de récupération.} one {Il vous reste # code de récupération.}}",
    confirmCode: "Code actuel",
    confirmCodeHint: "Depuis votre application d’authentification ou un code de récupération.",
    newCodes: "Générer de nouveaux codes de récupération",
    turnOff: "Désactiver la connexion en deux étapes",
    disabled: "La connexion en deux étapes est désactivée.",
  },
  passkeyOffer: {
    title: "Souhaitez-vous configurer une clé d’accès pour cet appareil ?",
    text: "Vous vous connecterez alors avec votre empreinte digitale, votre visage ou le code PIN de votre appareil, sans mot de passe ni téléphone. Vos autres clés d’accès restent actives ; nous vous envoyons un e-mail de confirmation.",
    required:
      "En tant qu’administrateur, vous avez besoin d’une deuxième étape de connexion. Une clé d’accès sur cet appareil en tient lieu : vous vous connectez alors avec votre empreinte digitale, votre visage ou le code PIN de l’appareil. Par sécurité, nous vous enverrons un e-mail.",
    code: "Code de votre application d’authentification",
    setUp: "Configurer la clé d’accès",
    later: "Plus tard",
    never: "Pas sur cet appareil",
    done: "La clé d’accès pour cet appareil est configurée. La prochaine fois, choisissez « Se connecter avec une clé d’accès ».",
    alreadyHere:
      "Cet appareil dispose déjà d’une clé d’accès pour votre compte. La prochaine fois, choisissez « Se connecter avec une clé d’accès ».",
  },
  passkeys: {
    title: "Clés d’accès",
    hint: "Connectez-vous sans mot de passe, à l’aide de votre empreinte digitale, de votre visage ou du code PIN de votre appareil. Les clés d’accès ne peuvent pas être dérobées par hameçonnage et ne nécessitent aucun code supplémentaire. Une clé d’accès fonctionne sur l’appareil sur lequel vous la créez (avec un compte Google ou Apple, ainsi que sur les autres appareils associés à ce compte). Sur un autre ordinateur, connectez-vous à l’aide de votre téléphone via le code QR, ou ajoutez-y également une clé d’accès.",
    added: "Ajoutée le {date}",
    lastUsed: "dernière utilisation le {date}",
    neverUsed: "pas encore utilisée",
    rename: "Renommer",
    renamePrompt: "Nom de cette clé d’accès",
    remove: "Supprimer",
    removeConfirm: "Supprimer la clé d’accès « {name} » ? Vous ne pourrez plus vous connecter avec celle-ci.",
    add: "Ajouter une clé d’accès",
    addedOk: "Clé d’accès ajoutée. La prochaine fois, sélectionnez « Se connecter avec une clé d’accès ».",
    unsupported:
      "Ce navigateur ne prend pas en charge les clés d’accès. Veuillez utiliser une version à jour de Chrome, Edge, Safari ou Firefox.",
    none: "Aucun passkey ajouté",
  },
  delete: {
    title: "Supprimer le compte",
    hint: "Désactive votre compte immédiatement et le supprime, avec vos données dans toutes les organisations dont vous êtes membre, 48 heures plus tard. D'ici là, le lien de l'e-mail de confirmation annule la suppression. Les données que vos organisations doivent conserver, comme les formations obligatoires terminées, restent sans votre nom. Téléchargez vos données avant si vous souhaitez une copie.",
    word: "supprimer",
    typeWord: "Tapez « {word} » pour confirmer",
    password: "Votre mot de passe",
    code: "Code de votre application d’authentification (ou code de récupération)",
    recentSignIn:
      "Si vous n’avez pas de mot de passe, reconnectez-vous (par lien e-mail ou clé d’accès) moins de dix minutes avant la suppression.",
    submit: "Supprimer mon compte",
    confirm:
      "Désactiver votre compte maintenant et le supprimer avec vos données dans toutes les organisations dans 48 heures ?",
    companyAccount:
      "Votre organisation gère ce compte via sa connexion entreprise. Ses administrateurs le suppriment lorsque cela est nécessaire.",
    noAccount: "Cet identifiant est géré par votre plateforme d’apprentissage.",
    scheduled:
      "Votre compte est désactivé et sera supprimé définitivement le {date}. D'ici là, le lien de l'e-mail que nous venons d'envoyer annule la suppression.",
    leave: "Fermer",
  },
  deletionCancel: {
    title: "Conserver votre compte",
    working: "Un instant : nous annulons la suppression.",
    done: "Votre compte est conservé. Vous pouvez vous reconnecter.",
    failed: "La suppression n'a pas pu être annulée : le lien a expiré ou a déjà été utilisé.",
    signIn: "Se connecter",
  },
  address: {
    title: "Adresse postale",
    hint: "Pour les kits de matériel de vos classes. Elle est stockée de façon chiffrée ; les formateurs de votre classe ne la consultent que pour vous envoyer un kit, et chaque consultation est répertoriée ici.",
    name: "Nom figurant sur le colis",
    line1: "Rue et numéro",
    line2: "Ligne 2 de l’adresse",
    postalCode: "Code postal",
    city: "Ville",
    country: "Pays (2 lettres, ex. DE)",
    save: "Enregistrer l’adresse",
    saved: "Adresse enregistrée.",
    remove: "Supprimer l’adresse",
    removeConfirm: "Souhaitez-vous supprimer votre adresse postale ?",
    removed: "Adresse supprimée.",
    reads: "Consultée {n} fois",
    none: "Non défini",
    purposes: {
      kit_packing: "préparation d’un kit",
      kit_export: "liste d’expédition d’un kit",
    },
  },
  lmsLinks: {
    title: "Plateformes d'apprentissage",
    meta: "{count, plural, =0 {aucune liée} one {# liée} other {# liées}}",
    waiting: "{count, plural, one {# demande vous attend} other {# demandes vous attendent}}",
    hint: "Liez une plateforme d'apprentissage (Moodle, Canvas …) à ce compte avec le code d'un cours que vous y avez ouvert. Chaque lancement ultérieur depuis celle-ci vous demande d'abord ici.",
    request: "« {course} » de {organisation} a été ouvert depuis votre plateforme d'apprentissage liée. Est-ce vous ?",
    yes: "Oui, c'est moi",
    no: "Non",
    code: "Code de liaison",
    add: "Lier",
    blocked: "bloquée",
    remove: "Supprimer",
  },
} satisfies Widen<typeof en>;
