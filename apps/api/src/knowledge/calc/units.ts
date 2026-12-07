import { dec, type Dec } from "./numbers.js";

/**
 * Units the server's calculations know (ADR 0542): how a document or a person writes them in the six
 * languages in use, their dimension and their size in the dimension's base. Values convert only within a
 * dimension (hours to minutes, kilograms to grams), never between currencies: the platform has no rates.
 * A word it doesn't know after a number (a "count" such as "Lizenzen") is a unit of its own, equal only to
 * itself.
 */
export interface Unit {
  /** The unit's id: "h", "kg", "EUR", "count:lizenzen". */
  id: string;
  /** What converts into what: "time", "mass", "length", "volume", "months", "business_day", "percent", "currency:EUR", "count:…". */
  dim: string;
  /** Its size in the dimension's base (seconds, grams, metres, litres, months, a hundredth for percent). */
  factor: Dec;
  /** Intl's name for it (style "unit"), where Intl has one. */
  intl?: string;
  /** How it was written, for showing a result in the same unit. */
  written: string;
}

type Def = Omit<Unit, "written"> & { aliases: string[] };

const n = (v: number | bigint, scale = 0) => dec(v, scale);

const DEFS: Def[] = [
  {
    id: "s",
    dim: "time",
    factor: n(1),
    intl: "second",
    aliases: [
      "s",
      "sec",
      "sek",
      "sekunde",
      "sekunden",
      "second",
      "seconds",
      "seconde",
      "secondes",
      "segundo",
      "segundos",
      "secondo",
      "secondi",
      "sekund",
      "sekundit",
    ],
  },
  {
    id: "min",
    dim: "time",
    factor: n(60),
    intl: "minute",
    aliases: ["min", "mins", "minute", "minuten", "minutes", "minuto", "minutos", "minuti", "minut", "minutit"],
  },
  {
    id: "h",
    dim: "time",
    factor: n(3600),
    intl: "hour",
    aliases: [
      "h",
      "hr",
      "hrs",
      "std",
      "stunde",
      "stunden",
      "hour",
      "hours",
      "heure",
      "heures",
      "hora",
      "horas",
      "ora",
      "ore",
      "tund",
      "tundi",
    ],
  },
  {
    id: "d",
    dim: "time",
    factor: n(86_400),
    intl: "day",
    aliases: [
      "d",
      "tag",
      "tage",
      "tagen",
      "day",
      "days",
      "jour",
      "jours",
      "día",
      "días",
      "dia",
      "dias",
      "giorno",
      "giorni",
      "päev",
      "päeva",
      "päevad",
    ],
  },
  {
    id: "week",
    dim: "time",
    factor: n(604_800),
    intl: "week",
    aliases: [
      "woche",
      "wochen",
      "wk",
      "week",
      "weeks",
      "semaine",
      "semaines",
      "semana",
      "semanas",
      "settimana",
      "settimane",
      "nädal",
      "nädalat",
    ],
  },
  {
    id: "month",
    dim: "months",
    factor: n(1),
    intl: "month",
    aliases: ["monat", "monate", "monaten", "month", "months", "mois", "mes", "meses", "mese", "mesi", "kuu", "kuud"],
  },
  {
    id: "year",
    dim: "months",
    factor: n(12),
    intl: "year",
    aliases: [
      "jahr",
      "jahre",
      "jahren",
      "year",
      "years",
      "an",
      "ans",
      "année",
      "années",
      "año",
      "años",
      "anno",
      "anni",
      "aasta",
      "aastat",
    ],
  },
  {
    id: "business_day",
    dim: "business_day",
    factor: n(1),
    aliases: [
      "werktag",
      "werktage",
      "werktagen",
      "arbeitstag",
      "arbeitstage",
      "arbeitstagen",
      "business day",
      "business days",
      "working day",
      "working days",
      "workday",
      "workdays",
      "jour ouvré",
      "jours ouvrés",
      "jour ouvrable",
      "jours ouvrables",
      "día hábil",
      "días hábiles",
      "día laborable",
      "días laborables",
      "giorno lavorativo",
      "giorni lavorativi",
      "tööpäev",
      "tööpäeva",
      "tööpäevad",
    ],
  },
  {
    id: "mg",
    dim: "mass",
    factor: n(1, 3),
    aliases: ["mg", "milligramm", "milligram", "milligrams", "milligramme", "miligramo", "milligrammo", "milligrammi"],
  },
  {
    id: "g",
    dim: "mass",
    factor: n(1),
    intl: "gram",
    aliases: ["g", "gramm", "gram", "grams", "gramme", "grammes", "gramo", "gramos", "grammo", "grammi"],
  },
  {
    id: "kg",
    dim: "mass",
    factor: n(1000),
    intl: "kilogram",
    aliases: [
      "kg",
      "kilogramm",
      "kilogram",
      "kilograms",
      "kilogramme",
      "kilogrammes",
      "kilogramo",
      "kilogramos",
      "chilogrammo",
      "chilogrammi",
      "kilo",
      "kilos",
    ],
  },
  {
    id: "t",
    dim: "mass",
    factor: n(1_000_000),
    aliases: [
      "t",
      "tonne",
      "tonnen",
      "tonnes",
      "ton",
      "tons",
      "tonelada",
      "toneladas",
      "tonnellata",
      "tonnellate",
      "tonn",
      "tonni",
    ],
  },
  {
    id: "mm",
    dim: "length",
    factor: n(1, 3),
    intl: "millimeter",
    aliases: ["mm", "millimeter", "millimetre", "millimètre", "milímetro", "millimetro"],
  },
  {
    id: "cm",
    dim: "length",
    factor: n(1, 2),
    intl: "centimeter",
    aliases: ["cm", "zentimeter", "centimeter", "centimetre", "centimètre", "centímetro", "centimetro"],
  },
  {
    id: "m",
    dim: "length",
    factor: n(1),
    intl: "meter",
    aliases: ["m", "meter", "metre", "meters", "metres", "mètre", "mètres", "metro", "metros", "metri", "meetrit"],
  },
  {
    id: "km",
    dim: "length",
    factor: n(1000),
    intl: "kilometer",
    aliases: [
      "km",
      "kilometer",
      "kilometre",
      "kilometers",
      "kilometres",
      "kilomètre",
      "kilomètres",
      "kilómetro",
      "kilómetros",
      "chilometro",
      "chilometri",
    ],
  },
  {
    id: "ml",
    dim: "volume",
    factor: n(1, 3),
    intl: "milliliter",
    aliases: ["ml", "milliliter", "millilitre", "mililitro", "millilitro"],
  },
  {
    id: "l",
    dim: "volume",
    factor: n(1),
    intl: "liter",
    aliases: ["l", "liter", "litre", "litres", "liters", "litro", "litros", "litri", "liitrit"],
  },
  {
    id: "m3",
    dim: "volume",
    factor: n(1000),
    aliases: ["m³", "m3", "kubikmeter", "cubic meter", "cubic meters", "mètre cube", "metro cúbico", "metro cubo"],
  },
  {
    id: "%",
    dim: "percent",
    factor: n(1, 2),
    intl: "percent",
    aliases: ["%", "prozent", "percent", "pour cent", "por ciento", "per cento", "protsent", "protsenti"],
  },
];

