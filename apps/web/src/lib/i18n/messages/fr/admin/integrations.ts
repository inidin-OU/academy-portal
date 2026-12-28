// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../../en/admin/integrations";
import type { Widen } from "../../../types";

export default {
  platforms: {
    title: "Connecter une plateforme d’apprentissage",
    subtitle:
      "Permettez aux personnes d’ouvrir vos cours depuis Moodle, Canvas, Blackboard ou Brightspace, avec un renvoi automatique des résultats.",
    duplicate:
      "Votre organisation a déjà enregistré cette plateforme d’apprentissage (même identifiant de plateforme et même ID client).",
    howTo:
      "Transmettez ces informations à la personne qui gère votre plateforme d’apprentissage (elle ajoutera Academy comme « outil LTI 1.3 ») :",
    loginUrl: "Adresse de connexion",
    ownLoginUrl: "Adresse de connexion de cette plateforme :",
    launchUrl: "Adresse de lancement",
    deepLinkUrl: "Adresse du sélecteur de cours",
    jwksUrl: "Adresse de la clé publique",
    copied: "Copié",
    connected: "Plateformes connectées",
    none: "Aucune plateforme connectée pour le moment.",
    remove: "Retirer",
    removeConfirm: "Retirer {name} ? Il ne sera plus possible d’ouvrir les cours depuis cette plateforme.",
    addTitle: "Ajouter une plateforme",
    addHint: "L’administrateur de votre plateforme obtient ces valeurs en ajoutant Academy.",
    name: "Nom",
    namePlaceholder: "Notre Moodle",
    issuer: "Identifiant de la plateforme (issuer)",
    clientId: "ID client",
    deploymentIds: "ID de déploiement",
    deploymentIdsHint: "Séparez-les par des virgules s’il y en a plusieurs.",
    authUrl: "Adresse d’autorisation",
    tokenUrl: "Adresse du jeton",
    keysUrl: "Adresse de la clé publique (JWKS)",
    add: "Ajouter la plateforme",
  },
  advanced: {
    intro: "Des paramètres que la plupart des organisations n’ont jamais besoin de modifier.",
    keys: {
      title: "Chiffrement",
      subtitle:
        "Les conversations avec l’assistant IA et les notes de mentorat sont stockées chiffrées avec la clé propre à votre organisation.",
      empty:
        "Aucune clé pour le moment. Une clé est créée automatiquement lors de l’enregistrement des premières données privées.",
      version: "Clé {version}",
      states: {
        active: "En service",
        retired: "Ancienne (toujours lisible)",
        destroyed: "Détruite",
      },
      platformKey: "Gérée par Academy",
      ownKey: "Votre service de clés ({host})",
      rotate: "Créer une nouvelle clé",
      rotated: "La clé {version} est maintenant en service.",
      reencrypt: "Rechiffrer les anciennes données",
      reencrypted:
        "{count, plural, one {# élément a été rechiffré} other {# éléments ont été rechiffrés}} avec la clé actuelle.",
      byokTitle: "Utiliser votre propre service de clés",
      byokHint:
        "Pour les organisations qui doivent détenir leurs propres clés. Votre service chiffre et déchiffre les clés ; Academy ne voit jamais votre clé maîtresse. Si vous révoquez l’accès, les données deviennent illisibles.",
      byokUrl: "Adresse du service de clés",
      byokToken: "Jeton d’accès",
      byokSave: "Utiliser mon service de clés",
      byokSaved: "La clé {version} est maintenant détenue par votre service de clés.",
      destroyTitle: "Détruire toutes les clés",
      destroyHint:
        "Uniquement si vous quittez Academy : tous les éléments chiffrés deviennent définitivement illisibles, y compris dans les sauvegardes.",
      destroy: "Détruire toutes les clés…",
      destroyMeta: "Uniquement si vous quittez l’Academy. Cette action est irréversible.",
      destroyPrompt: "Cette action est irréversible. Saisissez « {phrase} » pour confirmer.",
      destroyed: "{count, plural, one {# clé a été détruite} other {# clés ont été détruites}}.",
    },
    model: {
      title: "Modèle d’apprentissage",
      subtitle:
        "Academy estime dans quelle mesure chaque apprenant maîtrise chaque thème. Avec suffisamment de réponses, l’estimation s’adapte à vos apprenants. Les thèmes avec trop peu de données utilisent des valeurs par défaut raisonnables.",
      refit: "Mettre à jour",
      refitting: "Mise à jour…",
      result: "{fitted} thèmes sur {total} mis à jour à partir des réponses de vos apprenants.",
      empty: "Pas encore assez de réponses : tous les thèmes utilisent les valeurs par défaut.",
      colTopic: "Thème",
      colPrior: "Déjà acquis",
      colLearn: "Progrès par essai",
      colSlip: "Erreurs d’inattention",
      colGuess: "Réponses au hasard",
      colData: "Basé sur",
      data: "{learners} apprenants, {answers} réponses",
    },
  },
  payments: {
    title: "Paiement en ligne (Stripe)",
    intro:
      "Associez le compte Stripe de votre organisation pour que les cours payants puissent être achetés. Les acheteurs paient sur la page sécurisée de Stripe ; le cours s’ouvre dès que Stripe confirme le paiement.",
    statusOwn: "Associé à {account}",
    statusOwnUnnamed: "Associé à votre compte Stripe",
    statusMarketplace:
      "Les paiements passent par la place de marché de la plateforme : l’argent arrive sur le compte Stripe de la plateforme et la facture vient de la plateforme.",
    statusMarketplaceNotReady:
      "Vous vendez via la place de marché, mais la plateforme n’a pas encore associé de compte Stripe. Les cours payants ne peuvent pas encore être achetés.",
    statusNoWay:
      "La plateforme ne permet pas à votre organisation de vendre pour le moment. Les cours payants ne peuvent pas être achetés.",
    statusNone: "Non associé. Les cours payants ne peuvent pas encore être achetés.",
    live: "Mode réel",
    test: "Mode test",
    keyHint: "Clé {hint}",
    step1: "Dans le tableau de bord Stripe, ouvrez Développeurs → Clés API et copiez la clé secrète.",
    step2:
      "Ouvrez Développeurs → Webhooks → Ajouter un endpoint, collez cette adresse et sélectionnez ces événements :",
    step3: "Enregistrez l’endpoint, puis copiez son secret de signature.",
    webhookUrl: "Adresse du webhook",
    events: "Événements",
    secretKey: "Clé secrète",
    secretKeyPlaceholder: "sk_live_…",
    secretKeyKeep: "Laissez vide pour conserver les clés enregistrées.",
    webhookSecret: "Secret de signature du webhook",
    webhookSecretPlaceholder: "whsec_…",
    smallBusiness: "Nous ne facturons pas de TVA",
    smallBusinessHint:
      "Par exemple selon le régime des petites entreprises de votre pays. Stripe Tax reste désactivé. Indiquez ci-dessous ce que la facture doit mentionner ; la règle applicable dépend de votre pays.",
    vatNote: "Pourquoi ne facturez-vous pas de TVA ?",
    vatNoteHint:
      "Affiché aux acheteurs sous chaque prix, après « Prix total. Le vendeur ne facture pas de TVA. » : la règle qui vous exonère, telle que votre pays la désigne. 300 caractères maximum.",
    vatNotePlaceholder: "Par exemple, la règle relative aux petites entreprises de votre pays",
    invoiceNote: "Mention sur chaque facture",
    invoiceNoteHint:
      "Votre propre texte en bas de chaque facture, p. ex. pourquoi aucune TVA n’est facturée. 500 caractères au plus.",
    invoiceNotePlaceholder: "p. ex. la mention que votre pays exige des petites entreprises",
    automaticTax: "Ajouter la TVA avec Stripe Tax",
    automaticTaxHint: "Activez d’abord Stripe Tax dans votre tableau de bord Stripe. Les prix incluent alors la taxe.",
    invoices:
      "Stripe émet une facture à votre nom pour chaque achat, avec l’adresse et le numéro de TVA de l’acheteur. Les apprenants la trouvent sous « Achats et factures ».",
    connect: "Associer Stripe",
    change: "Mettre à jour les clés et les paramètres fiscaux",
    save: "Enregistrer",
    saving: "Vérification auprès de Stripe…",
    saved: "Enregistré. Stripe a accepté la clé.",
    savedOptions: "Enregistré.",
    disconnect: "Dissocier",
    disconnectConfirm:
      "Dissocier Stripe ? Les cours payants ne pourront plus être achetés tant que vous ne l’aurez pas associé à nouveau.",
    disconnected: "Stripe a été dissocié.",
    testCard: "Pour essayer, utilisez des clés de test (sk_test_…) et la carte 4242 4242 4242 4242.",
    routeTitle: "Comment votre organisation vend",
    route: {
      own: "Avec votre propre compte Stripe",
      marketplace: "Via la place de marché de la plateforme",
    },
    routeHint: {
      own: "L’argent vous parvient directement et Stripe émet les factures en votre nom. Le paiement sur facture et les offres groupées ne fonctionnent que de cette façon.",
      marketplace: "Pas besoin de compte Stripe propre : la plateforme encaisse les paiements et émet les factures.",
    },
    routeSaved: "Enregistré.",
    ownNotAllowed:
      "Sur cette plateforme, les organisations vendent via la place de marché de la plateforme ; un compte Stripe propre n’est pas prévu.",
  },
  integrations: {
    speechTitle: "Reconnaissance vocale",
    speechAbout:
      "Transforme la parole en texte : sous-titres en direct dans les sessions et transcriptions des vidéos. Utilisez l’API Whisper d’OpenAI ou votre propre serveur Whisper compatible OpenAI, pour que la parole ne quitte pas votre infrastructure.",
    speechWhere: "OpenAI : platform.openai.com → API keys.",
    speechOwn: "Votre propre serveur (compatible OpenAI)",
    speechEndpoint: "Adresse du serveur",
    speechEndpointHint:
      "Son adresse de base, p. ex. https://whisper.example.com ; il doit répondre sous /v1/audio/transcriptions.",
    speechKeyOptional: "Clé API (si votre serveur en exige une)",
    speechOwnKeyHint: "Laissez vide si votre serveur répond sans clé.",
    speechModel: "Modèle",
    speechModelHint: "whisper-1 chez OpenAI ; sur votre serveur, le nom du modèle qu’il exécute (p. ex. large-v3).",
    speechModelIs: "Modèle {model}",
    embeddingsTitle: "Embeddings",
    embeddingsAbout:
      "Transforme les passages de vos sources de connaissances en vecteurs pour la recherche par le sens, les quasi-doublons et les contradictions. Utilisez OpenAI, Mistral ou votre propre serveur compatible OpenAI (Ollama, Text Embeddings Inference), pour que les documents ne quittent pas votre infrastructure. Changer de modèle recalcule tout.",
    embeddingsWhere:
      "OpenAI : platform.openai.com → API keys. Mistral : https://api.mistral.ai avec le modèle mistral-embed.",
    embeddingsOpenai: "OpenAI",
    embeddingsEndpoint: "Adresse du serveur",
    embeddingsEndpointHint:
      "Son adresse de base, p. ex. https://api.mistral.ai ou https://embeddings.example.com ; il doit répondre sur /v1/embeddings.",
    embeddingsKeyOptional: "Clé API (si le serveur en demande une)",
    embeddingsOwnKeyHint: "Laissez vide si votre serveur accepte les requêtes sans clé.",
    embeddingsModel: "Modèle",
    embeddingsModelHint:
      "text-embedding-3-small chez OpenAI, mistral-embed chez Mistral ; sur votre serveur, le nom de son modèle (p. ex. bge-m3).",
    embeddingsModelIs: "Modèle {model}",
    llmTitle: "Modèle de langage",
    llmAbout:
      "Les fonctions d’IA de votre organisation reposent sur lui : les questions d’entraînement, les brouillons de réponses après les sessions en direct, les scripts vidéo, ainsi que l’analyse des sources de connaissances et les brouillons de cours. Connectez le compte de votre organisation chez Anthropic, OpenAI, Mistral AI ou Google Gemini, ou votre propre serveur compatible OpenAI (p. ex. Azure OpenAI, vLLM, Ollama). Les textes ne vont qu’au fournisseur que vous choisissez ; l’utilisation est facturée sur votre compte chez ce fournisseur. Le compagnon d’apprentissage IA (« Demander à l’IA ») fait exception : il sert les apprenants de toutes les organisations et fonctionne avec l’IA de la plateforme.",
    llmMissing:
      "Pas encore connecté : les questions d’entraînement et tous les outils d’IA sont désactivés pour votre organisation. Le compagnon d’apprentissage IA fonctionne avec l’IA de la plateforme et n’en a pas besoin.",
    llmVendor: "Fournisseur",
    llmCompatible: "Votre propre serveur (compatible OpenAI)",
    llmWhere: {
      anthropic: "Anthropic : console.anthropic.com → API keys.",
      openai: "OpenAI : platform.openai.com → API keys.",
      mistral: "Mistral AI : console.mistral.ai → API keys.",
      gemini: "Google Gemini : aistudio.google.com → Get API key.",
    },
    llmEndpoint: "Adresse du serveur",
    llmEndpointHint:
      "Son adresse de base, p. ex. https://llm.example.com, ou pour Azure OpenAI https://<ressource>.openai.azure.com/openai/v1 ; les requêtes vont à …/v1/chat/completions.",
    llmKeyOptional: "Clé API (si votre serveur en demande une)",
    llmOwnKeyHint: "Laissez vide si votre serveur accepte les requêtes sans clé.",
    llmModel: "Modèle",
    llmModelHint: "Le nom exact du modèle, tel que le fournisseur l’indique.",
    llmOwnModelHint:
      "Le nom du modèle que fait tourner votre serveur (p. ex. llama-3.3-70b-instruct ; pour Azure OpenAI, le nom du déploiement).",
    llmModelIs: "Modèle {model}",
    llmKeyGuide: "La création de la clé est décrite dans le guide ci-dessus.",
    models: {
      check: "Vérifier",
      reload: "Charger les modèles",
      loading: "Chargement des modèles…",
      first:
        "« Vérifier » contrôle la clé auprès du fournisseur et charge les modèles que vous pouvez utiliser avec elle.",
      storedHint:
        "« Charger les modèles » demande les modèles avec la clé enregistrée, par exemple pour en choisir un plus récent.",
      count: "{count, plural, one {# modèle adapté} other {# modèles adaptés}}, le plus récent en premier.",
      option: "{model} ({date})",
      other: "Saisir un autre modèle…",
      otherLabel: "Nom du modèle",
      unlisted: "Ce serveur n’indique pas ses modèles : saisissez le nom.",
      none: "Le fournisseur n’indique aucun modèle adapté pour cette clé : saisissez le nom.",
    },
    llmGuide: {
      title: "Comment configurer {vendor}",
      intro:
        "Créez le compte et le contrat auprès du fournisseur au nom de votre organisation et collez vous-même la clé ici ; ne la transmettez pas. Les libellés des consoles des fournisseurs peuvent changer.",
      ownServer: "Azure OpenAI ou votre propre serveur",
      pick: "Cliquez ensuite sur « Vérifier » et choisissez-en un dans la liste sous « Modèle ».",
      steps: {
        account: "Compte",
        project: "Projet ou workspace",
        key: "Clé",
        region: "Localisation des données",
        limit: "Plafond de dépenses",
        dpa: "Accord de traitement des données",
      },
      anthropic: {
        account:
          "Sur console.anthropic.com, créer un compte pour votre organisation et ajouter un moyen de paiement ou du crédit sous Billing.",
        project:
          "Sous Settings → Workspaces, créer un workspace dédié à Academy, afin que la consommation et les limites restent séparées.",
        key: "Dans le workspace, créer une clé sous API Keys, la copier et la coller ci-dessous ; elle ne s’affiche qu’une seule fois.",
        region:
          "L’API d’Anthropic ne garantit pas le traitement des requêtes dans l’UE. Si vous avez besoin d’un traitement dans l’UE, choisissez Mistral AI ou Azure OpenAI dans une région de l’UE.",
        limit: "Sous Settings → Limits, fixer un plafond de dépenses mensuel pour le workspace.",
        dpa: "L’accord de traitement des données avec clauses contractuelles types fait partie des conditions commerciales d’Anthropic (anthropic.com/legal) ; classez-le dans vos dossiers.",
      },
      openai: {
        account:
          "Sur platform.openai.com, créer une organisation et ajouter un moyen de paiement ou du crédit sous Settings → Billing.",
        project: "Sous Settings → Projects, créer un projet dédié à Academy.",
        key: "Dans le projet, créer une clé sous API keys, la copier et la coller ci-dessous ; elle ne s’affiche qu’une seule fois.",
        region:
          "Par défaut, OpenAI traite aussi les requêtes hors de l’UE. Vous choisissez la résidence des données en Europe lors de la création d’un projet ; OpenAI doit l’activer. Connectez un tel projet ici en tant que « Votre propre serveur (compatible OpenAI) » avec l’adresse https://eu.api.openai.com.",
        limit: "Sous Settings → Limits, fixer un budget et une alerte pour l’organisation et le projet.",
        dpa: "Conclure le Data Processing Addendum sur openai.com/policies/data-processing-addendum au moyen du formulaire qui y est lié.",
      },
      mistral: {
        account:
          "Sur console.mistral.ai, créer un compte et une organisation et ajouter un moyen de paiement sous Billing.",
        project: "Créer un workspace dédié à Academy, afin que la consommation et les clés restent séparées.",
        key: "Dans le workspace, créer une clé sous API Keys, la copier et la coller ci-dessous.",
        region:
          "Mistral AI a son siège en France et indique héberger les données de l’API dans l’UE ; la documentation du fournisseur précise l’emplacement exact.",
        limit: "Sous Billing ou Limits, fixer un plafond de dépenses mensuel.",
        dpa: "L’accord de traitement des données fait partie des conditions (mistral.ai/terms). Vérifiez dans les paramètres que vos données ne servent pas à l’entraînement et, en cas de doute, faites-le confirmer par Mistral.",
      },
      gemini: {
        account:
          "Se connecter sur aistudio.google.com avec un compte Google de votre organisation ; la facturation passe par un projet Google Cloud.",
        project:
          "Sous Get API key, créer ou choisir un projet Google Cloud dédié à Academy et y activer la facturation : dans l’UE, seuls les services payants peuvent être utilisés.",
        key: "Dans le même projet, créer une clé API, la copier et la coller ci-dessous.",
        region:
          "L’API Gemini ne permet pas de choisir la région ; les requêtes peuvent être traitées hors de l’UE. Chez Google, les régions de l’UE ne sont disponibles que via Vertex AI, qui n’est pas connecté ici.",
        limit:
          "Dans la Google Cloud Console, sous Billing → Budgets & alerts, fixer un budget avec alerte. Un budget ne fait qu’avertir, il n’arrête pas l’utilisation.",
        dpa: "L’utilisation payante est régie par les conditions de l’API Gemini (ai.google.dev/gemini-api/terms) ainsi que par l’accord de traitement des données de Google ; classez les deux dans vos dossiers.",
      },
      compatible: {
        account:
          "Azure OpenAI : dans le portail Azure, créer une ressource Azure OpenAI ou un projet Azure AI Foundry. Votre propre serveur : exploiter un serveur doté d’une interface compatible OpenAI, par exemple vLLM ou Ollama.",
        project: "Sur Azure, déployer un modèle (deployment) ; son nom apparaît ci-dessous comme modèle.",
        key: "Azure : copier la clé sous Keys and Endpoint et saisir https://<ressource>.openai.azure.com/openai/v1 comme adresse du serveur. Votre propre serveur : son adresse et, si nécessaire, sa clé.",
        region:
          "Azure : créer la ressource dans une région de l’UE et choisir « Data Zone EU » ou « Standard » dans cette région comme type de déploiement. Votre propre serveur : les données restent là où vous l’exploitez.",
        limit:
          "Azure : sous Cost Management, fixer un budget avec alerte et limiter le quota (tokens par minute) du déploiement.",
        dpa: "Azure : votre contrat inclut l’avenant sur la protection des données des produits et services Microsoft (DPA). Votre propre serveur : si vous l’exploitez vous-même, aucun autre fournisseur n’intervient.",
      },
    },
    title: "Intégrations",
    intro:
      "Connectez les comptes de votre organisation (les fournisseurs d’IA disposent de leur propre onglet, « Fournisseurs et tâches ») : DeepL (traduction), HeyGen et Synthesia (vidéos générées par IA) et LiveAvatar (tuteur en direct). Les clés sont vérifiées auprès du fournisseur et stockées de façon chiffrée ; leur utilisation est facturée sur vos comptes. Les vidéos générées par IA sont toujours signalées comme telles aux apprenants.",
    liveavatarAbout:
      "Tuteur en direct dans les cours et présentateur de diaporamas : un avatar parlant qui répond oralement à partir du contenu du cours ou présente les diapositives.",
    liveavatarWhere:
      "Dans LiveAvatar (app.liveavatar.com) : Paramètres → clé API. Les sessions utilisent vos crédits LiveAvatar.",
    deeplAbout:
      "Traduire à la demande des textes, des leçons, des cours entiers, des sous-titres vidéo et des documents (PDF, Word, PowerPoint) dans plus de 30 langues.",
    deeplWhere:
      "Dans DeepL : Compte → clés API. Les clés gratuites (se terminant par :fx) fonctionnent aussi, avec une limite mensuelle de caractères.",
    bflAbout:
      "Images de cours créées par IA : photos très réalistes d’apprenants, de salles de formation, de postes de travail, etc. Fonctionne sur les serveurs européens de Black Forest Labs (Allemagne).",
    bflWhere:
      "Dans le tableau de bord BFL (dashboard.bfl.ai) : API keys → créer une clé. Chaque image consomme des crédits de votre compte.",
    openaiAbout: "Images de cours créées par IA avec OpenAI GPT Image : suit fidèlement les descriptions détaillées.",
    openaiWhere:
      "Sur la plateforme OpenAI (platform.openai.com) : API keys → créer une clé secrète. La génération d’images peut exiger une organisation vérifiée.",
    gemini_imageAbout:
      "Images de cours créées par l’IA avec les modèles d’image Gemini de Google (« Nano Banana ») : forts pour les scènes détaillées et le texte lisible dans l’image.",
    gemini_imageWhere:
      "Dans Google AI Studio (aistudio.google.com/apikey) : créez une clé dans un projet Google Cloud avec facturation activée et limitez-la à la Gemini API.",
    fireflyAbout:
      "Images de cours créées par l’IA avec Adobe Firefly, entraîné sur des contenus qu’Adobe a le droit d’utiliser ; chaque image porte les Content Credentials d’Adobe.",
    fireflyWhere:
      "Dans l’Adobe Developer Console : votre projet avec la Firefly API → OAuth Server-to-Server → client secret. Saisissez l’ID client ci-dessus.",
    pictures: {
      model: "Modèle",
      modelHint: "Modifiable plus tard sans saisir à nouveau la clé.",
      clientId: "ID client",
      secret: "Client secret",
      price: "Prix par image (€)",
      priceHint: "Ce qu’une image coûte à votre organisation selon son contrat Adobe.",
      guideTitle: "Comment configurer {name}",
      guideIntro:
        "Créez le compte et le contrat chez le fournisseur au nom de votre organisation et collez vous-même la clé ici ; ne la transmettez pas. Les libellés des consoles des fournisseurs peuvent changer.",
      steps: {
        account: "Compte",
        key: "Clé",
        region: "Lieu des données",
        cost: "Coûts",
        dpa: "Accord de traitement des données",
      },
      bfl: {
        account:
          "Créez un compte pour votre organisation sur dashboard.bfl.ai et achetez des crédits (1 crédit = 0,01 $).",
        key: "Sous API keys, créez une clé, copiez-la et collez-la ci-dessous.",
        region:
          "L’Academy utilise le point d’accès UE de Black Forest Labs (api.eu.bfl.ai) ; les requêtes sont traitées dans l’UE.",
        cost: "Facturé au mégapixel ; une image 16:9 de l’Academy compte pour 2 mégapixels : FLUX.2 [pro] environ 0,05 €, [max] et [flex] environ 0,10 €, [klein] environ 0,02 €. Les images portent les Content Credentials de Black Forest Labs.",
        dpa: "Les conditions de traitement des données font partie des conditions de la BFL API (bfl.ai/legal) ; classez-les dans vos dossiers.",
      },
      openai: {
        account:
          "Créez une organisation sur platform.openai.com et ajoutez du crédit sous Settings → Billing ; GPT Image peut exiger une organisation vérifiée.",
        key: "Dans un projet propre à l’Academy, créez une clé sous API keys, copiez-la et collez-la ci-dessous.",
        region: "Par défaut, OpenAI traite aussi les requêtes hors de l’UE.",
        cost: "Par image selon la qualité choisie : basse environ 0,02 €, moyenne environ 0,07 €, haute environ 0,25 €. Si OpenAI est connecté, sa modération gratuite contrôle aussi les images des autres générateurs.",
        dpa: "Concluez le Data Processing Addendum sur openai.com/policies/data-processing-addendum via le formulaire indiqué.",
      },
      gemini_image: {
        account:
          "Connectez-vous sur aistudio.google.com avec un compte Google de votre organisation et activez la facturation d’un projet Google Cloud : les modèles d’image n’ont pas d’offre gratuite, et dans l’UE seuls les services payants peuvent être utilisés.",
        key: "Sous Get API key, créez une clé dans ce projet, limitez-la à la Gemini API, copiez-la et collez-la ci-dessous.",
        region:
          "La Gemini API ne permet pas de choisir la région ; les requêtes peuvent être traitées hors de l’UE. Chaque image porte le filigrane invisible SynthID de Google.",
        cost: "Par image 16:9 selon la liste de prix de Google : Nano Banana Pro environ 0,14 €, Nano Banana 3 environ 0,06 €, Nano Banana 2 environ 0,11 €, Nano Banana 2 Lite environ 0,04 €.",
        dpa: "L’usage payant relève des conditions de la Gemini API et de l’avenant de Google sur le traitement des données ; Google n’utilise pas les prompts ni les images d’un usage payant pour améliorer ses produits.",
      },
      firefly: {
        account:
          "Adobe accorde les licences de Firefly Services par contrat. Si la Firefly API n’est pas proposée dans l’Adobe Developer Console, demandez à votre contact Adobe.",
        key: "Dans l’Adobe Developer Console (developer.adobe.com/console), créez un projet, ajoutez la Firefly API avec « OAuth Server-to-Server », puis copiez l’ID client et le client secret (« Retrieve client secret ») dans les champs ci-dessous.",
        region:
          "Adobe traite les requêtes dans son propre cloud ; votre contrat avec Adobe précise où. Chaque image porte les Content Credentials d’Adobe, que l’Academy conserve.",
        cost: "Adobe ne publie pas de prix par image : indiquez ce qu’une image coûte à votre organisation selon son contrat.",
        dpa: "Les conditions de traitement des données font partie de votre contrat avec Adobe ; classez-les dans vos dossiers.",
      },
      order: {
        title: "Ordre des générateurs d’images",
        intro:
          "Quel générateur connecté crée une image en premier. Les photos et images de couverture suivent une liste, les illustrations et diagrammes l’autre ; un générateur absent d’une liste n’est pas utilisé pour ce type. Sans ordre propre, celui de la plateforme s’applique.",
        photo: "Photos et images de couverture",
        drawing: "Illustrations et diagrammes",
        own: "L’ordre propre de votre organisation s’applique.",
        platform: "L’ordre de la plateforme s’applique.",
        notConnected: "non connecté",
        up: "Monter",
        down: "Descendre",
        remove: "Retirer",
        add: "Ajouter {provider}",
        save: "Enregistrer l’ordre",
        follow: "Utiliser l’ordre de la plateforme",
        saved: "Ordre enregistré.",
      },
    },
    pexelsAbout:
      "Photos gratuites de Pexels pour les couvertures de cours. La photo choisie est téléchargée ; le photographe est crédité sous la couverture.",
    pexelsWhere: "Gratuit sur pexels.com/api : demandez une clé API.",
    pixabayAbout:
      "Photos gratuites de Pixabay pour les couvertures de cours. La photo choisie est téléchargée ; le photographe est crédité sous la couverture.",
    pixabayWhere: "Gratuit sur pixabay.com/api/docs : votre clé s’y affiche une fois connecté.",
    heygenAbout:
      "Vidéos d’avatar à partir d’un script ou d’un modèle, le Video Agent (une vidéo à partir d’un prompt et de vos documents) et traduction dans de nombreuses langues.",
    heygenWhere: "Dans HeyGen : Paramètres → API → copiez la clé API.",
    heygenNote:
      "Les comptes HeyGen gratuits sont réservés à un usage privé. Utilisez une offre payante pour la formation.",
    synthesiaAbout:
      "Vidéos d’avatar à partir de scripts et de modèles, vidéos de test gratuites avec filigrane, et doublage dans de nombreuses langues.",
    synthesiaWhere: "Dans Synthesia : Compte → Intégrations → clé API. L’API nécessite une offre payante qui l’inclut.",
    notConnected: "Non connecté",
    connectedAs: "Connecté à {account}",
    connected: "Connecté",
    keyHint: "Clé {hint}",
    webhookOn: "Notifications actives",
    webhookOff: "Pas de notifications : l’état des vidéos est vérifié régulièrement, à quelques minutes d’intervalle.",
    apiKey: "Clé API",
    apiKeyReplace: "Saisissez une nouvelle clé pour remplacer celle enregistrée.",
    apiKeyKeep: "Laissez vide pour conserver la clé enregistrée ; une nouvelle la remplace.",
    connect: "Connecter",
    replace: "Remplacer la clé",
    apply: "Appliquer",
    checking: "Vérification auprès de {provider}…",
    saved: "Connecté. {provider} a accepté la clé.",
    disconnect: "Déconnecter",
    disconnectConfirm:
      "Déconnecter {provider} ? Les formateurs ne pourront plus créer de nouvelles vidéos avec ce service tant que vous ne l’aurez pas reconnecté. Les vidéos déjà dans la médiathèque sont conservées.",
    disconnected: "{provider} a été déconnecté.",
  },
} satisfies Widen<typeof en>;
