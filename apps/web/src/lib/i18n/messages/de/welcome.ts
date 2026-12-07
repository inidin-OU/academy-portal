// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/welcome";
import type { Widen } from "../../types";

export default {
  skip: "Überspringen",
  back: "Zurück",
  next: "Weiter",
  notSure: "Weiß ich noch nicht – alles zeigen",
  done: "Los geht's",
  openHelp: "Hilfe öffnen",
  hello: {
    title: "Willkommen, {name}!",
    admin: "Sie verwalten diese Academy: Personen, Einstellungen, Verkäufe und verbundene Dienste.",
    adminInternal: "Sie verwalten diese Academy: Personen, Einstellungen und verbundene Dienste.",
    instructor:
      "Sie unterrichten hier: Sie erstellen Kurse, nehmen Videos auf, halten Live-Termine und verfolgen, wie Ihre Lernenden vorankommen.",
    learner:
      "Sie lernen hier: Ihre Kurse, Live-Termine, ein KI-Lernbegleiter und Menschen, mit denen Sie gemeinsam lernen.",
    learnerNoCompanion: "Sie lernen hier: Ihre Kurse, Live-Termine und Menschen, mit denen Sie gemeinsam lernen.",
    intro:
      "In einer Minute zeigen wir Ihnen, wo Sie was finden. Sie können jederzeit überspringen und die Einführung unter Hilfe wieder öffnen.",
  },
  notice: {
    title: "Bevor Sie beginnen",
    dialogTitle: "Bevor Sie fortfahren",
    text: "Bitte geben Sie keine sensiblen Informationen über sich selbst oder andere ein, beispielsweise zu Gesundheit, Religion oder politischen Ansichten. Dies gilt sowohl für Gespräche mit dem KI-Lernbegleiter oder -Mentor als auch für Beiträge, Nachrichten und Tickets.",
    ai: "Was Sie in KI-Funktionen eingeben, verlässt die Academy und geht an den KI-Anbieter, der antwortet. Er verarbeitet es im Rahmen eines Auftragsverarbeitungsvertrags.",
    privacy: "Datenschutzerklärung lesen",
    understood: "Ich habe verstanden",
    continue: "Weiter",
    signOut: "Abmelden",
  },
  goal: {
    title: "Was möchten Sie als Erstes tun?",
    hint: "Wählen Sie eins aus – am Ende bringen wir Sie hin. Alles andere geht später auch.",
  },
  about: {
    title: "Ein wenig über Sie",
    hint: "Freiwillig. Der KI-Lernbegleiter erklärt damit passend zu Ihrem Stand. Sie können es jederzeit unter Mein Konto ändern.",
    hintNoCompanion:
      "Freiwillig. Damit lassen sich Erklärungen passend zu Ihrem Stand formulieren. Sie können es jederzeit unter Mein Konto ändern.",
    level: "Wie gut kennen Sie sich in Ihrem Thema aus?",
    levelNone: "Keine Angabe",
    interests: "Was interessiert Sie?",
    interestsHint: "Zum Beispiel: Erste Hilfe im Betrieb, Teamführung, Excel.",
  },
  tour: {
    title: "So ist die Academy aufgebaut",
    learn: {
      title: "Lernen (Menü links)",
      text: "Meine Kurse, Live-Termine, der KI-Lernbegleiter, Mentoring und Gruppen.",
      textNoCompanion: "Meine Kurse, Live-Termine, Mentoring und Gruppen.",
    },
    teach: {
      title: "Unterricht",
      text: "Kurse, die Sie erstellen und bearbeiten, das Studio, Klassen und Auswertungen zum Lernfortschritt.",
    },
    studio: {
      title: "Studio",
      text: "Bildschirm oder Kamera aufnehmen, Präsentationen bauen, KI-Avatar-Videos erstellen sowie Texte und Dokumente übersetzen.",
    },
    manage: {
      title: "Verwalten",
      text: "Personen und Rollen, Ihre Organisation, Verkäufe & Zahlungen, Integrationen und Sicherheit.",
      textInternal: "Personen und Rollen, Ihre Organisation, Integrationen und Sicherheit.",
    },
    search: {
      title: "Suche (oben)",
      text: "Findet Kurse, Lektionen und Gesagtes in Videos. Mit Strg+K kommen Sie von überall dorthin.",
    },
    account: {
      title: "Ihr Bild (oben rechts)",
      text: "Profil, Anmeldung & Sicherheit, KI-Assistenten, Ihre Daten, die Sprache und Abmelden.",
    },
    help: {
      title: "Hilfe (unten im Menü)",
      text: "Schritt-für-Schritt-Anleitungen zu jeder Seite, mit Bildern, und diese Einführung noch einmal.",
    },
  },
  goals: {
    "start-course": {
      title: "Meinen Kurs starten",
      text: "Ihre Kurse, dort weiter, wo Sie aufgehört haben.",
      go: "Zu meinen Kursen",
    },
    "ask-ai": {
      title: "Den KI-Lernbegleiter fragen",
      text: "Fragen zu Ihrem Kurs, rund um die Uhr.",
      go: "KI-Lernbegleiter öffnen",
    },
    live: {
      title: "An einem Live-Termin teilnehmen",
      text: "Geplante Termine mit Ihren Trainern.",
      go: "Live-Termine ansehen",
    },
    mentoring: {
      title: "Einen Mentor finden",
      text: "Zeit mit erfahrenen Menschen buchen.",
      go: "Mentor finden",
    },
    groups: {
      title: "Mit anderen lernen",
      text: "Gruppen mit gemeinsamen Notizen und Austausch.",
      go: "Zu den Gruppen",
    },
    "create-course": {
      title: "Einen Kurs erstellen",
      text: "Module, Lektionen, Quizze und Videos.",
      go: "Kurs erstellen",
    },
    record: {
      title: "Ein Video aufnehmen",
      text: "Bildschirm, Kamera oder beides, direkt im Browser.",
      go: "Aufnahme öffnen",
    },
    presentation: {
      title: "Eine Präsentation bauen",
      text: "Folien auf einer Leinwand oder PDF/PowerPoint hochladen.",
      go: "Präsentationen öffnen",
    },
    class: {
      title: "Eine Klasse anlegen",
      text: "Lernende gruppieren und Kurse mit Fristen zuweisen.",
      go: "Zu den Klassen",
    },
    invite: {
      title: "Mein Team einladen",
      text: "Trainer und Lernende hinzufügen, einzeln oder per Liste.",
      go: "Personen einladen",
    },
    organisation: {
      title: "Meine Organisation einrichten",
      text: "Name, Katalog-Adresse und Auftritt.",
      go: "Organisationseinstellungen öffnen",
    },
    sell: {
      title: "Kurse online verkaufen",
      text: "Stripe verbinden, Preise festlegen, Katalog veröffentlichen.",
      go: "Verkauf einrichten",
    },
    integrations: {
      title: "Dienste verbinden",
      text: "DeepL, HeyGen, Synthesia, LiveAvatar, Lernplattformen.",
      go: "Integrationen öffnen",
    },
  },
} satisfies Widen<typeof en>;
