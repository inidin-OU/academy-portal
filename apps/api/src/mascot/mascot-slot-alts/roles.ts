/**
 * The rest of the mascot's default alt texts, per language: the brand pictures' text (portrait and symbols) and, per
 * role, the accessory a role portrait or pose shows ("with reading glasses"), which the slot rules put after the name.
 *
 * A part of the slot catalogue (the portal's apps/api/src/mascot/slots.ts, the console's copy in
 * apps/api/src/mascot-slots.ts). Both repositories keep the parts in a mascot-slot-alts folder beside that file, so its
 * imports read the same and every part is an exact copy (portal ADR 0568). It imports nothing.
 */

/** The alt text of the portrait and the symbols. */
export const BRAND_ALT: Record<string, string> = {
  en: "{name}, the AI learning assistant",
  de: "{name}, der KI-Lernassistent",
  fr: "{name}, l’assistant d’apprentissage IA",
  es: "{name}, el asistente de aprendizaje con IA",
  it: "{name}, l’assistente di apprendimento IA",
  et: "{name}, tehisintellektil põhinev õpiabiline",
};
/** Per role, in the page's order: what the figure wears or holds, said after its name. */
export const ROLE_WITH: Record<string, Record<string, string>> = {
  courses: {
    en: "with reading glasses",
    de: "mit Lesebrille",
    fr: "avec des lunettes de lecture",
    es: "con gafas de lectura",
    it: "con occhiali da lettura",
    et: "lugemisprillidega",
  },
  plan: {
    en: "with an explorer hat and a compass",
    de: "mit Entdeckerhut und Kompass",
    fr: "avec un chapeau d’explorateur et une boussole",
    es: "con sombrero de explorador y brújula",
    it: "con cappello da esploratore e bussola",
    et: "maadeavastaja kübara ja kompassiga",
  },
  languages: {
    en: "with headphones and a microphone",
    de: "mit Kopfhörer und Mikrofon",
    fr: "avec un casque et un micro",
    es: "con auriculares y micrófono",
    it: "con cuffie e microfono",
    et: "kõrvaklappide ja mikrofoniga",
  },
  knowledge: {
    en: "with a stack of books",
    de: "mit einem Bücherstapel",
    fr: "avec une pile de livres",
    es: "con una pila de libros",
    it: "con una pila di libri",
    et: "raamatuvirnaga",
  },
  creative: {
    en: "with a painter’s beret, brush and palette",
    de: "mit Malerbaskenmütze, Pinsel und Palette",
    fr: "avec un béret de peintre, un pinceau et une palette",
    es: "con boina de pintor, pincel y paleta",
    it: "con basco da pittore, pennello e tavolozza",
    et: "kunstnikubaretiga, pintsli ja paletiga",
  },
  slides: {
    en: "with a bow tie and a pointer",
    de: "mit Fliege und Zeigestab",
    fr: "avec un nœud papillon et une baguette",
    es: "con pajarita y puntero",
    it: "con papillon e bacchetta",
    et: "kikilipsu ja osutuspulgaga",
  },
  "course-studio": {
    en: "with a clapperboard",
    de: "mit Regieklappe",
    fr: "avec un clap de cinéma",
    es: "con una claqueta",
    it: "con un ciak",
    et: "klapplauaga",
  },
  lab: {
    en: "with safety goggles",
    de: "mit Schutzbrille",
    fr: "avec des lunettes de protection",
    es: "con gafas de protección",
    it: "con occhiali protettivi",
    et: "kaitseprillidega",
  },
  live: {
    en: "with a headset",
    de: "mit Headset",
    fr: "avec un casque-micro",
    es: "con auriculares con micrófono",
    it: "con cuffie con microfono",
    et: "peakomplektiga",
  },
  help: {
    en: "with a wrench",
    de: "mit Schraubenschlüssel",
    fr: "avec une clé",
    es: "con una llave inglesa",
    it: "con una chiave inglese",
    et: "mutrivõtmega",
  },
};
