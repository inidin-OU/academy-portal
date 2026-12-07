// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/ai-functions";
import type { Widen } from "../../types";

export default {
  switches: {
    title: "Fonctions d’IA qui évaluent les utilisateurs",
    intro:
      "Ces fonctions d’IA évaluent le niveau d’une personne ou fournissent des commentaires sur son expression linguistique. L’évaluation initiale et les commentaires linguistiques restent activés jusqu’à ce que vous les désactiviez ici. Les preuves d’apprentissage sont désactivées jusqu’à ce que vous les activiez en confirmant votre choix. Lorsqu’une fonction est désactivée, personne au sein de votre organisation ne peut l’utiliser, et le portail la masque.",
    placement: "Évaluation initiale",
    placementHint:
      "Évalue le niveau de langue d’une personne à partir d’une brève conversation, ainsi que son niveau par rapport à un objectif d’apprentissage à partir d’un petit quiz.",
    evidence: "Preuves d’apprentissage",
    evidenceHint:
      "Enregistre les réussites de l’apprenant lors d’une séance de pratique linguistique. Lorsque le seuil est atteint, son niveau dans le programme augmente. Les données ne sont enregistrées que pour les utilisateurs qui activent l’option dans le programme et ne sont jamais communiquées à quiconque. Désactivé : la séance se termine par un simple résumé.",
    language_feedback: "Retour linguistique",
    language_feedbackHint:
      "Commentaires sur les réponses orales aux exercices d’expression orale, sur la prononciation d’une phrase et à l’issue d’une conversation.",
    on: "Activé",
    off: "Désactivé",
    note: "Les apprenants gratuits de la plateforme qui suivent vos cours utilisent l’IA de la plateforme ; ces options ne s’appliquent pas à eux. Ceci n’est pas un avis juridique : la question de savoir si une fonction présente un risque élevé au sens de le règlement européen sur l’IA est décrite dans le manuel.",
  },
  evidence: {
    title: "Activer les preuves d’apprentissage",
    intro:
      "Les preuves d’apprentissage évaluent les personnes de manière automatique et sur la durée : il s’agit d’un profilage (art. 4, paragraphe 4, du RGPD). Avant de les activer, votre organisation documente pourquoi elle les utilise, sur quelle base juridique et comment elle classe le risque, notamment si le règlement européen sur l’IA les considère comme à haut risque là où vous les utilisez et si une analyse d’impact relative à la protection des données (art. 35 du RGPD) est nécessaire. Le résultat ne peut servir qu’à la pratique personnelle de la personne, jamais à l’accès, aux notes ou aux décisions relatives à son emploi. Ce texte ne constitue pas un avis juridique.",
    confirm:
      "Je confirme que notre organisation a consigné par écrit la finalité, la base juridique et la classification des risques liés aux preuves d’apprentissage.",
    note: "Où ces informations sont-elles consignées ?",
    noteHint:
      "Exemple : registre des activités de traitement, entrée n° 12 ; évaluation des risques du 3 novembre 2026. Au moins 10 caractères. Consigné avec l’interrupteur et dans le journal d’audit.",
    switchOn: "Activer",
    documented: "Documenté : {note} (confirmé par {name} le {date})",
    someone: "un administrateur",
  },
  staffEstimate: {
    title: "Estimations d’apprentissage dans la matrice des compétences",
    intro:
      "À partir des réponses aux quiz et des exercices pratiques, le modèle d’apprentissage estime le niveau de maîtrise d’une compétence par chaque personne. Les autres ne voient que la partie qui n’a pas été rédigée ni évaluée par l’IA : les administrateurs et les responsables RH dans la matrice des compétences, les responsables pour leurs propres collaborateurs, les formateurs sous forme de moyenne dans les analyses de formation, et votre organisation dans ses exportations. Cette fonctionnalité reste activée jusqu’à ce que vous la désactiviez, mais les autres ne la voient qu’une fois qu’un administrateur ou un responsable RH a confirmé que votre organisation ne l’utilise pas pour évaluer les performances de ses collaborateurs. Chaque personne voit toujours sa propre estimation.",
    shown:
      "Visible par les administrateurs, les responsables RH, les managers et les formateurs. Confirmé par {name} le {date}.",
    unconfirmed: "Activé mais non affiché : personne n’a confirmé son objectif.",
    off: "Désactivé : personne ne le voit, sauf la personne concernée.",
    confirm:
      "Je confirme que notre organisation n’utilise pas l’estimation d’apprentissage pour évaluer les performances ou le comportement de ses collaborateurs, ni pour prendre des décisions concernant leur emploi (loi européenne sur l’IA, annexe III, n° 4(b)). Elle sert uniquement à leur apprentissage.",
    confirmHint:
      "Votre validation est enregistrée dans l’interrupteur et dans le journal d’audit, avec votre nom et l’heure.",
    show: "Confirmer et afficher",
    switchOff: "Désactiver",
    someone: "un administrateur",
    note: "La désactivation masque les estimations aux autres, mais ne les supprime pas : chaque personne continue de les utiliser dans son parcours d’apprentissage. Ce texte ne constitue pas un avis juridique.",
  },
  inform: {
    title: "Informez vos salariés",
    picked:
      "{count, plural, other {Texte destiné à vos salariés : # fonctions} one {Texte destiné à vos salariés : #re fonction}}",
    intro:
      "Informez les personnes avant qu’elles n’utilisent les fonctions d’IA au travail (règlement européen sur l’IA, art. 26, paragraphe 7, le cas échéant). Ce texte est tiré des fiches système du manuel et indique, pour chaque fonction, ce qu’elle traite et qui le reçoit : les fournisseurs que vous avez connectés. Cochez ce que votre organisation utilise, indiquez à qui les personnes peuvent s’adresser, puis copiez le texte et adaptez-le. Ceci ne constitue pas un avis juridique.",
    include: "Fonctions mentionnées dans le texte",
    switchedOff: "désactivé",
    contact: "À qui les personnes peuvent-elles s’adresser ou faire part de leur opposition ?",
    contactPlaceholder: "par exemple : l’équipe des ressources humaines, hr@example.com",
    textLabel: "Texte à copier",
    copy: "Copier le texte",
    copied: "Copié.",
    text: {
      heading: "L’IA sur notre plateforme d’apprentissage",
      intro: "Notre organisation utilise les fonctions d’IA suivantes sur sa plateforme d’apprentissage :",
      item: "{name} : {does} Réponse fournie par {serves}.",
      processing: "Données : {data}. Destinataires : {recipients}.",
      recipientsLocal:
        "Personne en dehors de la plateforme d’apprentissage ; celle-ci fonctionne sur son propre serveur",
      recipientsNone: "Aucun prestataire pour l’instant : aucun n’est connecté à cette fonctionnalité",
      recipientsUnknown: "les prestataires que nous avons connectés à cette fin",
      ownServer: "notre propre serveur d’IA",
      processor:
        "La plateforme est gérée pour notre compte par {company}, en tant que sous-traitant. Les prestataires mentionnés ci-dessus traitent les données selon leurs propres conditions de traitement ; leurs politiques de confidentialité précisent où.",
      assesses:
        "L’évaluation initiale, les preuves d’apprentissage et les retours linguistiques estiment votre niveau ou commentent votre pratique de la langue. Ce sont des points de départ pour votre propre pratique, pas des notes : ils ne décident ni d’un accès, ni d’une note, ni de quoi que ce soit concernant votre emploi. Une évaluation initiale ne démarre que lorsque vous la lancez. Les preuves d’apprentissage ne sont enregistrées que si vous les activez vous-même dans l’entraîneur de langues.",
      data: "Tout ce que vous saisissez ou dites est transmis au fournisseur de l’IA pour traitement. L’IA peut se tromper : vérifiez les réponses importantes.",
      contact: "Pour toute question ou si vous avez des objections concernant une fonction d’IA : {contact}.",
      contactMissing: "[à qui s’adresser]",
      more: "Chaque fonction est décrite dans la page du manuel « Fonctions d’IA et fiches système ».",
    },
    data: {
      input: "Ce que vous tapez ou dites",
      conversation: "la conversation",
      course_material: "des extraits du support de cours",
      companion_notes: "les notes qu’il conserve sur votre apprentissage, que vous pouvez consulter et supprimer",
      level_goal: "votre niveau et l’objectif de la session",
      weak_topics: "les sujets que vous trouvez difficiles",
      voice: "votre voix",
      speaking_tries: "vos essais d’expression orale enregistrés",
      answers: "vos réponses aux quiz et aux exercices d’entraînement",
      documents: "nos documents de référence",
      chat_messages: "vos messages dans Teams ou Slack",
      brief_sources: "le cahier des charges et les sources de l’auteur",
      board_slides: "le tableau ou les diapositives sur lesquels vous travaillez",
      media_input: "sujets, scripts et textes à traduire",
      open_questions: "les questions restées en suspens lors d’une session en direct",
      lab_workspace: "les e-mails, rendez-vous, contacts et fichiers fictifs du laboratoire sur lesquels il travaille",
    },
  },
  serves: {
    organisation: "les prestataires d’IA de notre organisation",
    platform: "les prestataires d’IA de la plateforme",
    by_account: "les prestataires d’IA de notre organisation",
    local: "la plateforme d’apprentissage elle-même, sans prestataire d’IA",
  },
  cards: {
    companion: {
      name: "Compagnon d’apprentissage IA",
      does: "Répond aux questions sur les cours et les leçons, aide à planifier les apprentissages et suggère des cours.",
    },
    practice: {
      name: "Questions d’entraînement",
      does: "Génère des questions d’entraînement sur les points faibles de l’apprenant, à partir du support de cours. Les réponses sont vérifiées par rapport à la solution enregistrée, et non par l’IA.",
    },
    language_partner: {
      name: "Partenaire linguistique",
      does: "S’entraîne à converser dans une langue, par écrit ou à l’oral, et résume chaque session en indiquant les nouveaux mots appris.",
    },
    placement: {
      name: "Placement",
      does: "Évalue le niveau de langue d’une personne à partir d’une brève conversation, ainsi que son niveau de motivation à apprendre à partir d’un petit quiz, uniquement lorsque la personne lance l’activité. Le résultat détermine uniquement son niveau de pratique personnelle.",
    },
    evidence: {
      name: "Preuves d’apprentissage",
      does: "Il indique ce que la personne a réussi à faire lors d’une session de pratique linguistique. Une fois ce seuil atteint, son niveau dans le programme de formation linguistique augmente. Cette fonctionnalité est uniquement disponible pour les personnes qui l’activent elles-mêmes ; ces informations leur sont réservées.",
    },
    language_feedback: {
      name: "Retour d’information linguistique",
      does: "Il fournit des commentaires sur les réponses orales aux exercices d’expression orale, sur la prononciation d’une phrase et à l’issue d’une conversation linguistique.",
    },
    speech: {
      name: "Saisie et synthèse vocales",
      does: "Transcrit la parole en texte pour la dictée et les conversations, et lit les textes à voix haute.",
    },
    knowledge: {
      name: "Sources de connaissances",
      does: "Lit et classe les documents de l’organisation, signale les contradictions et permet à l’assistant d’apprentissage IA de répondre à partir des documents que l’utilisateur est susceptible de lire.",
    },
    knowledge_bot: {
      name: "Bot de connaissances dans Teams et Slack",
      does: "Répond aux questions dans une conversation privée sur Microsoft Teams ou Slack à partir des sources de connaissances de l’organisation.",
    },
    course_factory: {
      name: "Usine de cours",
      does: "Il rédige des ébauches de kits thématiques, de plans de cours et de leçons pour les auteurs, puis les vérifie ; certaines vérifications sont effectuées par un deuxième fournisseur d’IA. Ce sont des personnes qui décident de ce qui est publié.",
    },
    creative_assistants: {
      name: "Assistants pour les toiles et les diapositives",
      does: "Propose du contenu pour les canevas et les diapositives d’Creative Space, ainsi que des scripts pour les vidéos de présentation. L’utilisateur peut accepter ou rejeter ces suggestions.",
    },
    live_tutor: {
      name: "Tuteur en direct",
      does: "Le tuteur et le présentateur envoient le flux audio du microphone ainsi que le contenu autorisé du cours ou des diapositives via notre relais vers OpenAI Realtime. LiveAvatar reçoit uniquement la parole générée pour animer l’avatar ; une réponse peut toutefois contenir des informations personnelles. La voix utilise l’IA de l’organisation pour ses membres et celle de la plateforme pour les apprenants gratuits. Par ailleurs, le modèle textuel de l’organisation rédige des réponses aux questions posées en direct, qui sont soumises à l’approbation du modérateur.",
    },
    media: {
      name: "Génération de contenus multimédias",
      does: "Crée des images, des vidéos d’avatars, des narrations et des traductions à partir des comptes connectés (par exemple HeyGen, Synthesia, FLUX, DeepL).",
    },
    workplace_agent: {
      name: "Agent du laboratoire de poste de travail",
      does: "Un agent d’IA dans les sessions du laboratoire de poste de travail qui lit et écrit avec des outils les courriels, rendez-vous, contacts et fichiers fictifs du laboratoire, à la demande de l’apprenant. Il ne fonctionne que dans une session que l’apprenant lance, avec l’IA de l’organisation qui propose le cours. Chaque appel est conservé chiffré dans le journal de l’IA du projet de laboratoire, que l’apprenant, les éditeurs du projet et les formateurs de la classe peuvent lire ; il est supprimé avec le projet.",
    },
    adaptive: {
      name: "Parcours d’apprentissage adaptatif",
      does: "Il analyse les réponses aux quiz pour estimer le niveau de maîtrise de chaque compétence et suggérer les prochains apprentissages. Il s’agit d’un modèle statistique, et non d’un modèle linguistique. Si une personne refuse l’évaluation de son apprentissage, aucune estimation n’est effectuée et les estimations antérieures ne sont communiquées à personne d’autre.",
    },
  },
} satisfies Widen<typeof en>;
