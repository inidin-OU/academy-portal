// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/trash";
import type { Widen } from "../../types";

export default {
  title: "Corbeille",
  intro:
    "Les éléments que vous supprimez restent ici 30 jours. Vous pouvez les restaurer ou les supprimer définitivement ; au bout de 30 jours, ils quittent la corbeille.",
  adminIntro:
    "Le contenu de l’organisation supprimé par quelqu’un reste ici pendant 60 jours. Vous pouvez le restaurer ou le supprimer définitivement ; au bout de 60 jours, il est supprimé définitivement, ainsi que ses fichiers et ses copies chez les hébergeurs.",
  personalHint:
    "Vos notes, documents, jeux de fiches, publications, brouillons d’Creative Space, projets de laboratoire, dépôts Git et tout ce que vous avez supprimé dans un espace de mentorat se trouvent uniquement dans votre corbeille. Les comptes ne se retrouvent jamais dans la corbeille : leur suppression prend effet immédiatement.",
  empty: "La corbeille est vide.",
  what: "Quoi",
  deletedBy: "Supprimé par",
  deletedAt: "Supprimé",
  left: "Temps restant",
  daysLeft: "{count, plural, =0 {Dernier jour} other {# jours} one {# jour}}",
  you: "Vous",
  unknown: "Inconnu",
  restore: "Restaurer",
  deleteNow: "Supprimer maintenant",
  restored: "« {title} » est de retour à son emplacement d'origine.",
  deleted: "« {title} » a été supprimé définitivement.",
  confirmDelete:
    "Souhaitez-vous supprimer définitivement « {title} » dès maintenant ? Il ne pourra plus être restauré par la suite.",
  untitled: "Sans titre",
  organisationScope: "Organisation",
  personalScope: "Vos éléments uniquement",
  kinds: {
    presentation: "Présentation",
    video: "Enregistrement",
    whiteboard: "Tableau blanc",
    diagram: "Schéma",
    question_bank: "Banque de questions",
    slide_design: "Conception de diapositives",
    note: "Note",
    pro_document: "Document",
    pro_deck: "Jeu de fiches",
    community_post: "Message",
    learning_object: "Leçon",
    course_module: "Section de cours",
    course_file: "Document de cours",
    collab_doc: "Document partagé",
    mentoring_file: "Fichier de mentorat",
    live_file: "Fichier de session en direct",
    translation_document: "Document traduit",
    lab_project: "Projet de laboratoire",
    git_repo: "Dépôt Git",
    creative_draft: "Ébauche de Creative Space",
    course: "Cours",
  },
} satisfies Widen<typeof en>;
