// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/standards";
import type { Widen } from "../../types";

export default {
  format: "Format du contenu",
  importHint:
    "Importez un ZIP cmi5 (cmi5.xml), Tin Can/xAPI (tincan.xml) ou un fichier H5P complet avec ses bibliothèques. Un remplacement crée un nouveau contenu ; l’ancienne progression reste dans l’historique.",
  importPackage: "Importer un paquet",
  packageHint:
    "Parcourez toutes les unités. Le contenu enregistre la progression et signale l’achèvement. Utilisez « Démarrer ou reprendre » pour reprendre ou passer à l’unité sélectionnée.",
  unit: "Unité",
  startPackage: "Démarrer ou reprendre",
  intro: "Connectez un outil externe via LTI 1.3. Les résultats sont liés à la version du cours lancée.",
  tool: "Outil pédagogique",
  disabled: "Désactivé",
  target: "Adresse cible enregistrée",
  threshold: "Score requis (%)",
  custom: "Paramètres personnalisés (JSON)",
  save: "Enregistrer le lien",
  manage: "Gérer les outils LTI",
  registration:
    "Enregistrez ces adresses de la plateforme chez le fournisseur. Importez uniquement son jeu de clés publiques RSA, jamais de clé privée. L’identifiant de l’outil sert à la fois d’ID client et d’ID de déploiement.",
  name: "Nom",
  login: "Adresse de démarrage OIDC",
  redirects: "Adresses de retour et cibles autorisées (une par ligne)",
  keys: "Clés publiques RSA (JWKS JSON)",
  register: "Enregistrer l’outil",
  disable: "Désactiver l’outil",
  enable: "Activer l’outil",
  rotate: "Remplacer les clés publiques",
  saved: "Enregistré.",
  startHint:
    "Le fournisseur reçoit un identifiant pseudonyme et le contexte du cours. Les résultats sont transmis automatiquement. Revenez ici après avoir terminé.",
  prepare: "Préparer le lancement",
  open: "Ouvrir l’outil pédagogique",
  refresh: "Actualiser la progression",
  saveFirst: "Enregistrez d’abord l’activité, puis configurez son contenu.",
} satisfies Widen<typeof en>;
