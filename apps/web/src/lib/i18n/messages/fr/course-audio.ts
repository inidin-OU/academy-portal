// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/course-audio";
import type { Widen } from "../../types";

export default {
  title: "Écouter",
  meta: "{count} épisodes, aussi sans écran",
  aiVoices: "Voix IA",
  style: "Version",
  styles: {
    narrated: "Version audio",
    dialog: "Conversation à deux voix",
    read: "Lecture à voix haute",
  },
  readInstead:
    "Cette leçon est lue telle quelle : son script d’écoute n’a pas passé le contrôle visant à vérifier qu’il ne dit que ce que la leçon dit.",
  questions: "Révision : oui ou non ?",
  yes: "Oui",
  no: "Non",
  right: "Correct.",
  notQuite: "Pas tout à fait : réécoutez.",
  transcript: "Transcription",
  heard: "écouté",
  hint: "La lecture se poursuit écran verrouillé ; les écouteurs et l’écran de verrouillage permettent de démarrer, de mettre en pause et de passer à la suite. Dans l’application, la lecture est également possible hors ligne. Une leçon écoutée en entier est automatiquement marquée comme terminée.",
  download: "Télécharger tous les épisodes (ZIP)",
  switchTitle: "Version audio pour les apprenants",
  switchHint: "Créée avec l’IA de votre organisation, pour tous les participants",
  make: "Créer",
  status: {
    ordered: "en cours de création",
    ready: "prête",
    failed: "échouée",
  },
} satisfies Widen<typeof en>;
