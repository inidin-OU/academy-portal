// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../../en/knowledge/documents";
import type { Widen } from "../../../types";

export default {
  browse: {
    open: "Parcourir…",
    title: "Chemin",
    top: "Racine",
    enter: "Ouvrir",
    choose: "Choisir",
    chooseHere: "Choisir ce dossier",
    empty: "Aucun dossier ici.",
  },
  documents: {
    intro:
      "Ce que l’analyse a trouvé dans chaque document. Seuls les passages, le résumé et les catégories sont conservés ; l’original reste dans sa source.",
    empty: "Aucun document pour l’instant.",
    source: "Source",
    allSources: "Toutes les sources",
    statusLabel: "Statut",
    allStatuses: "Tous les statuts",
    allTopics: "Tous les thèmes",
    allTypes: "Tous les types",
    search: "Rechercher dans les titres",
    title: "Document",
    type: "Type",
    topics: "Thèmes",
    page: "Page {page} sur {pages}",
    total: "{count, plural, one {# document} other {# documents}}",
    status: {
      awaiting_content: "En attente du contenu",
      pending: "En attente d’analyse",
      processing: "En cours de lecture",
      quarantined: "En attente d'approbation",
      ready: "Prêt",
      review: "À vérifier",
      excluded: "Écarté",
      skipped: "Ignoré",
      failed: "Échec",
    },
    analysing: "En cours d’analyse",
    queued: "Dans la file d’attente pour son analyse.",
    stage: {
      analysing: "Analyse : lit le début et le classe.",
      people: "Retire les personnes qu’il nomme.",
      structure: "Décrit sa structure, sans les personnes qui s’y trouvent.",
    },
    now: {
      awaiting_content: "Attend son contenu : la prochaine synchronisation de la source l’apporte.",
      pending: "Dans la file d’attente pour son analyse.",
      processing: "En cours de lecture.",
      quarantined: "Attend qu’un administrateur approuve le fichier.",
      ready: "Terminé : la recherche, les cours et le bot de connaissances l’utilisent.",
      readySearchOnly:
        "Terminé : seuls la recherche et le bot de connaissances l’utilisent. Un résultat montre le passage avec les noms, lu en direct dans la source, aux personnes autorisées à y lire l’original.",
      review: "Vous attend : publiez-le ou écartez-le.",
      excluded: "Écarté : la recherche, les cours et le bot ne l’utilisent pas.",
      skipped: "Non repris.",
      failed: "Échec.",
    },
    why: {
      confidential:
        "L’analyse l’a jugé confidentiel (contrats, finances, détails de sécurité, etc.) : publiez-le pour le public de sa source, ou écartez-le.",
      restricted:
        "Il a dans sa source des autorisations propres que le connecteur ne peut pas transmettre : publiez-le pour le public de sa source, ou écartez-le.",
    },
    showDetails: "Afficher les détails",
    hideDetails: "Masquer les détails",
    handling: {
      title: "Traitement",
      intro:
        "Comment le portail traite ce document désormais. Sauf avec « Ignorer à l’avenir », un changement le fait analyser à nouveau.",
      auto: "Automatique",
      autoHint:
        "Les règles décident : un document sur des personnes est écarté, un document qui nomme des personnes les perd, les catégories particulières sont retirées entièrement.",
      skip: "Ignorer à l’avenir",
      skipHint:
        "Écarté et non analysé à nouveau, même s’il change dans sa source. Coché automatiquement quand les règles écartent un document.",
      force: "Traiter quand même",
      forceHint:
        "Jamais écarté à cause de ses personnes : elles sont retirées de chaque passage (noms, adresses e-mail, numéros de téléphone …), les passages sur la santé, les convictions et autres restent retirés entièrement, et le document donne un résultat.",
      search_only: "Recherche uniquement",
      search_onlyHint:
        "Traité comme avec « Traiter quand même », mais utilisé uniquement par la recherche et le bot de connaissances, jamais par les cours ni le mentor. Un résultat montre le passage avec les vrais noms, lu en direct dans la source, aux personnes autorisées à y lire l’original.",
      byRules:
        "Défini automatiquement : les règles ont écarté ce document. Choisissez un autre traitement pour qu’il soit relu.",
      skipNote:
        "Il est désormais ignoré, même s’il change dans sa source. Choisissez une autre option sous Traitement pour qu’il soit relu.",
      skipConfirm:
        "Ignorer ce document à l’avenir ? Ses passages sont supprimés et il n’est plus analysé tant que vous ne choisissez pas autre chose.",
      searchOnlyConfirm:
        "Recherche uniquement : les personnes autorisées à lire l’original dans sa source voient ses passages avec les vrais noms dans la recherche et dans le bot de connaissances. Votre organisation décide que c’est approprié pour ce document. Continuer ?",
    },
    peopleRemoved: "Données personnelles supprimées : {kinds}. Le contenu métier reste.",
    oldRule:
      "Exclu en vertu de la règle précédente, qui excluait tout document mentionnant une personne. Relisez-le pour appliquer la règle actuelle : « Réanalyser » pour un document de connecteur, ou téléchargez-le à nouveau.",
    removedKind: {
      names: "{count, plural, one {# nom} other {# noms}}",
      cells: "{count, plural, one {# cellule de tableau} other {# cellules de tableau}}",
      emails: "{count, plural, one {# adresse e-mail} other {# adresses e-mail}}",
      phones: "{count, plural, one {# numéro de téléphone} other {# numéros de téléphone}}",
      ibans: "{count, plural, one {# IBAN} other {# IBAN}}",
      logins: "{count, plural, one {# nom d’utilisateur} other {# noms d’utilisateur}}",
      special:
        "{count, plural, one {# passage sur la santé, les convictions ou similaire} other {# passages sur la santé, les convictions ou similaire}}",
    },
    cutPassages:
      "{count, plural, one {# passage} other {# passages}} au-delà de la limite par document n’ont pas été repris.",
    cut: {
      limit_storage:
        "{count, plural, other {Lecture partielle : # passages dépassant la capacité de stockage de l’organisation n’ont pas été conservés. Une extension de stockage permet de libérer de l’espace.} one {Lecture partielle : # passage dépassant la capacité de stockage de l’organisation n’a pas été conservé. Une extension de stockage permet de libérer de l’espace.}}",
      limit_rows:
        "{count, plural, other {Lecture partielle : # lignes au-delà de la limite par feuille n’ont pas été conservées.} one {Lecture partielle : #e ligne au-delà du nombre de lignes par feuille lu par la plateforme n’a pas été conservée.}}",
      limit_pages:
        "{count, plural, other {Lecture partielle : # passages au-delà du nombre de pages par fichier lues par la plateforme n’ont pas été conservés.} one {Lecture partielle : # passage au-delà du nombre de pages par fichier lues par la plateforme n’a pas été conservé.}}",
    },
    partial: "Lu en partie",
    copyProtected: "Protégé contre la copie",
    copyProtectedHint:
      "Un PDF qui restreint la copie, lu après que votre organisation a confirmé ses droits sur le contenu.",
    copyProtectedConfirm: "Confirmer les droits et lire",
    copyProtectedQuestion:
      "Votre organisation a-t-elle le droit d’utiliser le contenu de « {title} » pour ses connaissances, bien que le PDF restreigne la copie ? Comme il est chiffré, il ne peut pas être vérifié quant aux scripts ou autres contenus actifs. Votre confirmation est enregistrée avec votre nom.",
    gapPages: "Pages concernées : {pages}.",
    gap: {
      reader_partial:
        "Le lecteur de documents n’a traité qu’une partie du document : certaines pages ou sections sont manquantes (erreurs : {count}).",
      ocr_failed:
        "La reconnaissance optique de caractères (OCR) a échoué sur une partie de ces pages : le texte est manquant (erreurs : {count}).",
      pictures_unread:
        "Images non lues : {count}. Nombre d'images par document dépassé, images non descriptibles ou aucune description d'image n'est configurée. Les petites icônes et les images qui reviennent sans cesse (un logo sur chaque diapositive, par exemple) ne sont pas comptées.",
      pages_without_text:
        "Pages sans texte : {count}. Pages vierges ou scans que la reconnaissance de texte n’a pas pu lire.",
      pages_unknown:
        "Le nombre de pages n’a pas pu être déterminé, donc il est impossible de vérifier si toutes les pages ont été lues.",
      notes_unread: "Diapositives dont les notes de présentation n’ont pas pu être lues : {count}.",
      formulas_without_value:
        "Cellules avec une formule mais sans résultat enregistré : {count}. Academy ne calcule pas les formules : ouvrez le fichier dans son programme, enregistrez-le et envoyez-le à nouveau.",
    },
    progress: {
      bytes: "{done} sur {total} lu",
      bytesSoFar: "{done} lues jusqu'à présent",
      rows: "Lignes {done} sur {total}",
      rowsSoFar: "{done} lignes jusqu'à présent",
      pages: "Page {done} sur {total}",
      pagesSoFar: "{done} pages lues",
    },
    structureOnly:
      "Un document sur des personnes : seule sa structure est conservée (ses parties, ses champs et leur signification), sans valeurs ni personnes.",
    reason: {
      review_required:
        "En attente de votre modèle de contrôle : en mode protection, les documents ne sont lus que par lui. Configurez-le sous Protection des données.",
      review_changed:
        "En attente : l’adresse ou le certificat de votre modèle de contrôle a changé depuis sa confirmation. Confirmez-le à nouveau sous Protection des données.",
      review_failed:
        "En attente : votre modèle de contrôle n’est pas joignable. Aucun autre modèle ne lit à sa place ; une nouvelle tentative suit bientôt.",
      review_managed_changed:
        "En attente : le serveur du modèle de vérification que la plateforme héberge pour vous a changé. La plateforme le vérifie ; en attendant, vous pouvez le désactiver sous Protection des données et utiliser le vôtre.",
      review_managed_failed:
        "En attente : le modèle de vérification que la plateforme héberge pour vous est injoignable. Aucun autre modèle ne lit à sa place ; un nouvel essai a lieu sous peu.",
      protection_review:
        "Mode protection : seule la structure a été conservée ; une personne la valide avant son utilisation.",
      review_expired:
        "A attendu sept jours son analyse : son texte a été supprimé. Il sera relu lors de la prochaine synchronisation de la source.",
      structure_leak:
        "La description de la structure semble reprendre une valeur de l’original. Vérifiez-la avant qu’elle soit utilisée.",
      structure_unrecognised:
        "Écarté : un document sur des personnes dont la mise en page n’a pas pu être reconnue avec certitude. Ni son texte ni une description ne sont conservés.",
      people_partial:
        "Des données personnelles ont été supprimées, mais le document est plus long que ce que leur recherche a couvert. Vérifiez-le avant qu’il soit utilisé.",
      personal_data:
        "Écarté : il porte sur des personnes (candidature, dossier du personnel, évaluation, etc.). Ni son texte ni un résumé ne sont conservés.",
      excluded_by_admin: "Écarté par un administrateur.",
      skipped_by_admin: "Ignoré par un administrateur : il n’est plus analysé, même s’il change dans sa source.",
      content_type_unsupported: "Ce type de contenu n’est pas encore traité.",
      file_type_unsupported: "Ce type de fichier ne peut pas être lu.",
      file_type_mismatch: "Le contenu du fichier ne correspond pas à son nom ; il n'a donc pas été lu.",
      table_unreadable:
        "Le tableau n'a pas pu être lu : son contenu n'est pas une feuille valide (ou il déclare un type de document).",
      table_reader_failed:
        "Le lecteur de tableaux de la plateforme a échoué sur ce fichier ; le fichier lui-même n'en est pas la cause. L'exploitant de la plateforme en voit la raison dans le journal.",
      table_too_large:
        "Le tableau est trop volumineux pour être lu dans les limites de mémoire et de temps impartis par la plateforme.",
      unpacked_too_large:
        "Le fichier se décompresse en plus que ce que la plateforme autorise ; il n'a donc pas été lu.",
      image_too_large: "L'image compte plus de pixels que la plateforme ne l'autorise ; elle n'a donc pas été lue.",
      active_content:
        "Le fichier contient quelque chose qui s'exécute ou se lance (macros, scripts, programmes intégrés) ; il n'a donc pas été lu.",
      malware_found: "L'antivirus a trouvé un logiciel malveillant dans le fichier. Il a été supprimé sans être lu.",
      scanner_unavailable:
        "L'antivirus n'était pas disponible ; le fichier sera lu lors de la prochaine synchronisation.",
      no_speech_recognition:
        "L'organisation n'a pas connecté sa propre reconnaissance vocale ; l'enregistrement n'a donc pas été écouté. Connectez-en une sous Intégrations → IA.",
      media_too_long: "L'enregistrement est plus long que ce que la plateforme autorise ; il n'a donc pas été lu.",
      instructions_suspected:
        "Le texte semble donner des instructions à une IA ou contient du texte caché. Vérifiez-le avant son utilisation.",
      unreadable: "Le fichier n’a pas pu être lu.",
      encrypted:
        "Le fichier est chiffré ou protégé par un mot de passe, il n’a donc pas pu être lu. Enregistrez-le sans protection et téléchargez-le à nouveau.",
      ocr_failed:
        "La reconnaissance optique de caractères (OCR) a échoué sur ce fichier ; aucune partie de celui-ci n’a donc été lue.",
      reader_unavailable:
        "Le lecteur de documents n’était pas disponible ; le document sera relu à la prochaine synchronisation.",
      empty: "Le document ne contient pas de texte.",
      refused: "L’analyse a été refusée.",
      bad_analysis: "L’analyse n’a donné aucun résultat exploitable.",
      analysis_failed: "L’analyse a échoué.",
      analysis_retrying: "Une tentative d’analyse a échoué ; elle sera relancée dans quelques minutes.",
      analysis_timeout_retrying:
        "Le modèle de langage a mis trop de temps à répondre ; l’analyse sera relancée dans quelques minutes.",
      analysis_timeout:
        "L’analyse a dépassé à plusieurs reprises sa limite de temps et a été abandonnée. Vérifiez le modèle de contrôle ou le modèle de langage, puis relancez l’analyse du document.",
      budget_exhausted: "Le budget IA de l’organisation pour aujourd’hui est épuisé ; l’analyse reprendra demain.",
      ai_not_connected:
        "En attente d’un modèle de langage : l’analyse commence dès qu’un administrateur en connecte un sous Intégrations.",
      not_delivered:
        "Le connecteur n’a pas pu le fournir (voir la dernière synchronisation de la source) ; il sera redemandé s’il change, ou faites-le analyser à nouveau.",
      limit_documents:
        "La limite de documents de votre organisation est atteinte ; il sera repris lors d’une synchronisation ultérieure dès qu’il y aura de la place.",
      limit_storage:
        "La limite de stockage de votre organisation est atteinte ; il sera repris lors d’une synchronisation ultérieure dès qu’il y aura de la place.",
      limit_file_reads:
        "Le quota de fichiers à lire aujourd’hui est épuisé ; il sera lu lors d’une synchronisation ultérieure.",
      copy_protected:
        "Le PDF est chiffré et ne restreint peut-être que la copie. Il ne peut pas être vérifié quant aux scripts ou autres contenus actifs, car il est chiffré. Il sera lu dès qu’un administrateur confirme que votre organisation peut utiliser son contenu (un fichier téléversé : dès qu’il est téléversé à nouveau avec cette confirmation) ; s’il faut un mot de passe pour l’ouvrir, il reste exclu.",
    },
    types: {
      policy: "Politique",
      process: "Processus",
      guide: "Guide",
      product: "Produit",
      faq: "FAQ",
      onboarding: "Intégration",
      training: "Formation",
      minutes: "Procès-verbal",
      template: "Modèle",
      other: "Autre",
    },
    value: {
      high: "Élevée",
      medium: "Moyenne",
      low: "Faible",
      none: "Aucune",
    },
    sensitivityLevel: {
      internal: "Interne",
      confidential: "Confidentiel",
      personal: "Personnel",
    },
    noSummary: "Aucun résumé.",
    trainingValue: "Valeur pédagogique",
    sensitivity: "Sensibilité",
    restricted: "Autorisations",
    restrictedYes: "Possède ses propres autorisations dans la source",
    department: "Service",
    validity: "Validité",
    version: "Version",
    validityProposed:
      "Lu par l’IA mais pas encore validé : aucune action n’est entreprise tant que vous ne l’avez pas confirmé.",
    validityConfirmed: "Confirmé",
    validityEdit: "Confirmer la version et la validité",
    validityFrom: "Valable à partir du",
    validityUntil: "Valable jusqu’au",
    validityVersion: "Version",
    validityConfirm: "Confirmer",
    validityCancel: "Annuler",
    language: "Langue",
    passages: "Passages",
    duplicate: "Doublon",
    duplicateYes: "Le même texte figure dans un autre document",
    nearDuplicate: "Presque identique",
    nearDuplicateOf: "Presque le même texte que « {title} »",
    readers: "Lecteurs (selon la source)",
    labels: "Étiquettes",
    accessUnknown: "Non indiqué par la source : le public de la source s’applique",
    modified: "Modifié",
    analysed: "Analysé",
    original: "Original",
    release: "Valider",
    exclude: "Écarter",
    excludeConfirm: "Écarter ce document ? Ses passages sont supprimés.",
    reanalyse: "Analyser à nouveau",
    reread: "Relire",
    rereadConfirm:
      "Relire ce document depuis sa source, depuis le début ? Ce qui est en cours pour lui s’arrête, et il est analysé à nouveau (avec l’IA de votre organisation).",
    viewOriginal: "Voir l’original",
  },
  review: {
    intro:
      "Les documents confidentiels et ceux qui possèdent leurs propres autorisations dans leur source attendent ici. Validez-les pour le public de leur source, ou écartez-les.",
    empty: "Rien à vérifier.",
  },
  topics: {
    intro:
      "L’analyse propose une structure de thèmes. Modifiez-la, puis confirmez-la : les thèmes confirmés deviennent les compétences de votre organisation, utilisées par les leçons et les parcours d’apprentissage, et les documents y sont classés.",
    proposedTitle: "Proposés",
    proposedIntro: "Renommez, imbriquez, fusionnez ou supprimez les propositions, puis confirmez-les.",
    noProposals: "Aucune proposition.",
    confirmedTitle: "Confirmés",
    noConfirmed: "Aucun thème confirmé pour l’instant.",
    confirm: "Tout confirmer",
    confirmed:
      "{count, plural, one {# thème confirmé} other {# thèmes confirmés}}. Les documents y sont en cours de classement.",
    propose: "Proposer à nouveau",
    proposalAsked: "Une proposition est en cours d’élaboration à partir des documents analysés jusqu’ici.",
    proposing: "Une structure de thèmes est en cours de proposition…",
    filing: "Les documents sont en cours de classement dans les thèmes confirmés…",
    documents: "{count, plural, =0 {aucun document} one {# document} other {# documents}}",
    name: "Nom",
    parent: "Sous",
    noParent: "Niveau supérieur",
    mergeInto: "Fusionner avec",
    merge: "Fusionner",
    deleteConfirm: "Supprimer le thème {name} ? Ses documents sont conservés.",
    add: "Nouveau thème",
    addButton: "Ajouter",
  },
  map: {
    title: "Carte des connaissances",
    totals:
      "{documents, plural, one {# document} other {# documents}} : {ready} prêts, {review} à vérifier, {excluded} écartés",
    usage: "IA ce mois-ci : {tokens} jetons en {calls} appels",
    documents: "{count, plural, one {# document} other {# documents}}",
    highValue: "{count} à forte valeur pédagogique",
    review: "{count} à vérifier",
    conflicts: "{count, plural, one {# contradiction} other {# contradictions}} entre documents",
    fresh: "{percent} % à jour",
    unfiled: "{count, plural, one {# document n’est classé} other {# documents ne sont classés}} dans aucun thème.",
  },
  search: {
    onlySource: "uniquement la source « {name} »",
    fromSource: "Source : {name}",
    names: {
      live: "Noms lus en direct dans la source pour vous ; l’Académie ne les conserve pas.",
      hidden:
        "Noms retirés : la source n’indique pas qui peut le lire, vous n’en faites pas partie, ou elle n’a pas répondu.",
    },
    showAll: "Afficher le passage entier",
    showLess: "Afficher moins",
    label: "Rechercher dans les connaissances",
    placeholder: "Rechercher des passages par mots ou par sens…",
    search: "Rechercher",
    searching: "Recherche…",
    hybrid: "Trouvé par les mots et par le sens.",
    textOnly:
      "Trouvé par les mots seulement (configurez les plongements vectoriels (embeddings) dans Intégrations pour chercher par le sens).",
    none: "Rien n’a été trouvé dans les documents validés.",
    matchedBy: {
      text: "Mots",
      vector: "Sens",
      both: "Mots et sens",
    },
    pick: "Utiliser",
    picked: "Choisi",
  },
  passages: {
    title: "Passages enregistrés ({count})",
    intro:
      "Ce que le portail conserve de ce document, en entier et dans l’ordre – pour vérifier que chaque ligne et chaque page sont arrivées. La lecture est journalisée.",
    number: "Passage {n}",
    more: "Charger plus",
    download: "Tout enregistrer dans un fichier texte",
  },
} satisfies Widen<typeof en>;
