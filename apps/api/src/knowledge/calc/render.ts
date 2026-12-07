import { zoneNamed, type CalcGap, type CalcNote, type Worked } from "./evaluate.js";
import * as D from "./numbers.js";
import type { Unit } from "./units.js";

/**
 * A calculation's result as the person reads it (ADR 0542), in their language through Intl: numbers with
 * their unit, days with their weekday, times with their zone and, where it differs, the person's own time.
 * What the result rests on (the organisation's zone for a time without one, holidays not counted) is said
 * with it; a calculation not done says what is missing, in the text itself.
 */

type Lang = "en" | "de" | "fr" | "es" | "it" | "et";
const LANGS = new Set<Lang>(["en", "de", "fr", "es", "it", "et"]);
export const langOf = (language: string | null | undefined): Lang => {
  const l = (language ?? "").slice(0, 2).toLowerCase() as Lang;
  return LANGS.has(l) ? l : "en";
};

interface Words {
  gap: string;
  gaps: Record<CalcGap, string>;
  notes: Partial<Record<CalcNote, string>>;
  yourTime: string;
  businessDay: { one: string; other: string };
}

const WORDS: Record<Lang, Words> = {
  en: {
    gap: "[not calculated: {reason}]",
    gaps: {
      expression_unreadable: "the calculation can't be read",
      number_ambiguous: "“{value}” can be read two ways (thousands or decimal mark)",
      date_ambiguous: "the date “{value}” can be read two ways",
      zone_unknown: "the time zone “{value}” isn't clear",
      value_not_in_source: "“{value}” isn't in the sources",
      unit_not_in_source: "the sources don't give “{value}” with this unit",
      unit_missing: "the sources give “{value}” without a unit",
      date_not_in_source: "the date “{value}” isn't in the sources",
      time_not_in_source: "the time “{value}” isn't in the sources",
      zone_not_in_source: "the time zone “{value}” isn't in the sources",
      units_incompatible: "the units don't go together",
      currency_conversion: "currencies aren't converted",
      unit_unsupported: "this calculation with units isn't possible",
      division_by_zero: "division by zero",
      not_whole: "“{value}” isn't a whole number",
    },
    notes: {
      rounded: "rounded",
      zone_of_organisation: "no time zone in the source: counted in {zone}, your organisation's zone",
      holidays_not_counted: "public holidays not taken into account",
      holidays_from_sources: "holidays from the sources taken into account",
    },
    yourTime: "your time: {time}",
    businessDay: { one: "business day", other: "business days" },
  },
  de: {
    gap: "[nicht berechnet: {reason}]",
    gaps: {
      expression_unreadable: "die Rechnung ist nicht lesbar",
      number_ambiguous: "„{value}“ ist zweideutig (Tausender- oder Dezimaltrennzeichen)",
      date_ambiguous: "das Datum „{value}“ ist zweideutig",
      zone_unknown: "die Zeitzone „{value}“ ist nicht eindeutig",
      value_not_in_source: "„{value}“ steht nicht in den Quellen",
      unit_not_in_source: "die Quellen nennen „{value}“ nicht mit dieser Einheit",
      unit_missing: "die Quellen nennen „{value}“ ohne Einheit",
      date_not_in_source: "das Datum „{value}“ steht nicht in den Quellen",
      time_not_in_source: "die Uhrzeit „{value}“ steht nicht in den Quellen",
      zone_not_in_source: "die Zeitzone „{value}“ steht nicht in den Quellen",
      units_incompatible: "die Einheiten passen nicht zusammen",
      currency_conversion: "Währungen werden nicht umgerechnet",
      unit_unsupported: "diese Rechnung mit Einheiten ist nicht möglich",
      division_by_zero: "Division durch null",
      not_whole: "„{value}“ ist keine ganze Zahl",
    },
    notes: {
      rounded: "gerundet",
      zone_of_organisation:
        "Zeitzone in der Quelle nicht angegeben: gerechnet in {zone}, der Zeitzone Ihrer Organisation",
      holidays_not_counted: "Feiertage nicht berücksichtigt",
      holidays_from_sources: "Feiertage aus den Quellen berücksichtigt",
    },
    yourTime: "bei Ihnen: {time}",
    businessDay: { one: "Werktag", other: "Werktage" },
  },
  fr: {
    gap: "[non calculé : {reason}]",
    gaps: {
      expression_unreadable: "le calcul est illisible",
      number_ambiguous: "« {value} » peut se lire de deux façons (séparateur de milliers ou décimal)",
      date_ambiguous: "la date « {value} » peut se lire de deux façons",
      zone_unknown: "le fuseau horaire « {value} » n’est pas clair",
      value_not_in_source: "« {value} » ne figure pas dans les sources",
      unit_not_in_source: "les sources ne donnent pas « {value} » avec cette unité",
      unit_missing: "les sources donnent « {value} » sans unité",
      date_not_in_source: "la date « {value} » ne figure pas dans les sources",
      time_not_in_source: "l’heure « {value} » ne figure pas dans les sources",
      zone_not_in_source: "le fuseau horaire « {value} » ne figure pas dans les sources",
      units_incompatible: "les unités ne vont pas ensemble",
      currency_conversion: "les devises ne sont pas converties",
      unit_unsupported: "ce calcul avec unités n’est pas possible",
      division_by_zero: "division par zéro",
      not_whole: "« {value} » n’est pas un nombre entier",
    },
    notes: {
      rounded: "arrondi",
      zone_of_organisation: "pas de fuseau horaire dans la source : calculé en {zone}, le fuseau de votre organisation",
      holidays_not_counted: "jours fériés non pris en compte",
      holidays_from_sources: "jours fériés des sources pris en compte",
    },
    yourTime: "chez vous : {time}",
    businessDay: { one: "jour ouvré", other: "jours ouvrés" },
  },
  es: {
    gap: "[no calculado: {reason}]",
    gaps: {
      expression_unreadable: "el cálculo no se puede leer",
      number_ambiguous: "«{value}» se puede leer de dos maneras (separador de miles o decimal)",
      date_ambiguous: "la fecha «{value}» se puede leer de dos maneras",
      zone_unknown: "la zona horaria «{value}» no está clara",
      value_not_in_source: "«{value}» no figura en las fuentes",
      unit_not_in_source: "las fuentes no dan «{value}» con esta unidad",
      unit_missing: "las fuentes dan «{value}» sin unidad",
      date_not_in_source: "la fecha «{value}» no figura en las fuentes",
      time_not_in_source: "la hora «{value}» no figura en las fuentes",
      zone_not_in_source: "la zona horaria «{value}» no figura en las fuentes",
      units_incompatible: "las unidades no son compatibles",
      currency_conversion: "las monedas no se convierten",
      unit_unsupported: "este cálculo con unidades no es posible",
      division_by_zero: "división por cero",
      not_whole: "«{value}» no es un número entero",
    },
    notes: {
      rounded: "redondeado",
      zone_of_organisation: "sin zona horaria en la fuente: calculado en {zone}, la zona de su organización",
      holidays_not_counted: "festivos no tenidos en cuenta",
      holidays_from_sources: "festivos de las fuentes tenidos en cuenta",
    },
    yourTime: "su hora: {time}",
    businessDay: { one: "día hábil", other: "días hábiles" },
  },
  it: {
    gap: "[non calcolato: {reason}]",
    gaps: {
      expression_unreadable: "il calcolo non è leggibile",
      number_ambiguous: "«{value}» si può leggere in due modi (separatore delle migliaia o decimale)",
      date_ambiguous: "la data «{value}» si può leggere in due modi",
      zone_unknown: "il fuso orario «{value}» non è chiaro",
      value_not_in_source: "«{value}» non è nelle fonti",
      unit_not_in_source: "le fonti non danno «{value}» con questa unità",
      unit_missing: "le fonti danno «{value}» senza unità",
      date_not_in_source: "la data «{value}» non è nelle fonti",
      time_not_in_source: "l’ora «{value}» non è nelle fonti",
      zone_not_in_source: "il fuso orario «{value}» non è nelle fonti",
      units_incompatible: "le unità non sono compatibili",
      currency_conversion: "le valute non vengono convertite",
      unit_unsupported: "questo calcolo con unità non è possibile",
      division_by_zero: "divisione per zero",
      not_whole: "«{value}» non è un numero intero",
    },
    notes: {
      rounded: "arrotondato",
      zone_of_organisation: "nessun fuso orario nella fonte: calcolato in {zone}, il fuso della Sua organizzazione",
      holidays_not_counted: "festività non considerate",
      holidays_from_sources: "festività delle fonti considerate",
    },
    yourTime: "ora Sua: {time}",
    businessDay: { one: "giorno lavorativo", other: "giorni lavorativi" },
  },
  et: {
    gap: "[arvutamata: {reason}]",
    gaps: {
      expression_unreadable: "arvutust ei saa lugeda",
      number_ambiguous: "„{value}“ on kahemõtteline (tuhandete või kümnendkohtade eraldaja)",
      date_ambiguous: "kuupäev „{value}“ on kahemõtteline",
      zone_unknown: "ajavöönd „{value}“ pole selge",
      value_not_in_source: "„{value}“ allikates ei ole",
      unit_not_in_source: "allikad ei anna „{value}“ selle ühikuga",
      unit_missing: "allikad annavad „{value}“ ilma ühikuta",
      date_not_in_source: "kuupäeva „{value}“ allikates ei ole",
      time_not_in_source: "kellaaega „{value}“ allikates ei ole",
      zone_not_in_source: "ajavööndit „{value}“ allikates ei ole",
      units_incompatible: "ühikud ei sobi kokku",
      currency_conversion: "valuutasid ei arvestata ümber",
      unit_unsupported: "sellist arvutust ühikutega ei saa teha",
      division_by_zero: "jagamine nulliga",
      not_whole: "„{value}“ ei ole täisarv",
    },
    notes: {
      rounded: "ümardatud",
      zone_of_organisation: "allikas ajavööndit ei ole: arvestatud vööndis {zone}, Teie organisatsiooni vööndis",
      holidays_not_counted: "riigipühi pole arvestatud",
      holidays_from_sources: "allikate pühad on arvestatud",
    },
    yourTime: "Teie aeg: {time}",
    businessDay: { one: "tööpäev", other: "tööpäeva" },
  },
};

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all);

