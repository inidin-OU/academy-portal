// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/whiteboard";
import type { Widen } from "../../types";

export default {
  title: "Tableau blanc",
  subtitle:
    "Esquissez idées, schémas et explications à main levée – pour préparer vos leçons ou dessiner en direct pendant que vous enseignez. Tous les formateurs de votre organisation voient les tableaux ; ajoutez-en un à un cours et ses apprenants le verront, sans pouvoir le modifier.",
  onlyTeachers: "Seuls les formateurs peuvent utiliser les tableaux blancs.",
  create: {
    title: "Nouveau tableau",
    name: "Nom",
    placeholder: "p. ex. Topologie réseau",
    submit: "Créer et dessiner",
    creating: "Création…",
  },
  empty: "Aucun tableau pour l’instant. Donnez un nom au premier et commencez à dessiner.",
  elements: "{count, plural, =0 {Vide} one {# élément} other {# éléments}}",
  updated: "modifié {date}",
  by: "par {name}",
  rename: "Renommer",
  renameLabel: "Nom du tableau",
  delete: "Supprimer",
  deleteConfirm: "Supprimer « {title} » ? Vous pouvez le restaurer depuis la corbeille pendant 30 jours.",
  usedIn:
    "{count, plural, =0 {Pas encore utilisé dans un cours} one {Utilisé dans # élément de cours} other {Utilisé dans # éléments de cours}}",
  inUse: "Retirez-le du cours avant de le supprimer.",
  fullscreen: {
    page: "Remplir la fenêtre",
    pageExit: "Revenir à la page",
    enter: "Plein écran",
    exit: "Quitter le plein écran",
  },
  picker: {
    label: "Tableau blanc",
    choose: "Choisir un tableau blanc",
    none: "Aucun tableau blanc pour l’instant. Créez-en un d’abord sous Enseigner → Tableau blanc.",
    open: "Ouvrir les tableaux blancs",
    edit: "Modifier le tableau blanc",
  },
  editor: {
    back: "← Tous les tableaux",
    loading: "Chargement du tableau…",
    saving: "Enregistrement…",
    saved: "Enregistré",
    unsaved: "Modifications pas encore enregistrées",
    failed: "Échec de l’enregistrement. Votre prochaine modification réessaiera.",
    welcome: "Dessinez, écrivez, esquissez – tout est enregistré au fur et à mesure.",
  },
} satisfies Widen<typeof en>;
