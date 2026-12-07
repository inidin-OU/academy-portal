// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/portal";
import type { Widen } from "../../types";

export default {
  notes: {
    title: "Mes notes",
    subtitle: "Toutes les notes prises dans vos cours, y compris les cours terminés. Vous seul les voyez.",
    search: "Rechercher dans mes notes",
    course: "Cours",
    allCourses: "Tous les cours",
    export: "Télécharger en Markdown",
    fileName: "mes-notes",
    open: "Ouvrir dans la leçon",
    empty:
      "Aucune note pour l’instant. Prenez des notes dans une leçon avec « Mes notes » dans le panneau latéral ; elles apparaissent toutes ici.",
    count: "{count, plural, =0 {Aucune note ne correspond} one {# note} other {# notes}}",
  },
  classes: {
    creative: "Creative Space de la classe",
    openTitle: "Classes ouvertes",
    openHint: "Classes publiques de cette organisation que vous pouvez rejoindre.",
    viaCourse: "Rejointe via votre inscription au cours « {course} ».",
    join: "Rejoindre la classe",
    title: "Mes classes",
    subtitle:
      "Les classes dont vous faites partie : leurs cours, votre progression et les personnes qui apprennent avec vous.",
    empty: "Vous n’êtes encore dans aucune classe. Votre formateur ou votre organisation vous y inscrit.",
    youTeach: "Vous enseignez",
    teachers: "Avec {names}",
    learnerCount: "{count, plural, one {# apprenant} other {# apprenants}}",
    courseCount: "{count, plural, one {# cours} other {# cours}}",
    courses: "Cours de la classe",
    coursesTab: "Cours",
    peopleTab: "Personnes",
    noCourses: "Aucun cours n’a encore été attribué à cette classe.",
    done: "Terminé",
    overdue: "En retard",
    percent: "{percent} % fait",
    due: "à terminer d’ici le {date}",
    teachersTitle: "Formateurs",
    learnersTitle: "Apprenants ({count})",
    you: "Vous",
    group: {
      title: "Créer un groupe d’étude",
      hint: "Travaillez ensemble sur vos cours : un groupe a des documents partagés et une discussion. Les personnes choisies en font partie tout de suite.",
      name: "Nom du groupe",
      defaultName: "Groupe d’étude {name}",
      description: "Groupe d’étude de la classe {name}",
      who: "Qui participe",
      create:
        "{count, plural, =0 {Créer le groupe} one {Créer le groupe avec # personne} other {Créer le groupe avec # personnes}}",
    },
  },
  downloads: {
    title: "Téléchargements",
    subtitle: "Tous les fichiers de vos cours, sessions en direct et mentorat, au même endroit.",
    empty:
      "Aucun fichier pour l’instant. Les supports de vos cours, les fichiers partagés dans les sessions en direct auxquelles vous avez participé et ceux de votre mentorat apparaissent ici.",
    search: "Rechercher des fichiers",
    from: "Source",
    allSources: "Toutes les sources",
    count: "{count, plural, =0 {Aucun fichier ne correspond} one {# fichier} other {# fichiers}}",
    by: "de {name}",
    sources: {
      course: "Cours",
      live: "Session en direct",
      mentoring: "Mentorat",
    },
    handouts: {
      title: "Supports de cours",
      editorHint:
        "Fichiers à télécharger pour les apprenants du cours : fiches, diapositives en PDF, listes de contrôle. Ils les trouvent aussi sous Téléchargements.",
      add: "Ajouter des fichiers",
      uploading: "Importation… {percent} %",
      none: "Aucun support pour l’instant.",
      deleteConfirm:
        "Supprimer « {name} » ? Vous pouvez restaurer le fichier depuis la corbeille pendant 30 jours ; les administrateurs peuvent le faire pendant 60 jours.",
      tooLarge: "« {name} » dépasse 100 Mo.",
    },
  },
  courses: {
    title: "Mes cours",
    search: "Rechercher mes cours",
    noMatch: "Aucun cours ne correspond à votre recherche.",
    subtitle: "Ce que vous apprenez, ce que vous avez terminé et une archive des cours qui ne vous sont plus ouverts.",
    tabs: {
      active: "En cours",
      done: "Terminés",
      archived: "Archive",
    },
    empty: {
      active:
        "Aucun cours en cours. Les cours qui vous sont attribués ou ouverts à toute votre organisation apparaissent ici.",
      done: "Vous n’avez pas encore terminé de cours.",
      archived: "L’archive est vide.",
    },
    notOpen: "N’est plus disponible",
    completedOn: "Terminé le {date}",
    lastActive: "Dernière activité le {date}",
    notStarted: "Pas encore commencé",
    notes: "{count, plural, one {# note} other {# notes}}",
    archiveHint:
      "Ces cours ont été archivés ou ne vous sont plus attribués. Vos notes restent les vôtres : vous les trouvez sous Notes.",
  },
  agents: {
    title: "Connecter votre propre agent IA",
    intro:
      "Utilisez Claude, Codex, ChatGPT ou un autre agent IA compatible MCP avec votre Academy : si vous êtes apprenant, il lit vos cours, notes et messages et vous aide à planifier et à apprendre ; si vous êtes formateur ou administrateur, il crée des cours et mène votre travail avec vous. L’agent fonctionne de votre côté, sur votre appareil ou dans votre propre compte chez son fournisseur, et agit avec exactement vos droits.",
    address: "Adresse d’Academy pour votre agent (serveur MCP)",
    howClaude:
      "Claude (claude.ai ou l’application de bureau) : Personnaliser → Connecteurs → Ajouter → Ajouter un connecteur personnalisé, collez l’adresse.",
    howChatGpt: "ChatGPT : Paramètres → Connecteurs (mode développeur) → Créer, collez l’adresse, connexion « OAuth ».",
    howClaudeCode: "Claude Code sur votre ordinateur : lancez la commande ci-dessous.",
    howCodex:
      "Codex (CLI, extension IDE ou application) : exécutez la première commande, puis la seconde, qui ouvre l’Academy dans votre navigateur pour vous connecter.",
    howConsent:
      "Votre agent ouvre Academy : connectez-vous et cliquez sur « Autoriser ». C’est tout, aucune clé à copier.",
    connected: "Agents connectés",
    howTitle: "Comment connecter un agent",
    howMeta: "Claude, ChatGPT, Claude Code, Codex",
    none: "Aucun agent connecté pour l’instant.",
    since: "connecté le {date}",
    disconnect: "Déconnecter",
    disconnectConfirm: "Déconnecter « {name} » ? L’accès prend fin immédiatement.",
    skills: {
      title: "Compétences pour votre assistant",
      intro:
        "Les compétences enseignent à Claude ou à Codex comment travailler dans l’Academy pour vos rôles : quelles étapes suivre, quelles questions vous poser en premier, ce qui a un coût. Téléchargez le pack destiné à votre assistant et installez-le une seule fois ; il contient l’adresse de l’Academy, mais jamais de mot de passe ni de clé.",
      yours: "Vos compétences",
      names: {
        basics: "Notions de base",
        learner: "Apprentissage",
        trainer: "Enseignement",
        mentor: "Accompagnement",
        admin: "Administration",
        hr: "Développement des compétences",
        finance: "Finances",
      },
      about: {
        basics: "Comment travailler en toute sécurité à l’Academy, pour tous",
        learner: "cours, forfaits, exercices pratiques, ateliers, certificats et messages",
        trainer:
          "Créer des cours à partir de vos supports, cours, sessions en direct, notation ; construire et suivre les kits thématiques de la fabrique de cours, décider et lancer des tâches",
        mentor: "plans de mentorat, créneaux, forfaits et ressources partagées",
        admin: "personnes, rôles, équipes, connexion, intégrations, connaissances et sécurité",
        hr: "formations obligatoires, dossiers, emploi, compétences et automatisation",
        finance: "Planification, modules complémentaires, ventes, bons d’achat et paiements",
      },
      download: {
        claude: "Télécharger pour Claude",
        codex: "Télécharger pour Codex",
      },
      version: "Version {version}",
      updated:
        "Vos compétences ont changé depuis votre dernier téléchargement (nouveaux rôles ou version plus récente de Academy). Téléchargez-les à nouveau et remplacez les anciennes.",
      howTitle: "Comment installer",
      howMeta: "Claude, Claude Code, Codex",
      claudeTitle: "Claude",
      claudeUpload:
        "Claude (claude.ai ou l’application de bureau) : Personnaliser → Plugins → Ajouter → Importer un plugin, puis sélectionnez le fichier téléchargé « academy-claude.zip » tel quel.",
      claudeConnect:
        "Ouvrez l’onglet « Connecteurs » du plugin, connectez « academy », puis connectez-vous à l’Academy et cliquez sur « Autoriser ».",
      claudeCode:
        "Claude Code : décompressez le fichier dans le dossier .claude/skills de votre dossier personnel, de manière à ce que le dossier .claude/skills/academy existe.",
      claudeCodeSignIn:
        "Ouvrez Claude Code, tapez /mcp, sélectionnez « academy » puis connectez-vous à l’Academy dans votre navigateur.",
      codexTitle: "Codex",
      codexCopy:
        "Décompressez le fichier academy-codex.zip, puis copiez les dossiers présents dans plugins/academy/skills vers le dossier .agents/skills de votre répertoire utilisateur.",
      codexServer: "Ajoutez l’Academy, puis connectez-vous en exécutant ces deux commandes.",
      codexApp:
        "Dans l’application Codex : ajoutez le dossier décompressé depuis la boutique de plugins, redémarrez l’application puis installez le plugin « academy » dans la section Plugins.",
      noCredential:
        "L’assistant se connecte alors avec votre compte et ne peut effectuer que les actions que vous êtes autorisé à faire. Vous pouvez le déconnecter à tout moment dans la section « Agents connectés ».",
    },
    appCallback: {
      body: "Votre connexion est établie. L'application d'apprentissage prend le relais à partir de là.",
      notInstalled:
        "Si rien ne se passe, ouvrez l’application de formation sur cet appareil et connectez-vous à nouveau. Cette page ne conserve aucune information de votre connexion.",
    },
    appPair: {
      title: "Ouvrir avec l’application d’apprentissage",
      body: "Ce lien associe l’application Learning Companion à votre compte. Scannez le code QR avec l’application ou ouvrez le lien sur l’appareil où elle est installée.",
      notInstalled:
        "Si l’application n’est pas installée sur cet appareil, installez d’abord Learning Companion. Cette page ne conserve aucune trace du code.",
    },
    scopeAll: "Autorisé : tout ce que vous pouvez faire",
    scopeSome: "Autorisé : {list}",
    scopeShort: {
      learnRead: "Consultez votre parcours d'apprentissage",
      learnWrite: "Apprendre pour vous",
      messages: "vos messages",
      purchase: "Achats",
      voice: "Expression et compréhension orales",
    },
    scope: {
      learnRead:
        "Consultez votre parcours d’apprentissage : cours, leçons, progrès, notes, classes, rendez-vous, Creative Space et groupes",
      learnWrite:
        "Apprendre pour vous : enregistrer vos progrès et vos notes, répondre à des quiz, vous inscrire à des sessions, travailler dans Creative Space",
      messages: "Lisez et envoyez des messages, y compris à l’équipe de la plateforme",
      purchase:
        "Lancer des achats, que vous réglez sur la page du prestataire de paiement, et gérer vos abonnements et vos bons d’achat",
      voice:
        "Parler et écouter : dictée, lecture à voix haute et conversations vocales ; votre voix transite par nos serveurs avant d’atteindre le fournisseur de services vocaux",
    },
    privacy:
      "Ce que votre agent lit dans Academy est transmis à son fournisseur (p. ex. Anthropic ou OpenAI) selon votre accord avec lui. Les agents sans connexion peuvent utiliser une clé d’accès ci-dessous.",
    consent: {
      title: "Connecter « {name} » à votre Academy ?",
      titleUnknown: "Connecter un agent IA ?",
      as: "Vous êtes connecté en tant que {name} ({email}).",
      canTitle: "L’agent peut",
      canRead: "lire vos cours, votre progression, vos notes, classes, groupes et messages",
      canAct: "agir pour vous : p. ex. prendre des notes, écrire des messages, réserver un rendez-vous de mentorat",
      sameRights: "jamais plus que ce que vous pouvez faire vous-même",
      nothing: "Aucune des demandes de cet agent ne peut être autorisée. Relancez la connexion dans votre agent IA.",
      official:
        "Il s'agit de l'application d'apprentissage de l'Academy. Elle n'accède qu'aux données que vous autorisez ici, comme n'importe quelle autre application.",
      sendsTo: "La réponse est envoyée à : {hosts}",
      warning:
        "N’autorisez que si vous venez vous-même d’ajouter Academy à votre agent IA. Vous pouvez le déconnecter à tout moment sous Mon compte → Mes agents IA.",
      allow: "Autoriser",
      deny: "Refuser",
      broken: "Ce lien est incomplet. Relancez la connexion dans votre agent IA.",
    },
  },
  agenda: {
    title: "À venir",
    nothing: "Rien à venir. Les nouvelles sessions en direct, rendez-vous de mentorat et messages apparaissent ici.",
    live: "Session en direct",
    liveNow: "En direct maintenant",
    mentoring: "Mentorat",
    nextWith: "Prochain rendez-vous avec {name} : {date}",
    with: "Avec {name}",
    tasks: "{count, plural, one {# tâche ouverte} other {# tâches ouvertes}}",
    unread: "{count, plural, one {# message non lu} other {# messages non lus}}",
  },
  aiAccess: {
    title: "IA pour les apprenants",
    intro:
      "Les étudiants et les mentorés n’apportent pas leur propre IA dans Academy. Décidez ici s’ils peuvent utiliser l’IA : le compagnon d’apprentissage IA (discussion) et les questions d’entraînement, tous deux avec les fournisseurs d’IA de votre organisation. Les deux comptent dans votre budget IA quotidien. Les formateurs, mentors et administrateurs le peuvent toujours. Le tuteur en direct s’active par cours. Vos apprenants peuvent toujours connecter leur propre agent IA depuis l’extérieur (Mon compte → Mes agents IA).",
    toggle: "Proposer le compagnon d’apprentissage IA aux étudiants et aux mentorés",
    on: "Activé : ils voient « Compagnon d’apprentissage IA » dans le menu, dans les leçons et sur les pages de cours.",
    off: "Désactivé : ils ne voient le compagnon d’apprentissage IA nulle part.",
    notOffered:
      "Votre organisation ne propose pas le compagnon d’apprentissage IA. Vous pouvez connecter votre propre agent IA sous Mon compte → Mes agents IA.",
    knowledgeToggle: "Permettre aux étudiants et mentorés d’interroger les connaissances de l’entreprise",
    knowledgeOn: "Activé : le compagnon d’apprentissage IA répond aussi à partir des documents que chacun peut lire.",
    knowledgeOff:
      "Désactivé : seuls les formateurs, mentors et administrateurs peuvent interroger les connaissances de l’entreprise.",
  },
} satisfies Widen<typeof en>;
