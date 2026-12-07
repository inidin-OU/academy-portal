// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/translate";
import type { Widen } from "../../types";

export default {
  pageSubtitle: "Traduisez des textes et des documents dans d’autres langues avec DeepL.",
  title: "Traduire avec DeepL",
  tabs: {
    text: "Texte",
    documents: "Documents",
  },
  intro:
    "Collez ou saisissez un texte et obtenez-le dans une autre langue. Les caractères DeepL de votre organisation sont utilisés.",
  usage: "{used} sur {limit} caractères utilisés sur la période",
  source: "De",
  detect: "Détecter la langue",
  target: "Vers",
  formality: "Ton",
  text: "Texte",
  result: "Traduction",
  resultDetected: "Traduction (depuis {language})",
  go: "Traduire",
  busy: "Traduction…",
  markdown: "Conserver le Markdown (code, liens)",
  count: "{count, plural, one {# caractère} other {# caractères}}",
  notConnectedTitle: "DeepL n’est pas encore connecté",
  notConnected: "Votre organisation n’a pas encore connecté DeepL.",
  connect: "Connecter DeepL",
  askAdmin: "Demandez à un administrateur de connecter DeepL sous « Gérer » → « Intégrations » → « IA ».",
  formalities: {
    default: "Par défaut",
    more: "Formel (vous)",
    less: "Informel (tu)",
  },
  lesson: {
    open: "Traduire…",
    title: "Traduire cette leçon avec DeepL",
    mode: "Résultat",
    copy: "Comme nouvelle leçon à la fin du module",
    replace: "Remplacer le texte de cette leçon",
    hint: "Les textes, questions, réponses et explications sont traduits. Le code, les tests et les bonnes réponses restent inchangés.",
    replaceConfirm:
      "Remplacer le texte de cette leçon par la traduction ? Les modifications non enregistrées de ce formulaire seront perdues.",
  },
  captions: {
    title: "Sous-titres dans d’autres langues (DeepL)",
    noTranscript:
      "Cet enregistrement n’a pas encore de transcription. Ajoutez des sous-titres ou attendez la fin du traitement.",
    remove: "Supprimer les sous-titres en {language}",
    hint: "La transcription est traduite ligne par ligne et garde son minutage. Les apprenants choisissent la langue dans le lecteur ; elle est présélectionnée pour ceux qui utilisent Academy dans cette langue.",
    go: "Traduire les sous-titres",
    again: "Traduire à nouveau",
    close: "Fermer",
  },
  course: {
    title: "Traduire le cours",
    intro:
      "Crée une copie de ce cours dans une autre langue comme nouveau brouillon : titre, description, modules, textes des leçons, questions de quiz et explications. Les vidéos sont copiées avec des sous-titres dans la nouvelle langue ; les présentations sont reprises telles quelles. Vous relisez et publiez la copie vous-même.",
    go: "Copier en {language}",
    confirm:
      "Copier tout le cours dans cette langue avec DeepL ? Cela utilise les caractères DeepL de votre organisation.",
    open: "Ouvrir la copie",
    statuses: {
      queued: "En attente",
      running: "Traduction en cours",
      done: "Terminé",
      failed: "Échec",
    },
  },
  documents: {
    title: "Traduire des documents",
    intro:
      "DeepL traduit les fichiers PDF, Word, PowerPoint, Excel, texte et HTML jusqu’à 30 Mo en conservant leur mise en page. Les PDF traduits peuvent être enregistrés comme présentation.",
    choose: "Choisir un fichier…",
    unsupported: "DeepL traduit les fichiers PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), texte et HTML.",
    tooLarge: "Les documents peuvent faire au maximum 30 Mo.",
    remaining: "Encore environ {seconds} s",
    billed: "{count} caractères",
    download: "Télécharger",
    asPresentation: "Enregistrer comme présentation",
    presentationSaved: "Enregistré comme présentation « {title} ».",
    delete: "Supprimer",
    deleteConfirm:
      "Supprimer « {name} » ? Vous pouvez restaurer le document depuis la corbeille pendant 30 jours ; les administrateurs peuvent le faire pendant 60 jours.",
    statuses: {
      translating: "Traduction en cours",
      done: "Terminé",
      failed: "Échec",
    },
  },
} satisfies Widen<typeof en>;
