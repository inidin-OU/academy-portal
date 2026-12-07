// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../../en/admin/channels-hr";
import type { Widen } from "../../../types";

export default {
  hrEvidence: {
    title: "Justificatifs vers le SIRH",
    intro: {
      personio:
        "Les formations terminées reviennent dans Personio : le certificat en PDF dans le dossier de la personne, dans la catégorie de documents de votre choix.",
      factorial:
        "Les formations terminées reviennent dans Factorial : chaque cours comme formation externe avec la date d’achèvement de la personne ; avec un auteur choisi, aussi le certificat dans ses documents.",
      hibob:
        "Les formations terminées reviennent dans Bob : une entrée par formation dans la table personnalisée de votre choix (créez-la d’abord dans Bob, par exemple avec cours, date d’achèvement et validité).",
      odoo: "Les formations terminées reviennent dans Odoo : une ligne dans le CV de l’employé (type Formation s’il existe) et le certificat en pièce jointe.",
      frappe:
        "Les formations terminées reviennent dans Frappe HRMS : un commentaire sur la fiche de l’employé et le certificat en pièce jointe privée.",
    },
    saved: "Enregistré.",
    enabled: "Transmettre les formations terminées des personnes issues du SIRH",
    pdf: "Joindre le certificat en PDF",
    mandatoryOnly: "Formations obligatoires uniquement",
    category: "Catégorie de documents dans Personio",
    choose: "Choisir…",
    none: "Ne pas utiliser",
    table: "Table personnalisée dans Bob",
    columns: {
      course: "Colonne du cours",
      completedAt: "Colonne de la date d’achèvement",
      validUntil: "Colonne « valable jusqu’au »",
      score: "Colonne du score (%)",
    },
    author: "Auteur des certificats dans Factorial (e-mail)",
    authorHint:
      "Factorial exige une personne comme auteur des documents importés. Laissez vide pour transmettre les achèvements sans PDF.",
    sent: "{n} transmis",
    pending: "{n} en attente",
    failed: "{n} en échec",
    since: "Formations terminées depuis le {date}.",
    status: {
      pending: "En attente",
      sent: "Transmis",
      failed: "Échec",
    },
    retry: "Réessayer",
  },
  outlook: {
    title: "Calendrier Outlook",
    intro:
      "Les sessions en direct et rendez-vous de mentorat réservés vont directement dans le calendrier Outlook des personnes ; modifications et annulations suivent. L’application Entra de votre connexion Microsoft est utilisée. Les autres reçoivent l’invitation par e-mail comme avant.",
    needsMicrosoft:
      "Configurez d’abord la connexion Microsoft (Entra ID) sous Connexion ; Outlook utilise son inscription d’application.",
    step1:
      "Dans Microsoft Entra ID, ouvrez l’inscription d’application → Autorisations d’API → Microsoft Graph → Autorisations d’application → {permission}, puis accordez le consentement administrateur.",
    step2:
      "Recommandé : limitez l’application aux boîtes aux lettres des apprenants avec une stratégie d’accès aux applications ou le RBAC pour applications dans Exchange Online.",
    step3: "Choisissez la connexion ici, activez-la et envoyez-vous un test.",
    connection: "Connexion Microsoft",
    enable: "Activer",
    saved: "Enregistré.",
    ready: "Actif",
    problem: "Problème",
    lastUsed: "Dernière entrée ajoutée le {date}.",
    notUsed: "Aucune entrée ajoutée pour l’instant.",
    test: "Tester avec mon calendrier",
    tested: "Outlook a accepté une entrée de test ; elle a été retirée.",
    remove: "Désactiver",
    removeConfirm:
      "Ne plus ajouter d’entrées dans Outlook ? Les entrées existantes restent ; les modifications ultérieures partent sous forme d’invitations par e-mail.",
  },
  msteams: {
    intro:
      "L’académie comme application dans Teams : chacun voit ses formations obligatoires (et celles de son équipe) dans un onglet, connecté via Teams, et peut recevoir des notifications dans son flux d’activité. Elle utilise l’application Entra de votre organisation, celle de votre connexion Microsoft.",
    needsMicrosoft:
      "Configurez d’abord la connexion Microsoft (Entra ID) sous Connexion ; l’application Teams utilise son inscription d’application.",
    connection: "Connexion Microsoft à utiliser",
    connectionHint: "L’inscription d’application dont l’application Teams utilise l’ID client.",
    activity: "Notifications dans le flux d’activité Teams (nécessite l’autorisation Graph {permission})",
    saved: "Enregistré.",
    ready: "Configurée",
    version: "Version du package 1.0.{version}",
    moved:
      "L’académie a déménagé à une nouvelle adresse. Téléchargez à nouveau le package et chargez-le dans le centre d’administration Teams comme mise à jour (Gérer les applications → l’application → Mettre à jour), pour que Teams continue de l’ouvrir.",
    revised:
      "Le package contient de nouveaux textes : le bot de connaissances indique désormais qu’il s’agit d’un assistant IA. Téléchargez à nouveau le package et importez-le dans le centre d’administration de Teams en tant que mise à jour (Gérer les applications → l’application → Mettre à jour).",
    step1:
      "Dans Microsoft Entra ID, ouvrez cette inscription d’application → Exposer une API, et définissez l’URI d’ID d’application sur :",
    step2: "Ajoutez l’étendue access_as_user (consentement des administrateurs et des utilisateurs) :",
    step3: "Ajoutez Teams comme applications clientes autorisées de cette étendue :",
    step4:
      "Sous Autorisations d’API, ajoutez Microsoft Graph → Autorisations d’application → {permission}, et accordez le consentement administrateur.",
    step5:
      "Téléchargez le package de l’application et importez-le dans le centre d’administration Teams (Applications Teams → Gérer les applications → Charger une nouvelle application), puis mettez-la à la disposition de vos collaborateurs. Après une modification ici, importez le nouveau package.",
    download: "Télécharger le package de l’application",
    test: "M’envoyer une notification de test",
    tested: "Envoyée. Regardez votre flux d’activité Teams.",
    bot: "Bot de connaissances : les personnes interrogent les documents de leur organisation dans une conversation privée avec l’application",
    botHint:
      "Réponses uniquement à partir de ce que chaque personne peut lire, avec des liens vers les sources. Nécessite les sources de connaissances et le compagnon d’apprentissage IA ; la conversation apparaît aussi dans le compagnon, dans le navigateur.",
    botStep1:
      "Dans le portail Azure, créez un Azure Bot (le niveau F0 est gratuit) : type Single Tenant, « Utiliser une inscription d’application existante » avec l’ID client et l’annuaire de cette inscription.",
    botStep2: "Sous Configuration, indiquez comme point de terminaison de messagerie :",
    botStep3: "Sous Canaux, ajoutez Microsoft Teams. Téléchargez ensuite le nouveau package et importez-le.",
    remove: "Retirer l’application Teams",
    removeConfirm:
      "Retirer l’application Teams ? Les onglets ne se connectent plus et les notifications repassent par e-mail.",
  },
  delivery: {
    title: "Notifications",
    default: "Comment les personnes sont informées des formations",
    hint: "Chacun peut choisir autrement sous Mon compte. Sans canal configuré, c’est l’e-mail.",
    saved: "Enregistré.",
  },
  slack: {
    intro:
      "Installez l’app Slack de la plateforme dans votre espace : les personnes voient alors leurs formations dans l’onglet Accueil et peuvent choisir de recevoir les rappels en message direct. Les personnes sont retrouvées par leur adresse e-mail.",
    install: "Installer dans Slack",
    installed: "Installée",
    installedNow: "Slack est installé.",
    cancelled: "L’installation a été annulée dans Slack.",
    failed:
      "Slack n’a pas pu être installé. Réessayez, ou vérifiez que cet espace n’est pas déjà utilisé par une autre organisation.",
    defaultHint: "Chacun peut choisir sous Mon compte.",
    saved: "Enregistré.",
    test: "M’envoyer un message de test",
    tested: "Envoyé. Regardez dans Slack.",
    remove: "Retirer de Slack",
    removeConfirm: "Retirer l’app Slack ? Son accès est révoqué immédiatement ; les rappels repassent par e-mail.",
  },
  hr: {
    identityPending:
      "{count} mises à jour de l’annuaire de connexion sont en attente. Elles seront réessayées automatiquement.",
    identityHint:
      "Les noms et l’e-mail peuvent être gérés par le système RH. Un changement d’e-mail exige un domaine vérifié de l’organisation et déconnecte la personne.",
    statusHint: "Un statut personnalisé doit contenir ACTIVE ou INACTIVE.",
    mappingTitle: "Champs source",
    mappingHint:
      "Les champs standard restent utilisés tant que vous ne choisissez pas d’attribut personnalisé. Chargez les identifiants disponibles après la connexion. Une valeur vide efface un champ ; un attribut indisponible arrête l’exécution.",
    loadFields: "Charger les attributs source",
    endDate: "Dernier jour d’emploi",
    managerMappingHint: "L’attribut doit contenir l’identifiant personnel du responsable dans {system}.",
    managerMappingHintGeneric:
      "La valeur doit correspondre au responsable selon le critère défini dans « Associer les personnes par » (adresse e-mail ou numéro d’employé).",
    attributeKind: "Référence de l’attribut",
    notMapped: "Aucune source choisie",
    standardField: "Champ standard",
    attributeId: "Identifiant de l’attribut",
    globalId: "Identifiant global",
    timeZone: "Fuseau horaire de l’organisation",
    timeZoneHint:
      "Les exécutions quotidiennes et les dates d’emploi utilisent cette heure locale ; laissé vide, le fuseau horaire de votre organisation. Les exécutions manquées sont rattrapées plus tard dans la journée.",
    title: "Système RH",
    intro:
      "Reprenez vos collaborateurs depuis votre système RH : les nouveaux salariés sont ajoutés ; le poste, le département, le site, la date d’entrée et le responsable sont repris de celui-ci, et les personnes parties sont suspendues (jamais supprimées). Chaque exécution est listée avec ses modifications.",
    connect: "Connecter le SIRH",
    steps: {
      access: "Système et accès",
      fields: "Champs et mappage",
      schedule: "Adéquation entre les personnes et le planning",
    },
    runsMore: "Afficher plus ({count} plus)",
    system: "SIRH",
    hookDocsFor: "Documentation des webhooks de {system}",
    baseUrl: "Adresse de votre instance",
    baseUrlHint:
      "En https et joignable depuis Internet. Les instances uniquement sur votre réseau interne se connectent via le connecteur local.",
    database: "Base de données Odoo",
    mappingHintFields: "Facultatif : reprendre un champ de votre SIRH par son nom technique.",
    fieldName: "Nom du champ",
    authorizeHint:
      "OrangeHRM n’ouvre l’accès qu’après l’accord unique d’un administrateur. Enregistrez cette adresse de redirection pour le client OAuth dans OrangeHRM (Admin → Configuration → Register OAuth Client), puis autorisez l’accès.",
    authorize: "Autoriser l’accès dans OrangeHRM",
    authorized: "Accès à OrangeHRM autorisé. Créez maintenant un aperçu.",
    authorizationFailed:
      "OrangeHRM n’a pas autorisé l’accès. Vérifiez le client et l’adresse de redirection, puis réessayez.",
    webhookHintFrappe:
      "Dans Frappe, créez un webhook pour le document Employee (après insertion, après enregistrement) avec cette adresse, activez la sécurité et saisissez son secret ici. Les modifications lancent alors une synchronisation.",
    howTo: {
      personio:
        "Dans Personio, créez des identifiants API sous Paramètres → Intégrations → Identifiants API avec accès en lecture aux personnes, contrats, unités organisationnelles et lieux de travail, puis saisissez-les ici.",
      frappe:
        "Dans Frappe HRMS, ouvrez l’utilisateur qui lit les employés (droits de lecture sur Employee et Department), générez les clés sous Paramètres → Accès API et saisissez la clé et le secret ici.",
      orangehrm:
        "Dans OrangeHRM 5, enregistrez un client OAuth sous Admin → Configuration → Register OAuth Client avec l’adresse de redirection affichée après l’enregistrement, puis saisissez son ID et son secret ici.",
      odoo: "Dans Odoo, créez une clé API pour un utilisateur ayant accès en lecture aux employés (Préférences → Sécurité du compte → Nouvelle clé API). Saisissez l’identifiant, la clé et la base de données. Odoo 18 et 19 sont pris en charge.",
      horilla:
        "Dans Horilla, utilisez un compte autorisé à voir tous les employés. Saisissez son nom d’utilisateur et son mot de passe ; la plateforme se connecte via l’API de Horilla.",
      file: "Un fichier d’export, par exemple un rapport Workday ou un export DATEV, SAP ou Excel, enregistré en CSV là où la plateforme le récupère selon un calendrier : via HTTPS ou sur un serveur SFTP. La première ligne nomme les colonnes ; l’identifiant est l’adresse e-mail ou le matricule, selon « Associer les personnes par ». Dates au format 2025-03-31 ou 31.03.2025.",
      datev:
        "Un export des données de base de DATEV Lohn und Gehalt ou LODAS (Daten-Analyse-System, par exemple l’évaluation « Stammdatenexport »), enregistré en CSV avec une ligne d’en-tête là où la plateforme le récupère selon le planning : en HTTPS ou sur un serveur SFTP. Si DATEV ne tourne que dans votre réseau ou chez votre expert-comptable, utilisez le connecteur local avec les noms de colonnes DATEV. Les noms de champs allemands comme Personalnummer, Vorname, Familienname, E-Mail, Tätigkeit, Abteilung, Betriebsstätte, Eintrittsdatum et Austrittsdatum sont reconnus ; choisissez d’autres colonnes ci-dessous. Associez les personnes par matricule si l’export ne contient pas d’adresse e-mail pour tout le monde.",
      rest: "Tout SIRH dont l’API liste les personnes en JSON. Décrivez-la : l’adresse de la liste, la connexion, l’enchaînement des pages et l’emplacement de l’identifiant et de chaque champ dans l’entrée d’une personne. L’aperçu montre ensuite ce qu’une synchronisation changerait.",
      connector:
        "Pour les sources RH inaccessibles depuis Internet : un DATEV local, Active Directory ou LDAP, une base RH. Un connecteur fonctionne dans votre réseau, lit la source avec ses propres identifiants, qui ne le quittent jamais, et répond à la plateforme par une connexion sortante. Les sources de connaissances n’ont pas besoin d’être activées.",
      factorial:
        "Dans Factorial, créez une clé API sous Paramètres → Clés API (accès à toute l’entreprise) et saisissez-la ici.",
      hibob:
        "Dans Bob, créez un utilisateur de service (Paramètres → Intégrations → Service users) avec accès en lecture aux champs de base, de travail et de cycle de vie des employés, puis saisissez son ID et son jeton ici.",
      workday:
        "Dans Workday, créez un Integration System User (ISU) avec son propre groupe de sécurité et un accès Get aux données des collaborateurs, aux organisations et aux sites. Créez un rapport personnalisé avancé de tous les collaborateurs, partis compris, avec ces alias de colonnes : Employee_ID, Email, First_Name, Last_Name, Business_Title, Department, Location, Hire_Date, Termination_Date, Active et Manager_ID (l’Employee_ID du responsable). Activez-le comme service web, partagez-le avec l’ISU et saisissez ici l’adresse du rapport (Actions → Service web → Afficher les URL, JSON) ainsi que le nom et le mot de passe de l’ISU.",
      successfactors:
        "Dans SuccessFactors, créez un utilisateur technique avec des droits de lecture (Role-Based Permissions) sur les utilisateurs et leurs informations de poste. Générez une paire de clés, enregistrez le certificat X.509 sous Admin Center → Manage OAuth2 Client Applications et saisissez ici le serveur API de votre centre de données, le Company ID, l’ID de l’utilisateur technique, la clé API du client et la clé privée. La plateforme signe elle-même son assertion SAML ; l’authentification Basic, que SAP retire, n’est pas utilisée.",
    },
    credentials: {
      personio: {
        id: "ID client",
        secret: "Secret client",
      },
      frappe: {
        id: "Clé API",
        secret: "Secret API",
      },
      orangehrm: {
        id: "ID client",
        secret: "Secret client",
      },
      odoo: {
        id: "Identifiant",
        secret: "Clé API",
      },
      horilla: {
        id: "Nom d’utilisateur",
        secret: "Mot de passe",
      },
      sftp: {
        id: "Nom d’utilisateur",
        secret: "Mot de passe",
      },
      basic: {
        id: "Nom d’utilisateur",
        secret: "Mot de passe",
      },
      bearer: {
        id: "Jeton",
        secret: "Jeton",
      },
      rest_header: {
        id: "Clé API",
        secret: "Clé API",
      },
      oauth2: {
        id: "ID client",
        secret: "Secret client",
      },
      factorial: {
        id: "Clé API",
        secret: "Clé API",
      },
      hibob: {
        id: "ID de l’utilisateur de service",
        secret: "Jeton",
      },
      workday: {
        id: "Integration System User",
        secret: "Mot de passe",
      },
      successfactors: {
        id: "Utilisateur technique (ID)",
        secret: "Clé API du client OAuth",
      },
    },
    fileKind: "Fichier CSV (HTTPS ou SFTP)",
    datevKind: "DATEV Lohn und Gehalt / LODAS (fichier d’export)",
    workday: {
      reportUrl: "Adresse du rapport (service web)",
      reportUrlHint:
        "L’adresse JSON du rapport personnalisé dans Workday, …/ccx/service/customreport2/… ; en https et accessible depuis Internet.",
    },
    successfactors: {
      apiServer: "Serveur API",
      apiServerHint:
        "L’adresse API de votre centre de données, par exemple https://api55.sapsf.eu (voir la liste des serveurs API de SAP).",
      companyId: "Company ID",
      privateKey: "Clé privée (PEM)",
      privateKeyHint: "La clé RSA non chiffrée dont le certificat est enregistré auprès du client OAuth.",
      privateKeyKeep: "Laissez vide pour conserver la clé enregistrée.",
    },
    mappingHintColumns:
      "Les colonnes sont lues par leur nom standard (voir le fichier d’exemple) ; choisissez ici une autre colonne pour un champ.",
    columnName: "Colonne",
    file: {
      transport: "Récupéré via",
      encoding: "Encodage",
      delimiter: "Séparateur",
      auto: "Détecter",
      tab: "Tabulation",
      url: "Adresse du fichier",
      auth: "Connexion",
      authNone: "Aucune",
      authBasic: "Nom d’utilisateur et mot de passe",
      authBearer: "Jeton",
      host: "Serveur SFTP",
      port: "Port",
      path: "Chemin du fichier",
      trusted: "Clé d’hôte approuvée : {fingerprint}",
      sample: "Télécharger un fichier d’exemple",
      hostUnknown:
        "Le serveur SFTP présente cette clé d’hôte. Comparez-la avec la clé que vous donne l’administrateur du serveur, puis approuvez-la.",
      hostChanged:
        "La clé d’hôte du serveur SFTP a changé. Le serveur a peut-être été remplacé, ou quelqu’un s’interpose. N’approuvez la nouvelle clé qu’après confirmation par son administrateur.",
      trustKey: "Approuver cette clé et enregistrer",
      privateKey: "Clé privée (au lieu d’un mot de passe)",
      privateKeyHint: "OpenSSH ou PEM. Avec une phrase secrète, saisissez-la comme mot de passe.",
    },
    restKind: "Autre API RH (REST, JSON)",
    mappingHintPaths:
      "Où se trouve chaque champ dans l’entrée d’une personne, sous forme de chemin comme work.email ; « Charger les champs » liste les chemins de la première personne.",
    jsonPath: "Chemin JSON",
    rest: {
      url: "Adresse de la liste des personnes",
      urlHint: "Avec d’éventuels paramètres fixes. En https et joignable depuis Internet.",
      auth: "Connexion",
      auths: {
        none: "Aucune",
        header: "Clé API dans un en-tête",
        bearer: "Jeton Bearer",
        basic: "Nom d’utilisateur et mot de passe",
        oauth2: "OAuth 2.0 Client Credentials",
      },
      headerName: "Nom de l’en-tête",
      tokenUrl: "Adresse du jeton",
      scope: "Scope (facultatif)",
      itemsPath: "Chemin de la liste dans la réponse",
      itemsPathHint: "Vide si la réponse est elle-même la liste.",
      idPath: "Chemin de l’identifiant de la personne",
      pagination: "Pages",
      modes: {
        none: "Tout en une réponse",
        page: "Numéro de page",
        offset: "Décalage",
        cursor: "Curseur",
        next_url: "Adresse de la page suivante",
      },
      param: "Paramètre",
      cursorPath: "Chemin du curseur suivant",
      nextPath: "Chemin de l’adresse de la page suivante",
      size: "Taille de page",
      sizeHint: "Nom du paramètre (facultatif) et nombre par page.",
      sizeParam: "Paramètre",
      start: "Première page",
    },
    connectorKind: "Connecteur local (derrière votre pare-feu)",
    connector: {
      type: "Connecteur",
      typeHint:
        "academy.people-ldap pour Active Directory ou LDAP, academy.people-csv pour un fichier d’export sur un serveur local, ou l’identifiant de votre propre connecteur.",
      create: "Créer le connecteur",
      defaultName: "Connecteur RH",
      made: "Connecteur {type}",
      online: "Connecté",
      offline: "Non connecté",
      tokenOnce:
        "Copiez ces valeurs maintenant ; le jeton n’est affiché qu’une fois. Définissez-les là où le connecteur fonctionne.",
      start:
        "Démarrez ensuite le connecteur (voir « Connecteurs RH locaux » dans la documentation) et cliquez sur « Enregistrer et vérifier ».",
    },
    webhookHintFactorial:
      "Dans Factorial, abonnez un webhook aux créations, modifications et départs d’employés avec cette adresse et un challenge de votre choix (au moins 16 caractères), puis saisissez le même challenge ici. Les modifications lancent alors une synchronisation.",
    webhookHintHibob:
      "Dans Bob, ajoutez un webhook (v2) pour les événements employés (created, updated, joined, left) avec cette adresse et saisissez son secret ici. Bob signe chaque appel ; les modifications lancent alors une synchronisation.",
    clientId: "ID client",
    clientSecret: "Secret client",
    keepSecret: "Laissez vide pour conserver {hint}.",
    ownedFields: "Champs gérés par le système RH",
    ownedFieldsHint: "Ils ne peuvent plus être modifiés ici à la main, par CSV, SCIM ou Entra.",
    fields: {
      firstName: "Prénom",
      lastName: "Nom",
      email: "E-mail",
      status: "Statut d’emploi",
      jobTitle: "Poste",
      department: "Département",
      location: "Site",
      employeeNumber: "Matricule",
      entryDate: "Date d’entrée",
      managerId: "Responsable",
    },
    matchBy: "Trouver les personnes par",
    matchEmail: "Adresse e-mail",
    matchNumber: "Matricule",
    teamsFrom: "Équipes depuis",
    noTeams: "Pas d’équipes",
    syncHour: "Exécution quotidienne à",
    createPeople: "Ajouter les nouveaux salariés (seulement les adresses de vos domaines validés)",
    deactivate: "Suspendre les personnes parties, ou absentes du système RH lors de deux exécutions",
    enabled: "Exécuter chaque jour",
    saveAndCheck: "Enregistrer et vérifier",
    saved: "Enregistré et vérifié.",
    running: "Chaque jour",
    notConfirmed: "Pas encore confirmé",
    off: "Désactivé",
    lastSuccess: "dernière exécution {when}",
    confirmHint:
      "Vérifiez d’abord l’aperçu. La première exécution confirme la connexion ; ensuite, la synchronisation s’exécute chaque jour.",
    preview: "Aperçu",
    runNow: "Exécuter maintenant",
    confirmAndRun: "Confirmer et exécuter",
    confirmRun:
      "Reprendre maintenant les changements de l’aperçu ? Les personnes sont ajoutées, modifiées et suspendues comme indiqué.",
    settings: "Paramètres",
    webhook: "Adresse de webhook",
    webhookHint:
      "Créez dans Personio un webhook à cette adresse pour les changements de personnes et d’emploi. Créez son secret de signature dans Personio, puis saisissez ici ce secret et l’identifiant de l’entreprise. Les changements attendent l’activation et la confirmation de la connexion RH.",
    suppressed: "{count} identités sources effacées ont été exclues de cette exécution.",
    hookCompany: "Identifiant de l’entreprise Personio",
    hookSecret: "Secret de signature",
    hookRotationHint:
      "Le secret ne sera plus affiché. Lors du renouvellement, mettez les deux systèmes à jour ensemble ; l’ancien secret reste accepté pendant sept jours.",
    hookConfigured: "Envoi signé configuré",
    hookNotConfigured: "Signature non configurée",
    hookPending: "Changements en attente de synchronisation",
    hookReceived: "dernière réception {when}",
    hookRemove: "Désactiver le webhook",
    hookSetupRequired:
      "Configurez les envois signés Personio pour rétablir les mises à jour immédiates. La synchronisation quotidienne continue.",
    disconnect: "Déconnecter",
    disconnectConfirm:
      "Déconnecter le système RH ? Les personnes et leurs données restent ; plus rien n’est synchronisé.",
    failed: "L’exécution a échoué.",
    nothingToDo: "Aucun changement.",
    counts: "{people} personnes · {create} nouvelles · {update} modifiées · {deactivate} suspendues · {error} erreurs",
    modes: {
      preview: "Aperçu",
      apply: "Exécution",
    },
    triggers: {
      schedule: "quotidienne",
      manual: "manuelle",
      webhook: "webhook",
    },
    actions: {
      create: "Nouvelle",
      update: "Modifiée",
      deactivate: "Suspendue",
      reactivate: "Réactivée",
      unchanged: "Inchangée",
      skip: "Ignorée",
      error: "Erreur",
    },
    messages: {
      hr_identity_scope: "La personne doit avoir un compte interne à cette organisation.",
      user_exists: "Cette adresse est déjà utilisée par un autre compte de l’organisation.",
      left: "(partie)",
      not_here: "(absente ici ; l’ajout est désactivé)",
      no_email: "(pas d’adresse e-mail)",
      employee_number_missing: "(matricule manquant)",
      employee_number_ambiguous: "(le matricule correspond à plusieurs personnes)",
      domain_not_proven: "(domaine non validé)",
      manager_not_found: "(responsable introuvable)",
      missing: "(absente du système RH)",
      too_few_people: "(le système RH a renvoyé bien trop peu de personnes ; personne n’a été suspendu)",
      invalid_manager: "(responsable non valide)",
      manager_cycle: "(la ligne hiérarchique serait circulaire)",
    },
  },
} satisfies Widen<typeof en>;
