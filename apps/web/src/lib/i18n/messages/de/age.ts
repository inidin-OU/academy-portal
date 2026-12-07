// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/age";
import type { Widen } from "../../types";

export default {
  groups: {
    under_6: "Unter 6",
    "6_9": "6–9",
    "10_13": "10–13",
    "14_15": "14–15",
    "16_17": "16–17",
    "18_plus": "Ab 18",
  },
  engagement: {
    employee: "Mitarbeitende",
    apprentice: "Auszubildende",
    dual_student: "Dual Studierende",
    working_student: "Werkstudierende / studentische Hilfskraft",
    intern: "Praktikantin / Praktikant",
    pupil_internship: "Schülerpraktikum",
    trainee: "Trainee / Volontariat",
    temporary: "Aushilfe / Minijob",
    external: "Extern (freie Mitarbeit, Leiharbeit, Dienstleister)",
    manager: "Führungskraft",
    other: "Sonstige",
  },
  kinds: {
    business: "Unternehmen",
    university: "Hochschule",
    nonprofit: "Gemeinnützige Organisation",
    school: "Schule",
    kindergarten: "Kindergarten",
  },
  kindLabel: "Organisationstyp",
  kindHint:
    "Unternehmen schulen ihre Mitarbeitenden und Auszubildenden oder bieten Schulungen an. Schulen, Hochschulen und weitere Typen folgen.",
  adult: "Ich bin mindestens 18 Jahre alt.",
  ownerAdult: "Ich bin mindestens 18 Jahre alt.",
  fields: {
    age: "Altersgruppe",
    ageHint: "Gespeichert wird nur die Gruppe, nie ein Geburtsdatum.",
    engagement: "Status",
    choose: "Bitte wählen",
  },
  gate: {
    title: "Vorab eine kurze Frage",
    intro:
      "Ihre Altersgruppe und Ihr Status in der Organisation bestimmen, welche KI-Funktionen Ihnen offenstehen und wie sie arbeiten. Bis dahin bleiben die KI-Funktionen geschlossen; alles andere funktioniert wie gewohnt.",
    introPlatform:
      "Die Plattform steht derzeit nur Erwachsenen offen. Bitte bestätigen Sie Ihr Alter, um Kurse zu beginnen und die KI-Funktionen zu nutzen.",
    preset: "Ihre Organisation hat Ihren Status festgelegt.",
    why: "Personen unter 18 haben einen besonderen Schutz.",
    save: "Speichern",
    saving: "Wird gespeichert …",
  },
  profile: {
    managed: "Ihre Organisation verwaltet diese Angabe; wenden Sie sich an sie, wenn etwas nicht stimmt.",
    self: "Sie haben das selbst bestätigt.",
    conflict: "Ihre Angabe weicht von der Ihrer Organisation ab; bis das geklärt ist, gilt die jüngere Altersgruppe.",
  },
  people: {
    age: "Alter und Status",
    unknown: "Alter unbekannt",
    conflict: "abweichend",
    conflictHint: "Die Person hat eine andere Altersgruppe angegeben. Bis Sie das klären, gilt die jüngere.",
    save: "Alter und Status speichern",
    external: "Freie Lernende geben ihr Alter selbst an.",
  },
  import: {
    ageGroup: "Diese Altersgruppe kann die Organisation nicht haben (14_15, 16_17, 18_plus).",
    status: "Der Status ist unbekannt (zum Beispiel Mitarbeitende, Auszubildende, Werkstudierende).",
    minor: "unter 18",
    columns: "Optionale Spalten: Altersgruppe (14_15, 16_17, 18_plus) und Status (Mitarbeitende, Auszubildende, …).",
  },
  rules: {
    status: "Status",
  },
  minors: {
    title: "Minderjährige in Ausbildung",
    hint: "Personen unter 18 (Auszubildende, dual Studierende, Praktika) können die KI-Funktionen nutzen, die für sie gemacht sind, mit besonderem Schutz: Jeder Satz wird geprüft, bevor er erscheint oder vorgelesen wird, kein Sprach-zu-Sprach-Gespräch, keine Aufnahmen ohne eigene Wahl, Gespräche werden nach 90 Tagen gelöscht, und der Lernbegleiter merkt sich nur, was sie lernen. Andere KI-Werkzeuge bleiben für sie geschlossen.",
    count: "Personen unter 18 hier: {count}",
    off: "Ausgeschaltet: Personen unter 18 haben die Kurse, aber keine KI-Funktionen.",
    lawful: "Wir beschäftigen diese Personen rechtmäßig und beachten den Jugendarbeitsschutz unseres Landes.",
    provider: "Unsere KI-Anbieter erlauben die Nutzung durch Personen unter 18.",
    contact: "Ansprechperson für Minderjährige",
    contactHint:
      "Zum Beispiel die Ausbildungsleitung oder die Personalabteilung, mit E-Mail-Adresse. Der Lernbegleiter nennt sie, wenn eine junge Person Hilfe außerhalb des Lernens braucht.",
    switchOn: "KI-Funktionen für Minderjährige öffnen",
    switchOff: "Wieder schließen",
    on: "Für Minderjährige offen seit {when}.",
    rules: "Ihr Schutz gilt in jeder KI-Funktion, die sie nutzen können.",
    assessmentTitle: "Einstufung und Lernbelege für Minderjährige",
    assessmentHint:
      "Standardmäßig aus. Schalten Sie das erst ein, wenn Ihre Organisation es selbst geprüft hat (EU-KI-Verordnung, Datenschutz) und die Verantwortung tragen kann.",
    assessmentCheck:
      "Unsere Organisation hat Einstufung und Lernbelege für Personen unter 18 geprüft und übernimmt die Verantwortung dafür.",
    assessmentSwitchOn: "Einschalten",
    assessmentOff: "Ausschalten",
    assessmentOn: "Eingeschaltet seit {when}.",
    assessmentLocked: "Die Plattform erlaubt das im Moment nicht.",
  },
} satisfies Widen<typeof en>;
