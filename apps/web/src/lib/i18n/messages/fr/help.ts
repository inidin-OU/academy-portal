// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/help";
import type { Widen } from "../../types";

export default {
  title: "Aide",
  parts: {
    docs: "Documentation",
    tickets: "Tickets d’assistance",
  },
  subtitle:
    "Les guides pratiques pour vos rôles, étape par étape avec des illustrations : où se trouvent les éléments et comment remplir chaque formulaire.",
  restartWelcome: "Revoir l’introduction",
  contents: "Sommaire",
  enlarge: "Ouvrir l’image en grand",
  sections: "{count, plural, one {# section} other {# sections}}",
  openAll: "Tout ouvrir",
  closeAll: "Tout fermer",
  aside: {
    tip: "Astuce",
    note: "Remarque",
    caution: "Attention",
    danger: "Danger",
  },
  search: "Rechercher dans l'aide",
  searchedIn: "(recherche dans : {handbooks})",
  results: "{count, plural, =0 {Aucun résultat} one {# page trouvée} other {# pages trouvées}}",
  englishOnly: "Les manuels sont rédigés en anglais.",
  guide: "Guide pas à pas dans l'aide",
  onThisPage: "Sur cette page",
  previous: "Précédent",
  next: "Suivant",
  handbooks: "Manuels",
  loadFailed: "L'aide n'a pas pu être chargée. Veuillez recharger la page.",
  allHandbooks: "Tous les manuels",
  allHandbooksHint: "Le site de documentation contenant tous les manuels publics, y compris ceux des autres rôles",
  audiences: {
    learners: "Apprenants",
    trainers: "Formateurs",
    admins: "Administrateurs",
  },
} satisfies Widen<typeof en>;