/** The text that stands in the answer for a calculation not done. */
export function gapText(code: CalcGap, value: string | undefined, language: string | null | undefined): string {
  const w = WORDS[langOf(language)];
  const reason = fill(w.gaps[code], { value: (value ?? "").replace(/[[\]{}]/g, "").slice(0, 40) });
  return fill(w.gap, { reason });
}

const ISO_CURRENCY = /^[A-Z]{3}$/;

/** A number with its unit, as the person's language writes it. */
export function quantityText(v: D.Dec, unit: Unit | null, places: number, exact: boolean, language: string): string {
  const shown = exact ? D.trim(v, Math.min(places, v.scale)) : D.round(v, Math.max(places, 2));
  const digits = { minimumFractionDigits: shown.scale, maximumFractionDigits: Math.max(shown.scale, 0) };
  const amount = D.plain(shown) as unknown as number; // Intl formats decimal strings exactly
  const lang = langOf(language);
  const prefix = exact ? "" : "≈ ";
  if (unit && ISO_CURRENCY.test(unit.id))
    return (
      prefix +
      new Intl.NumberFormat(lang, {
        style: "currency",
        currency: unit.id,
        ...digits,
        minimumFractionDigits: Math.max(2, shown.scale),
      }).format(amount)
    );
  if (unit?.intl)
    return (
      prefix +
      new Intl.NumberFormat(lang, {
        style: "unit",
        unit: unit.intl,
        unitDisplay: unit.intl === "percent" ? "short" : "long",
        ...digits,
      }).format(amount)
    );
  const number = new Intl.NumberFormat(lang, digits).format(amount);
  if (!unit) return prefix + number;
  if (unit.dim === "business_day") {
    const form = new Intl.PluralRules(lang).select(D.toNumber(shown)) === "one" ? "one" : "other";
    return `${prefix}${number} ${WORDS[lang].businessDay[form]}`;
  }
  return `${prefix}${number} ${unit.written}`;
}

