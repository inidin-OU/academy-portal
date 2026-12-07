/**
 * The words the contract duty mails use in each of the six languages: the contracts' names, the restrictions and the
 * labels of a statement of reasons, plus the day they name. Kept apart so the legal wording sits in one place.
 */
import type { ContractKind, Locale, RestrictionKind, TextLocale } from "@academy/contracts";

/** The contracts' names in the mails about a new version or one to accept. */
export const NAMES: Record<TextLocale, Record<ContractKind, string>> = {
  en: { terms: "Terms for Organisations", dpa: "data processing agreement" },
  de: { terms: "Bedingungen für Organisationen", dpa: "Vertrag zur Auftragsverarbeitung" },
  fr: { terms: "Conditions pour les organisations", dpa: "Accord de traitement des données" },
  es: { terms: "Condiciones para organizaciones", dpa: "Contrato de encargo del tratamiento" },
  it: { terms: "Condizioni per le organizzazioni", dpa: "Accordo sul trattamento dei dati" },
  et: { terms: "Organisatsioonide tingimused", dpa: "Isikuandmete töötlemise leping" },
};
/** What each restriction means for the organisation, named in its statement of reasons and its lifting. */
export const RESTRICTIONS: Record<TextLocale, Record<RestrictionKind, string>> = {
  en: {
    catalogue_hidden: "your page and courses hidden from the catalogue",
    marketplace_suspended: "selling through the marketplace suspended",
    termination: "termination of the Terms for Organisations",
  },
  de: {
    catalogue_hidden: "Ihre Seite und Kurse aus dem Katalog genommen",
    marketplace_suspended: "Verkauf über den Marktplatz ausgesetzt",
    termination: "Kündigung der Bedingungen für Organisationen",
  },
  fr: {
    catalogue_hidden: "votre page et vos cours retirés du catalogue",
    marketplace_suspended: "vente via la place de marché suspendue",
    termination: "résiliation des Conditions pour les organisations",
  },
  es: {
    catalogue_hidden: "su página y sus cursos retirados del catálogo",
    marketplace_suspended: "venta a través del marketplace suspendida",
    termination: "resolución de las Condiciones para organizaciones",
  },
  it: {
    catalogue_hidden: "la Sua pagina e i Suoi corsi tolti dal catalogo",
    marketplace_suspended: "vendita tramite il marketplace sospesa",
    termination: "recesso dalle Condizioni per le organizzazioni",
  },
  et: {
    catalogue_hidden: "teie leht ja kursused kataloogist eemaldatud",
    marketplace_suspended: "turuplatsi kaudu müümine peatatud",
    termination: "organisatsioonide tingimuste lõpetamine",
  },
};
/** The labels before the facts, the rule, the end of the Terms and the changes in a mail's details. */
export const LABELS: Record<TextLocale, { facts: string; rule: string; ends: string; changes: string }> = {
  en: { facts: "What happened", rule: "The rule it breaks", ends: "The Terms end on", changes: "What changes" },
  de: {
    facts: "Was geschehen ist",
    rule: "Die verletzte Regel",
    ends: "Die Bedingungen enden am",
    changes: "Was sich ändert",
  },
  fr: {
    facts: "Ce qui s’est passé",
    rule: "La règle enfreinte",
    ends: "Les Conditions prennent fin le",
    changes: "Ce qui change",
  },
  es: { facts: "Lo ocurrido", rule: "La norma incumplida", ends: "Las Condiciones terminan el", changes: "Qué cambia" },
  it: {
    facts: "Che cosa è successo",
    rule: "La regola violata",
    ends: "Le Condizioni terminano il",
    changes: "Che cosa cambia",
  },
  et: { facts: "Mis juhtus", rule: "Rikutud reegel", ends: "Tingimused lõpevad", changes: "Mis muutub" },
};
/** A day as these mails name it: long, in the recipient's language, on UTC's calendar. */
export const day = (d: Date, locale: Locale) =>
  d.toLocaleDateString(locale, { dateStyle: "long", timeZone: "UTC" });
