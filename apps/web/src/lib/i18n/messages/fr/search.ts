// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/search";
import type { Widen } from "../../types";

export default {
  title: "Recherche",
  subtitle: "Trouvez le moment où un sujet est abordé dans les vidéos auxquelles vous avez accès.",
  placeholder: "Rechercher dans les leçons et les vidéos…",
  label: "Rechercher dans les leçons et les vidéos",
  start: "Saisissez au moins deux lettres pour lancer la recherche.",
  noResults: "Aucun résultat pour « {query} ». Essayez un autre mot ou vérifiez l’orthographe.",
  playFrom: "Lire à partir de {time}",
} satisfies Widen<typeof en>;
