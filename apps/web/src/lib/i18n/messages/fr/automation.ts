// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/automation";
import type { Widen } from "../../types";

export default {
  docs: "Ouvrir la documentation API",
  failed: "L’action a échoué. Vérifiez les données, les autorisations et la connexion.",
  secretOnce: "Ce secret ne s’affiche qu’une fois. Conservez-le en lieu sûr.",
  clientId: "Identifiant client",
  tokenUrl: "Point de terminaison du jeton",
  savedSecret: "Enregistré en lieu sûr",
  name: "Nom",
  clients: "Accès machine",
  clientsInfo:
    "Indépendant de toute personne, avec des autorisations choisies explicitement. Les jetons d’accès sont valables 15 minutes ; la révocation prend effet immédiatement.",
  scopes: "Autorisations",
  addClient: "Créer un accès machine",
  revoke: "Révoquer",
  revokeConfirm: "Révoquer immédiatement cet accès machine et tous ses jetons ?",
  scopeLabels: {
    people_read: "Lire les personnes",
    people_write: "Créer des personnes et modifier leurs données d’emploi",
    courses_read: "Lire les cours",
    enrollments_write: "Inscrire des personnes à des cours",
    training_read: "Lire les cycles de formation",
    certificates_read: "Lire les certificats",
    teams_read: "Lire les équipes",
    teams_write: "Ajouter et retirer des membres d’équipe",
    webhooks_read: "Lire les webhooks",
    webhooks_write: "Gérer les webhooks",
    classes_read: "Lire les classes",
    classes_write: "Créer des classes et définir leurs membres",
    programs_read: "Lire les programmes",
    requirements_read: "Lire les formations obligatoires",
    requirements_write: "Attribuer des formations obligatoires aux équipes",
    live_read: "Lire les sessions en direct",
    live_write: "Inscrire des personnes aux sessions en direct",
    mentoring_write: "Associer mentors et mentorés",
    "course-runs_read": "Lire les exécutions de la fabrique de cours",
    "course-runs_write": "Faire rédiger des cours (dans la limite du budget)",
    courses_write: "Trouver ou créer des cours",
  },
} satisfies Widen<typeof en>;
