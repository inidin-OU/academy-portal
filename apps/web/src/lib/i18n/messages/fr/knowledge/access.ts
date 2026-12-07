// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../../en/knowledge/access";
import type { Widen } from "../../../types";

export default {
  conflicts: {
    title: "Contradictions",
    intro:
      "Ces documents sur le même thème disent des choses différentes. Corrigez-les dans leur source, puis marquez la contradiction comme résolue : le personnel est formé avec leur contenu.",
    version: "Version {version}",
    changed: "Modifié le {date}",
    resolved: "Résolue",
    dismissed: "Pas une contradiction",
  },
  courseSources: {
    notice:
      "Rédigé par l’IA à partir des documents de votre organisation. Vérifiez chaque leçon avec ses sources et corrigez-la avant de publier le cours.",
    label: "Sources :",
    changed: "modifié depuis",
    gone: "ne fait plus partie des connaissances",
  },
  freshness: {
    summary:
      "{count, plural, one {# leçon repose} other {# leçons reposent}} sur des sources modifiées depuis leur rédaction. Faites-les rédiger à nouveau, ou mettez-les à jour vous-même et confirmez qu’elles sont à jour.",
    badge: "{count, plural, one {Sources modifiées (# leçon)} other {Sources modifiées (# leçons)}}",
    changed: "Source modifiée depuis :",
    gone: "Source qui n’est plus disponible :",
    revise: "Rédiger à nouveau à partir des sources",
    revising: "La leçon est rédigée à nouveau à partir des sources actuelles…",
    ready: "Un brouillon révisé est prêt. Vérifiez-le avant de l’appliquer.",
    showDraft: "Afficher le brouillon",
    hideDraft: "Masquer le brouillon",
    apply: "Appliquer",
    dismiss: "Écarter",
    failed: "La révision a échoué : {error}",
    confirm: "Mise à jour faite par moi – marquer comme à jour",
    confirmHint: "Prend les sources telles qu’elles sont maintenant ; l’avertissement se ferme.",
  },
  access: {
    intro:
      "Les droits de lecture d’un document viennent de sa source : groupes, personnes, tout le monde, et étiquettes. Ici, vous décidez quelles étiquettes restreignent la lecture, quelles équipes représentent des groupes que le portail ne peut pas rattacher lui-même, et ce que les formateurs peuvent voir au-delà de leurs propres droits. La recherche, le compagnon d’apprentissage IA et les brouillons de cours n’utilisent que ce qu’une personne peut voir.",
    groupsTitle: "Groupes des sources",
    groupsIntro:
      "Les groupes de Microsoft Entra et de Google sont rattachés aux personnes automatiquement. Pour les autres (groupes Confluence, groupes de site SharePoint, groupes Windows sans Entra), choisissez les équipes dont les membres en font partie.",
    noGroups: "Pas encore de groupes : ils apparaissent dès que des connecteurs signalent des droits.",
    labelsTitle: "Étiquettes",
    labelsIntro:
      "Étiquettes sur les documents, comme les étiquettes de confidentialité. Une étiquette qui restreint la lecture ne laisse lire ses documents qu’aux personnes des équipes choisies, en plus des droits de la source.",
    noLabels: "Pas encore d’étiquettes.",
    restricts: "Restreint la lecture",
    restrictsShort: "restrictive",
    groupTeams: "Membres de :",
    noTeams: "Pas encore d’équipes : créez-les sous Équipes (ou synchronisez-les avec votre annuaire).",
    clearedTeams: "Autorisé pour :",
    addTeam: "Ajouter une équipe…",
    refresh: "Relire les groupes de tous",
    refreshed:
      "Les groupes de {count, plural, one {# personne} other {# personnes}} seront relus dans les prochaines minutes.",
    trainersTitle: "Formateurs",
    trainersIntro:
      "Les formateurs voient ce que leurs propres droits permettent. Donnez-leur toutes les connaissances, ou les groupes et étiquettes des domaines pour lesquels ils créent des formations.",
    noTrainers: "Aucun formateur.",
    allKnowledge: "Toutes les connaissances",
    areas: "Domaines :",
    addArea: "Ajouter un groupe ou une étiquette…",
    checkTitle: "Que voit une personne ?",
    resolve: "Relire les groupes",
    sees: "Lit {documents} documents sur {total} ; en tant que formateur {asTrainer}.",
    resolvedAt: "Groupes lus : {time}.",
    notResolved: "Groupes pas encore lus.",
    everyone: "Tout le monde",
    via: {
      email: "adresse",
      directory: "annuaire",
      team: "équipe",
      mapping: "attribué",
    },
    systems: {
      entra: "Entra",
      ad: "Windows",
      google: "Google",
      sharepoint: "SharePoint",
      confluence: "Confluence",
      purview: "Purview",
      email: "E-mail",
      domain: "Domaine",
      org: "Organisation",
      drive_label: "Étiquette Drive",
    },
  },
  audience: {
    title: "Qui peut suivre ce cours",
    previewTitle: "Qui pourrait le suivre",
    openToAll: "Tout le monde dans l’organisation peut lire ses sources.",
    restricted:
      "{people} personnes sur {total} peuvent lire toutes ses sources. Le cours ne peut être attribué qu’à elles.",
    labels: "étiquette {names}",
    classes: "classes {names}",
  },
  live: {
    title: "Rechercher en direct dans les sources",
    intro:
      "Recherche ce que contiennent les sources en ce moment, via leurs connecteurs (avec leur propre accès, donc seulement ici), et indique si Academy possède déjà chaque élément.",
    placeholder: "Mots à chercher dans les sources…",
    search: "Rechercher en direct",
    searching: "Recherche dans les sources…",
    none: "Rien trouvé dans cette source.",
    noSources: "Aucune de vos sources ne peut rechercher en direct.",
    notHeld: "Pas encore dans Academy",
    sync: "Synchroniser maintenant",
    syncRequested: "Synchronisation demandée",
    errors: {
      connector_offline: "Le connecteur est hors ligne.",
      connector_timeout: "Le connecteur n’a pas répondu à temps.",
      source_denied: "La source a refusé la recherche.",
      not_supported: "Ce connecteur ne peut pas rechercher en direct.",
      other: "La recherche a échoué dans cette source.",
      detail: "Détails : {detail}",
    },
  },
  privacy: {
    process: {
      title: "Comment un document est contrôlé",
      meta: "Sept étapes, les mêmes pour chaque document",
      read: {
        title: "Lecture",
        text: "Le fichier est lu et son texte reste scellé dans la zone de contrôle. Rien ne le recherche encore et aucun modèle ne le lit.",
      },
      filter: {
        title: "Premier nettoyage",
        text: "Des motifs fixes et le détecteur de noms sur le serveur de la plateforme retirent noms, adresses e-mail, numéros de téléphone, etc. Ce n’est qu’ensuite que l’analyse lit le début et classe le document.",
      },
      review: {
        title: "Votre modèle de contrôle",
        text: "Si vous en avez configuré un, votre propre modèle relit le document et trouve ce que le filtre a manqué ; pour un document sur des personnes, il sépare libellés et valeurs. En mode protection, il est obligatoire.",
        textManaged:
          "Votre modèle de contrôle, le vôtre ou celui que la plateforme héberge pour vous, relit le document et trouve ce que le filtre a manqué ; pour un document sur des personnes, il sépare libellés et valeurs. En mode protection, il est obligatoire.",
      },
      understand: {
        title: "Compréhension",
        text: "Le modèle de votre organisation ne reçoit que du texte nettoyé, ou pour un document sur des personnes seulement son squelette, et en explique le contenu et la structure.",
      },
      check: {
        title: "Vérification avant conservation",
        text: "Si une valeur de l’original apparaît dans le résultat (un nombre, une date, un nom, des initiales), rien n’est conservé comme prêt : le document attend sous Contrôle.",
      },
      state: {
        title: "État",
        text: "Prêt : il est utilisé. Contrôle : une personne le valide, le fait relire ou l’écarte. Écarté : il n’est pas utilisé, avec la raison.",
      },
      tidy: {
        title: "Nettoyage",
        text: "Le texte brut de la zone de contrôle est supprimé dès que le document est traité, au plus tard après sept jours.",
      },
    },
    review: {
      title: "Votre modèle de contrôle",
      meta: "Un modèle sur votre propre serveur (facultatif, obligatoire en mode protection)",
      metaManaged:
        "Un modèle sur votre propre serveur ou hébergé pour vous par la plateforme (facultatif, obligatoire en mode protection)",
      optional:
        "Facultatif : un modèle sur votre propre serveur (vLLM, Ollama ou llama.cpp) relit chaque document en premier, trouve les personnes que le filtre a manquées et comprend des mises en page que la plateforme ne reconnaît pas. Un petit modèle de 2 à 3 milliards de paramètres sur un CPU suffit.",
      required:
        "Le mode protection est activé : les documents ne sont lus que par votre modèle de contrôle. Sans lui, ils attendent.",
      url: "Adresse du serveur",
      urlHint:
        "https uniquement, avec une clé. Les API des fournisseurs cloud (OpenAI, Anthropic, Mistral, Azure OpenAI, etc.) sont refusées.",
      model: "Modèle",
      modelHint: "Tel que le serveur le liste, p. ex. qwen3.5:2b.",
      key: "Clé",
      keySet: "Une clé est définie : laissez le champ vide pour la conserver.",
      declaration:
        "Je confirme que ce serveur appartient à notre organisation ou fonctionne sous son contrôle et qu’il ne transmet aucun texte de document à des tiers.",
      save: "Vérifier et enregistrer",
      check: "Vérifier à nouveau",
      remove: "Supprimer",
      seen: "Vu à {address}, certificat {certificate}",
      checked: "vérifié {time}",
      state: {
        ok: "Prêt",
        changed: "Modifié : confirmer à nouveau",
        failed: "Injoignable",
      },
      server: {
        vllm: "vLLM",
        ollama: "Ollama",
        llamacpp: "llama.cpp",
      },
      managed: {
        badge: "Hébergé par la plateforme",
        state: {
          ok: "Prêt",
          changed: "Modifié : la plateforme le vérifie",
          failed: "Injoignable : la plateforme s’en occupe",
        },
        intro:
          "La plateforme héberge ce modèle de vérification pour votre organisation, comme service supplémentaire que vous avez commandé ; cette commande en fixe les conditions. Son adresse et sa clé restent chez la plateforme ; vous voyez le modèle utilisé.",
        use: "Utiliser le modèle de vérification hébergé par la plateforme",
        onHint:
          "Activé : il lit vos documents avant tout le reste. Vos propres réglages ci-dessous sont verrouillés et conservés.",
        offHint:
          "Désactivé : votre propre modèle de vérification ci-dessous est utilisé, si vous en avez configuré un. Vous pouvez réactiver le modèle hébergé à tout moment.",
        offRequired:
          "Le mode protection est activé : sans modèle de vérification, vos documents attendent. Configurez le vôtre ci-dessous ou réactivez le modèle hébergé.",
        set: "Configuré par la plateforme le {time}",
        switched: "basculé le {time} par {name}",
        locked:
          "Configuré par la plateforme : ces champs sont en lecture seule. Désactivez le modèle de vérification hébergé pour configurer le vôtre.",
        hidden: "Configuré par la plateforme",
      },
    },
    protection: {
      title: "Mode protection",
      intro:
        "Pour les organisations dont les documents sont toujours sensibles : cliniques, cabinets, services de soins, cabinets d’avocats, conseillers fiscaux et autres détenteurs de secrets professionnels. En mode protection, les documents ne sont lus que par votre modèle de contrôle, et ce qui est dérivé de dossiers attend la validation d’une personne. L’opérateur l’active après avoir vérifié votre déclaration ; la base juridique reste celle de votre organisation.",
      state: {
        off: "Désactivé",
        requested: "Demandé : l’opérateur vérifie",
        on: "Activé",
        declined: "Refusé",
      },
      requested: "Demandé {time}",
      responsibility: "Organisation et responsabilité",
      responsibilityHint: "Qui demande, pour le compte de qui, votre contact protection des données.",
      purposeBasis: "Finalité et base juridique",
      purposeBasisHint:
        "Dans quel but, quelles données, la base selon l’art. 6 et l’exception selon l’art. 9 du RGPD, votre AIPD.",
      contractFlow: "Contrat et flux de données",
      contractFlowHint:
        "Vos sous-traitants, où fonctionne votre modèle de contrôle, où se trouvent les données, quand elles sont supprimées.",
      readiness: "Préparation",
      readinessHint: "Votre modèle de contrôle testé, qui valide les documents, qui peut voir quoi.",
      confirm:
        "Je confirme que ces indications sont exactes et que notre organisation reste responsable de la licéité de son traitement.",
      submit: "Demander le mode protection",
    },
  },
} satisfies Widen<typeof en>;