/** A calendar day with its weekday ("Mittwoch, 2. Dezember 2026"). */
export const dayText = (day: string, language: string) =>
  new Intl.DateTimeFormat(langOf(language), { dateStyle: "full", timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`),
  );

/** An instant in a zone, the zone named. */
export const instantText = (at: Date, zone: string, language: string) =>
  `${new Intl.DateTimeFormat(langOf(language), { dateStyle: "full", timeStyle: "short", timeZone: zone }).format(at)} (${zone})`;

/** The result as it stands in the answer, with what it rests on in brackets. */
export function resultText(worked: Worked, language: string, personZone: string, organisationZone: string): string {
  const w = WORDS[langOf(language)];
  const v = worked.value;
  const parts: string[] = [];
  let main: string;
  if (v.k === "q") main = quantityText(v.v, v.unit, v.places, v.exact, language);
  else if (v.k === "day") main = dayText(v.day, language);
  else {
    main = instantText(v.at, v.zone, language);
    if (personZone !== v.zone) parts.push(fill(w.yourTime, { time: instantText(v.at, personZone, language) }));
    const asked = worked.intoZone ? zoneNamed(worked.intoZone) : null;
    if (asked && asked !== v.zone && asked !== personZone) parts.push(instantText(v.at, asked, language));
  }
  for (const note of worked.notes) {
    const text = w.notes[note];
    if (text && note !== "rounded") parts.push(fill(text, { zone: organisationZone }));
  }
  return parts.length ? `${main} (${parts.join("; ")})` : main;
}
