// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../../en/admin/organisation";
import type { Widen } from "../../../types";

export default {
  organisation: {
    parts: {
      general: "Général",
      page: "Page publique",
      legal: "Textes juridiques",
      branding: "Présentation du portail",
      domain: "Domaine personnalisé",
      minors: "Mineurs",
    },
    title: "Profil",
    hint: "Le nom et la description de votre organisation apparaissent sur sa page publique, dans l’annuaire des organismes de formation, à la connexion, sur les badges et dans les e-mails.",
    name: "Nom",
    slug: "L’adresse de votre page reste la même si vous la renommez : /o/{slug}",
    region: {
      label: "Pays des numéros de téléphone",
      hint: "{country}. Les numéros de téléphone écrits comme on les compose dans ce pays, sans + ni 0 initial, sont reconnus et masqués dans les questions à l’IA et dans les documents de vos sources de connaissances.",
      hintSeat: "Code à deux lettres, par ex. DE ou FR. Sans code, votre siège s’applique : {country}.",
      hintNone:
        "Code à deux lettres, par ex. DE ou FR. Sans code, les numéros de téléphone ne sont reconnus qu’à leur forme : avec + ou un 0 initial, ou écrits par groupes.",
    },
    timeZone: {
      label: "Fuseau horaire de l’organisation",
      hint: "Le mois du forfait, les statistiques et les échéances de l’organisation s’appliquent dans ce fuseau. Les nouvelles connexions RH y commencent.",
      earlier: "Dans {zone}, les jours et le mois de l’organisation commencent {hours} h plus tôt qu’actuellement.",
      later: "Dans {zone}, les jours et le mois de l’organisation commencent {hours} h plus tard qu’actuellement.",
      same: "Dans {zone}, les jours et le mois de l’organisation commencent à la même heure qu’actuellement.",
      confirm: "Changer le fuseau horaire",
    },
    tagline: "Description courte",
    taglineHint:
      "Une ou deux phrases pour le haut de votre page et l’annuaire des organismes de formation. Encore {count} caractères.",
    about: "À propos (facultatif)",
    aboutHint: "Une présentation plus détaillée. Séparez les paragraphes par une ligne vide.",
    saved: "Profil enregistré.",
    unsaved: "Modifications non enregistrées",
    publish: {
      title: "Page publique",
      hint: "Une page avec votre logo, votre description, vos cours publics et vos formateurs, également listée dans l’annuaire des organismes de formation. Elle est visible pour les personnes connectées à la plateforme ; les autres s’inscrivent d’abord.",
      label: "Publier la page",
      address: "Adresse :",
      online: "En ligne",
      offline: "Non publiée",
      view: "Ouvrir la page",
      on: "Votre page est en ligne.",
      off: "Votre page est hors ligne.",
      internal:
        "Votre organisation utilise l’Academy exclusivement pour son personnel ; elle ne dispose donc pas de page publique. Le logo et les descriptions ci-dessous apparaissent toujours sur votre portail.",
    },
    audience: {
      title: "Qui utilise l’Academy ?",
      hint: "Que vous formiez uniquement votre propre personnel ou également des personnes extérieures, cela détermine ce que le portail vous propose : une page publique, les tarifs et les ventes ne s’appliquent qu’aux participants externes, et ce n’est que dans ce cas que vous avez besoin de vos propres textes juridiques.",
      unconfirmed: "Veuillez vérifier",
      confirmedBy: "Confirmé par {name} le {date}.",
      someone: "Un ancien administrateur",
      kinds: {
        internal: "Uniquement nos collaborateurs",
        external: "Avec des participants externes",
      },
      hints: {
        internal:
          "Salariés, apprentis, stagiaires, collaborateurs et indépendants. Pas de page publique, pas de tarifs, pas de ventes.",
        external:
          "Ajoutez vos clients ou apprenants externes, qu’ils soient gratuits ou payants : une page publique, des tarifs et des ventes, avec vos propres mentions légales.",
      },
      staffInformed:
        "Nous informons nous-mêmes nos collaborateurs de la manière dont leurs données sont traitées (par exemple dans notre déclaration de confidentialité destinée aux salariés).",
      save: "Enregistrer",
      confirm: "Confirmer",
      globalAdminsOnly: "Un administrateur global confirme ou modifie cette information.",
      leaving: {
        title: "Passage à un accès réservé à notre personnel :",
        page: "Votre page publique est mise hors ligne.",
        prices:
          "Offres payantes : {count}. Les prix sont supprimés ; les cours publics et les sessions en direct deviennent internes.",
        noNew: "Désormais, aucune personne extérieure ne pourra s’inscrire ni acheter.",
        learners:
          "Apprenants externes : {count}. Ils conservent leurs achats ou réservations ; remboursements, factures et versements se poursuivent.",
        subscriptions: "Abonnements en cours : {count}. Résiliez-les d’abord.",
      },
      employeeNotice: "Votre note d'information sur la confidentialité destinée aux salariés (facultatif)",
      employeeNoticeHint:
        "Un lien vers votre propre notice, par exemple sur votre intranet. Les notices de vos membres y renvoient à côté de la politique de confidentialité de la plateforme. Sans notice, il est précisé que votre organisation est responsable de leurs données dans le cadre professionnel.",
      employeeNoticeSaved: "Enregistré.",
    },
    mascot: {
      parts: {
        choice: "Choix",
        names: "Nom et présentation",
        pictures: "Images",
        speech: "Discours",
        remove: "Supprimer",
        rightsFirst:
          "Pour ajouter des fichiers audio, veuillez d’abord valider les droits dans la rubrique « Images ».",
        removeHint: "Supprime votre ensemble de mascottes ; la mascotte par défaut de la plateforme le remplacera.",
      },
      title: "Apparence du compagnon d’apprentissage",
      hint: "Comment le compagnon d’apprentissage IA apparaît à vos collaborateurs. Il est toujours identifié comme « IA ».",
      operator: "Mascotte",
      operatorHint: "Le personnage de la plateforme, avec ses expressions et ses poses.",
      neutral: "Neutre",
      neutralHint: "Une silhouette neutre, sans personnalité.",
      saved: "Enregistré. Vos collaborateurs verront la modification à leur prochaine connexion.",
      own: "Mascotte personnalisée",
      ownHint: "Le personnage propre à votre organisation, configuré ci-dessous.",
      ownNoFeature:
        "Votre formule ne comprend pas de mascotte personnalisée. Les deux formules supérieures en disposent.",
      ownGlobalOnly: "Seuls les administrateurs globaux peuvent choisir et modifier la mascotte personnalisée.",
      fallbackPlan:
        "Votre forfait ne comprend plus de mascotte personnalisée ; vos collaborateurs voient donc le personnage de la plateforme. Votre ensemble est conservé et s'affichera à nouveau dès que votre forfait l'inclura.",
      fallbackNoSet:
        "Votre ensemble personnalisé ne contient pas encore d’images ; vos collaborateurs verront donc le personnage de la plateforme jusqu’à ce qu’il en contienne.",
      fallbackBlocked:
        "Si votre mascotte personnalisée est bloquée, vos collaborateurs verront le personnage par défaut de la plateforme jusqu’à ce que le blocage soit levé. Votre configuration est conservée.",
      blocks: {
        title: "Contenu bloqué par la plateforme",
        intro:
          "La plateforme a bloqué les éléments indiqués ici. Vos utilisateurs ne les voient pas tant que le blocage est en vigueur ; aucun élément de votre mascotte n’est supprimé ni modifié. Seule la plateforme peut lever un blocage.",
        set: "Mascotte complète : vos collaborateurs voient le personnage par défaut de la plateforme.",
        slot: "Image {slot} : vos abonnés voient l’image associée à votre série, ou la silhouette neutre.",
        speech: "Boucle vocale {variant} : les personnes de votre organisation ne la voient ni ne l’entendent.",
        since: "Depuis {date}",
        reason: "Motif : {facts}",
        law: "Motif : la loi, {rule}",
        terms: "Motif : les conditions d’utilisation, {rule}",
        statement: "Exposé des motifs n° {ref}, également envoyé à vos administrateurs globaux par e-mail.",
        change:
          "Vous pouvez toujours modifier les images de votre mascotte. Une image ou une boucle vocale remplacée reste bloquée jusqu’à ce que la plateforme lève le blocage. Vous pouvez aussi la laisser telle quelle et demander un réexamen.",
        review: "Demander un réexamen",
        previewOnlyYou:
          "Bloqué — vous seul voyez cet aperçu, en tant qu’administrateur global. Les personnes de votre organisation ne le voient pas.",
      },
      set: {
        title: "Votre propre mascotte",
        intro:
          "Le nom et les images de votre personnage. Vos abonnés ne le voient que si vous sélectionnez « Mascotte personnalisée » ci-dessus. Si un emplacement est vide, une image de votre ensemble s’affiche, puis le personnage neutre, jamais celui de la plateforme.",
        none: "Donnez d’abord un nom à votre personnage, puis ajoutez ses images.",
        name: "Nom",
        nameHint: "Telle qu’elle s’affiche, par exemple à l’écran.",
        spokenName: "Nom prononcé",
        spokenNameHint:
          "Telle qu’elle est prononcée. Si le nom risque d’être mal prononcé, écrivez-le tel qu’il se prononce.",
        save: "Enregistrer",
        saved: "Enregistré.",
        readOnly: "Seuls vos administrateurs globaux peuvent modifier votre mascotte.",
        noFeature:
          "Si votre forfait ne comprend pas de mascotte personnalisée, vous pouvez consulter et supprimer votre ensemble, mais pas y ajouter de mascotte.",
      },
      about: {
        title: "À propos du personnage",
        hint: "Description de votre mascotte, de sa personnalité et d’une courte histoire, pour chaque langue. L’assistant pédagogique s’en sert lorsqu’on lui demande qui il est. Il précise qu’il est une IA.",
        rules: "Texte brut, au maximum {max} caractères par langue. Pas de HTML, de liens ni d’adresses web.",
        save: "Enregistrer",
      },
      rights: {
        label: "Nous détenons les droits sur ces images.",
        hint: "Confirmez-le avant chaque téléchargement. Cette information est enregistrée avec l’ensemble d’images et dans le journal d’audit.",
        needed: "Vérifiez d’abord que votre organisation détient les droits sur ces images.",
      },
      folder: {
        title: "Téléverser un dossier",
        hint: "Choisissez un dossier contenant des images dont les noms correspondent à leurs emplacements, par exemple emoji.smile.png ou role.courses.portrait.png (au format PNG, WebP ou JPEG, d’une taille maximale de 15 Mo et de 4 096 px chacune). Les boucles vocales doivent être placées dans des dossiers tels que speech.nod/, chacun contenant son fichier WebM, son sprite et son fichier timing.json. Tout sera mis en ligne simultanément à la fin.",
        choose: "Choisir un dossier",
        plan: "{pictures} images, {speech} boucles vocales, {skipped} ignorés.",
        done: "{done} : images et boucles vocales en ligne.",
        nothing: "Aucun élément de ce dossier n’a pu être utilisé.",
        failed: "Les éléments suivants n’ont pas pu être utilisés :",
        skipped: "Ignoré",
        skippedUnknown: "Ce n'est pas le nom d'un emplacement",
        skippedTwice: "une deuxième image pour le même emplacement",
        skippedSpeech:
          "Une boucle vocale doit contenir exactement un fichier WebM, un sprite et un fichier timing.json",
        skippedFolder: "Ce n'est pas un dossier de boucles vocales",
        badTiming: "Le fichier timing.json est illisible",
        draftOpen: "Le téléchargement précédent n’a pas été terminé.",
        dropDraft: "Ignorer",
      },
      slots: {
        title: "Images",
        summary: "{slots}, {speech}, {kb}.",
        none: "Aucune image pour le moment.",
        empty: "Vide",
        fallsBack: "Afficher {slot}",
        neutral: "Personnage neutre",
        replace: "Remplacer",
        editAlt: "Texte alternatif",
        remove: "Supprimer",
        confirmRemove: "Supprimer l'image de {slot} ? Vos utilisateurs verront alors {fallback}.",
        blocked: "Bloqué par la plateforme",
        altHint:
          "Décrit l’image pour les personnes qui ne peuvent pas la voir. {name} correspond au nom de votre personnage. 200 caractères au plus, nom compris. L’anglais est obligatoire.",
        cancel: "Annuler",
        groups: {
          emoji: "Humeurs",
          pose: "Postures",
          role: "Domaines",
          portrait: "Portrait",
          symbol: "Symboles",
        },
      },
      speech: {
        title: "Boucles vocales",
        hint: "Choisissez le dossier de la boucle : son fichier WebM (VP9 avec alpha, carré), son sprite et le fichier timing.json.",
        empty: "Aucune",
        frames: "{frames} images, {ms} ms, {size} px",
        confirmRemove: "Supprimer la boucle vocale {variant} ?",
        blocked: "Bloqué par la plateforme",
      },
      remove: {
        button: "Supprimer votre mascotte",
        confirm:
          "Supprimer votre mascotte et toutes ses images ? Vos collaborateurs verront alors le personnage par défaut de la plateforme. Cette action est irréversible.",
      },
    },
    logo: {
      title: "Logo",
      pageTitle: "Logo sur la page publique",
      hint: "JPEG, PNG ou WebP, jusqu’à 2 Mo. Un logo large sur fond transparent ou blanc rend le mieux.",
      upload: "Importer le logo",
      replace: "Remplacer le logo",
      remove: "Supprimer",
      uploading: "Importation…",
      saved: "Logo enregistré.",
    },
    contact: {
      title: "Contact et liens",
      hint: "Tous facultatifs. S’affichent sur votre page publique. Utilisez des adresses https : le site n’affiche que celles-ci.",
      website: "Site web",
      email: "E-mail",
      phone: "Téléphone",
      links: "Autres liens",
      linkLabel: "Libellé, p. ex. LinkedIn",
      linkUrl: "Adresse",
      addLink: "Ajouter un lien",
    },
    withdrawal: {
      title: "Confirmations de rétractation",
      hint: "Avant d’acheter votre contenu de formation numérique, l’acheteur coche deux cases distinctes : son consentement explicite à ce que vous commenciez à lui fournir ce contenu avant l’expiration du délai de rétractation de 14 jours, et le fait qu’il perd son droit de rétractation dès le début de la fourniture. L’e-mail de confirmation mentionne ces deux éléments ainsi que l’heure à laquelle ils ont été cochés.",
      seat: "Pays de votre siège social",
      seatHint:
        "Code à deux lettres, par exemple EE ou DE. À défaut, c'est le pays indiqué dans les informations du vendeur sur votre place de marché qui s'applique : {country}.",
      seatHintNone: "Code à deux lettres, par exemple EE ou DE.",
      confirmations: "Demander les deux confirmations avant un achat",
      required: "Obligatoire pour les organisations dont le siège est dans l’UE ou l’EEE, ou sans siège précisé.",
      optional:
        "Si votre siège est hors UE/EEE, vous choisissez de proposer les deux cases ; sinon, une seule case de renonciation suffit.",
    },
    legal: {
      title: "Textes juridiques",
      howTitle: "Où elles apparaissent et quand vous en avez besoin",
      notSet: "Non défini",
      set: "Configurer",
      neededForSales: "Nécessaire pour les ventes",
      hint: "Vos propres textes juridiques, accessibles via un lien lorsque les utilisateurs s’inscrivent ou effectuent un achat auprès de vous. Pour chacun d’entre eux, choisissez le mode de diffusion : un lien vers votre propre page, une politique Termly (son identifiant, l’adresse de consultation ou le code d’intégration), ou saisissez le texte ici.",
      where:
        "Elles s’affichent sur le profil de votre organisation, uniquement lorsque votre page est publiée. Les utilisateurs connectés y accèdent aussi depuis le portail. Si vous ne formez que vos propres collaborateurs, vous n’avez rien à publier.",
      platform:
        "Les conditions d’utilisation et la politique de confidentialité de l’Academy s’appliquent toujours : elles régissent l’utilisation de l’Academy elle-même. Les vôtres couvrent vos propres activités : ce que vous proposez et vendez, les fournisseurs d’IA auxquels vous vous connectez et l’utilisation que vous faites des données de vos membres.",
      selling:
        "Vous vendez des cours à des consommateurs ? Dans ce cas, vous devez disposer de vos propres mentions légales, d’une politique de confidentialité, de conditions générales de vente et d’informations relatives au droit de rétractation.",
      missing:
        "Si votre page est en ligne et génère des ventes mais que ces éléments manquent, elle restera accessible {documents}; les nouveaux prix s’afficheront dès qu’ils seront ajoutés.",
      privacyMissing:
        "Votre politique de confidentialité est manquante. Les mentions destinées à vos membres renvoient donc uniquement à la politique de confidentialité de la plateforme et précisent que la vôtre n’est pas encore disponible. Ajoutez-la ci-dessous : elle doit préciser comment votre organisation utilise l’Academy.",
      view: "Afficher sur votre page",
      kind: "Comment les mettre à disposition",
      kinds: {
        link: "Lien",
        termly: "Termly",
        text: "Écrivez-le ici",
      },
      placeholders: {
        link: "https://…",
        termly: "Identifiant de la politique Termly, adresse de la page de visualisation ou code d’intégration",
      },
      write: "Rédiger",
      preview: "Aperçu",
      markdownHint:
        "Markdown : # titres, **gras**, listes, tableaux et liens. Les images et le code HTML sont exclus. Il reste {count} caractères.",
      previewEmpty: "Aucun contenu à afficher pour le moment.",
      previewNote:
        "Le texte publié conserve cette structure ; sa mise en forme s’adapte à la page sur laquelle il apparaît.",
      docs: {
        imprint: "Mentions légales",
        privacy: "Politique de confidentialité",
        terms: "Conditions de participation",
        sales: "Conditions générales de vente",
        withdrawal: "Informations relatives au droit de rétractation",
      },
      hints: {
        imprint: "Nom, adresse, e-mail, numéro d’enregistrement et numéro de TVA de votre organisation.",
        privacy:
          "Ce que vous faites des données de vos membres : vos finalités, les fournisseurs d’IA auxquels vous vous connectez, les e-mails concernant vos offres, votre prestataire de paiement.",
        terms: "Facultatif : règles de participation à vos cours et sessions.",
        sales: "Les conditions de vente de vos cours.",
        withdrawal: "Le droit de rétractation de 14 jours pour les consommateurs, avec le formulaire type.",
      },
    },
    trainers: {
      title: "Formateurs sur la page",
      hint: "Choisissez les formateurs affichés sur votre page et leur ordre. Seuls les formateurs ayant activé leur profil public (Mon compte → Profil → Profil public de formateur) peuvent être choisis.",
      none: "Aucun formateur n’a encore activé son profil public.",
      noneShown: "Aucun formateur n’est encore affiché.",
      shown: "{count, plural, one {# formateur affiché} other {# formateurs affichés}}",
      available: "Disponibles",
      show: "Afficher",
      hide: "Masquer",
      up: "Monter {name}",
      down: "Descendre {name}",
      noHeadline: "Pas de titre court",
      photoPrivate: "photo non publique",
    },
  },
} satisfies Widen<typeof en>;