/** Currencies by code, symbol and name; a currency converts into none other. */
const CURRENCIES: Record<string, string[]> = {
  EUR: ["eur", "€", "euro", "euros"],
  USD: ["usd", "us$", "us-dollar", "us dollar", "us dollars"],
  GBP: ["gbp", "£", "pfund", "pound", "pounds", "livre", "livres", "libra", "libras", "sterlina", "sterline"],
  CHF: ["chf", "franken", "fr."],
  SEK: ["sek"],
  NOK: ["nok"],
  DKK: ["dkk"],
  PLN: ["pln", "zł", "zloty"],
  CZK: ["czk", "kč"],
  HUF: ["huf"],
  RON: ["ron", "lei"],
  BGN: ["bgn"],
  JPY: ["jpy", "¥", "yen"],
  // "$" alone names no currency: it stands for itself, comparable only with "$".
  $: ["$", "dollar", "dollars", "dólar", "dólares", "dollaro", "dollari"],
};

const byAlias = new Map<string, Def>();
for (const d of DEFS) for (const a of d.aliases) byAlias.set(a, d);
for (const [code, aliases] of Object.entries(CURRENCIES)) {
  const def: Def = { id: code, dim: `currency:${code}`, factor: n(1), aliases };
  for (const a of aliases) byAlias.set(a, def);
}

/** The longest alias in words, for reading a unit of two words ("business days", "jours ouvrés"). */
export const MAX_UNIT_WORDS = 3;

const normal = (text: string) => text.toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "").trim();

/** A known unit as written, or null. */
export function knownUnit(text: string): Unit | null {
  const def = byAlias.get(normal(text)) ?? byAlias.get(text.trim().toLowerCase());
  if (!def) return null;
  const { aliases: _aliases, ...unit } = def;
  return { ...unit, written: text.trim() };
}

/** A word after a number that names no known unit: a count of its own ("Lizenzen", "Plätze"). */
export function countUnit(word: string): Unit {
  const id = `count:${normal(word)}`;
  return { id, dim: id, factor: n(1), written: word.trim() };
}

/** Whether a unit is a currency. */
export const isCurrency = (u: Unit | null | undefined) => Boolean(u?.dim.startsWith("currency:"));
/** Whether a unit is a count: it multiplies like a plain number (3 Lizenzen × 12 EUR). */
export const isCount = (u: Unit | null | undefined) => Boolean(u?.dim.startsWith("count:"));
/** A duration a calendar date can move by. */
export const isCalendarStep = (u: Unit | null | undefined) =>
  Boolean(u && (u.id === "d" || u.id === "week" || u.dim === "months" || u.dim === "business_day"));

/** The unit as a tag for comparing with a document: same id. */
export const sameUnit = (a: Unit | null, b: Unit | null) => (a?.id ?? null) === (b?.id ?? null);
