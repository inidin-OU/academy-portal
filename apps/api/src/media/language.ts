const CONFIGS: Record<string, string> = {
  en: "english",
  de: "german",
  fr: "french",
  es: "spanish",
  it: "italian",
  nl: "dutch",
  pt: "portuguese",
  ro: "romanian",
  hu: "hungarian",
  da: "danish",
  fi: "finnish",
  el: "greek",
  sv: "swedish",
  lt: "lithuanian",
};

/** Every configuration a passage's `lang` can hold: what the search builds its queries for. */
export const TEXT_SEARCH_CONFIGS = ["simple", ...new Set(Object.values(CONFIGS))];

/** PostgreSQL text search configuration for a language code; unknown languages get no stemming. */
export function textSearchConfig(language: string): string {
  return CONFIGS[language.toLowerCase().split("-")[0]!] ?? "simple";
}
