/** The public handbooks, in the order of the start page (ADR 0274). "administer" is the admin console's platform handbook. */
export const HANDBOOKS = [
  { id: "learn", label: { en: "Learn", de: "Lernen" }, icon: "open-book" },
  { id: "teach", label: { en: "Teach", de: "Unterrichten" }, icon: "pencil" },
  { id: "manage", label: { en: "Manage an organisation", de: "Organisation verwalten" }, icon: "setting" },
  // From the repository's docs (src/repo-docs.mjs), in English.
  { id: "operate", label: { en: "Run a server", de: "Server betreiben" }, icon: "laptop" },
  // The admin console's platform handbook, from the console's snapshot (scripts/sync-console-docs.mjs).
  { id: "administer", label: { en: "Administer the server", de: "Server administrieren" }, icon: "list-format" },
  { id: "develop", label: { en: "Develop and integrate", de: "Entwickeln und anbinden" }, icon: "puzzle" },
] as const;
