// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/age";
import type { Widen } from "../../types";

export default {
  groups: {
    under_6: "Moins de 6 ans",
    "6_9": "6–9 ans",
    "10_13": "10–13 ans",
    "14_15": "14–15 ans",
    "16_17": "16–17 ans",
    "18_plus": "18 ans et plus",
  },
  engagement: {
    employee: "Salarié(e)",
    apprentice: "Apprenti(e)",
    dual_student: "Étudiant(e) en alternance",
    working_student: "Étudiant(e) salarié(e)",
    intern: "Stagiaire",
    pupil_internship: "Stage d’observation scolaire",
    trainee: "Jeune diplômé(e) en programme d’intégration",
    temporary: "Contrat temporaire / mini-job",
    external: "Externe (indépendant, intérim, prestataire)",
    manager: "Cadre / responsable",
    other: "Autre",
  },
  kinds: {
    business: "Entreprise",
    university: "Université",
    nonprofit: "Organisation à but non lucratif",
    school: "École",
    kindergarten: "École maternelle",
  },
  kindLabel: "Type d’organisation",
  kindHint:
    "Les organisations de type entreprise forment leurs salariés et apprentis ou proposent des formations. Les écoles, universités et autres types suivront.",
  adult: "J’ai au moins 18 ans.",
  ownerAdult: "J’ai au moins 18 ans.",
  fields: {
    age: "Tranche d’âge",
    ageHint: "Seule la tranche est conservée, jamais la date de naissance.",
    engagement: "Statut",
    choose: "Veuillez choisir",
  },
  gate: {
    title: "D’abord une petite question",
    intro:
      "Votre tranche d’âge et votre statut dans l’organisation déterminent les fonctions d’IA qui vous sont ouvertes et leur fonctionnement. D’ici là, les fonctions d’IA restent fermées ; tout le reste fonctionne normalement.",
    introPlatform:
      "La plateforme est actuellement réservée aux adultes. Veuillez confirmer votre âge pour commencer les cours et utiliser les fonctionnalités d’IA.",
    preset: "Votre organisation a défini votre statut.",
    why: "Les personnes de moins de 18 ans bénéficient d’une protection particulière.",
    save: "Enregistrer",
    saving: "Enregistrement…",
  },
  profile: {
    managed: "Votre organisation gère cette information ; adressez-vous à elle en cas d’erreur.",
    self: "Vous l’avez confirmé vous-même.",
    conflict:
      "Votre indication diffère de celle de votre organisation ; la tranche la plus jeune s’applique jusqu’à clarification.",
  },
  people: {
    age: "Âge et statut",
    unknown: "Âge inconnu",
    conflict: "différent",
    conflictHint:
      "La personne a indiqué une autre tranche d’âge. La plus jeune s’applique jusqu’à ce que vous ayez tranché.",
    save: "Enregistrer l’âge et le statut",
    external: "Les apprenants libres indiquent leur âge eux-mêmes.",
  },
  import: {
    ageGroup: "Cette tranche d’âge n’est pas possible pour l’organisation (14_15, 16_17, 18_plus).",
    status: "Statut inconnu (par exemple employee, apprentice, working_student).",
    minor: "moins de 18 ans",
    columns: "Colonnes facultatives : tranche d’âge (14_15, 16_17, 18_plus) et statut (employee, apprentice, …).",
  },
  rules: {
    status: "Statut",
  },
  minors: {
    title: "Mineurs en formation",
    hint: "Les personnes de moins de 18 ans (apprentis, alternants, stagiaires) peuvent utiliser les fonctions d’IA prévues pour elles, avec une protection particulière : chaque phrase est vérifiée avant d’être affichée ou lue, pas de conversation voix à voix, pas d’enregistrements sans leur choix, les conversations sont supprimées après 90 jours et le compagnon ne retient que ce qu’elles apprennent. Les autres outils d’IA leur restent fermés.",
    count: "Personnes de moins de 18 ans ici : {count}",
    off: "Désactivé : les moins de 18 ans ont les cours, mais pas les fonctions d’IA.",
    lawful: "Nous employons ces personnes légalement et respectons le droit du travail des jeunes de notre pays.",
    provider: "Nos fournisseurs d’IA autorisent l’usage par des moins de 18 ans.",
    contact: "Personne de contact pour les mineurs",
    contactHint:
      "Par exemple le responsable de la formation ou les RH, avec une adresse e-mail. Le compagnon l’indique quand un jeune a besoin d’aide en dehors de l’apprentissage.",
    switchOn: "Ouvrir les fonctions d’IA aux mineurs",
    switchOff: "Les refermer",
    on: "Ouvert aux mineurs depuis le {when}.",
    rules: "Leur protection s’applique dans chaque fonction d’IA qu’ils peuvent utiliser.",
    assessmentTitle: "Positionnement et justificatifs d’apprentissage pour les mineurs",
    assessmentHint:
      "Désactivé par défaut. Ne l’activez qu’après une vérification par votre organisation (règlement européen sur l’IA, protection des données) et si elle peut en assumer la responsabilité.",
    assessmentCheck:
      "Notre organisation a vérifié le positionnement et les justificatifs d’apprentissage pour les moins de 18 ans et en assume la responsabilité.",
    assessmentSwitchOn: "Activer",
    assessmentOff: "Désactiver",
    assessmentOn: "Activé depuis le {when}.",
    assessmentLocked: "La plateforme ne le permet pas pour le moment.",
  },
} satisfies Widen<typeof en>;
