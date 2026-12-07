// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/home";
import type { Widen } from "../../types";

export default {
  welcome: "Willkommen, {name}",
  welcomeBack: "Willkommen zurück, {name}",
  subtitle: "Machen Sie dort weiter, wo Sie aufgehört haben, oder beginnen Sie etwas Neues.",
  continueTitle: "Weiterlernen",
  continue: "Weiter",
  start: "Starten",
  review: "Wiederholen",
  percentDone: "{percent} % erledigt",
  completed: "Abgeschlossen",
  notStarted: "Noch nicht begonnen",
  coursesTitle: "Ihre Kurse",
  stats: {
    lessonsDone: "Abgeschlossene Lektionen",
    inProgress: "Kurse in Arbeit",
    coursesDone: "Abgeschlossene Kurse",
  },
  noCoursesLearner:
    "Für Sie gibt es noch keine Kurse. Sobald Ihre Organisation einen veröffentlicht, erscheint er hier.",
  noCoursesStaff: "Noch keine veröffentlichten Kurse. Erstellen Sie einen unter „Unterricht“.",
  due: "Fällig am {date}",
  overdue: "Überfällig · {date}",
  setup: {
    title: "Erste Schritte",
    subtitle: "Ein paar Schritte, um Ihre Academy einzurichten.",
    progress: "{done} von {total} erledigt",
    hide: "Ausblenden",
    createCourse: "Ersten Kurs erstellen",
    createCourseHint: "Geben Sie ihm einen Titel und eine kurze Beschreibung.",
    addContent: "Lektionen hinzufügen",
    addContentHint: "Lesetexte, Videos, Quiz oder Übungen.",
    publish: "Kurs veröffentlichen",
    publishHint: "Lernende sehen nur veröffentlichte Kurse.",
    invite: "Personen einladen",
    inviteHint: "Senden Sie Einladungen per E-Mail an Ihre Lernenden und Kolleginnen und Kollegen.",
    live: "Live-Termin planen",
    liveHint: "Optional: Treffen Sie Ihre Lernenden online.",
    go: "Los",
    allDone: "Alles erledigt! Ihre Academy ist bereit.",
  },
  badges: {
    title: "Meine Abzeichen",
    empty: "Schließen Sie einen Kurs ab, um ein Abzeichen zu erhalten, das Sie teilen können.",
    revoked: "zurückgezogen",
    download: "Meine Daten herunterladen",
  },
  activity: {
    title: "Neuigkeiten",
    empty: "Noch nichts. Neue Kurse, Termine und Mitglieder erscheinen hier.",
    course: {
      published: "Neuer Kurs: {title}",
    },
    session: {
      scheduled: "Live-Termin geplant: {title}",
      started: "Jetzt live: {title}",
    },
    user: {
      created: "Neu dabei: {role}",
    },
    roles: {
      owner: "Eigentümer",
      admin: "Administrator",
      instructor: "Trainer",
      learner: "Lernende Person",
      org_admin: "Administrator",
      trainer: "Trainer",
      mentor: "Mentor",
      mentee: "Mentee",
      student: "Student",
    },
  },
  todo: {
    evaluations: "Ihre Rückmeldung ist gefragt",
    giveFeedback: "Rückmeldung geben",
  },
  messages: {
    unread: "{count, plural, one {# neue Nachricht} other {# neue Nachrichten}}",
    open: "Nachrichten öffnen",
  },
  news: {
    title: "Neuigkeiten für Sie",
    markAllRead: "Alle als gelesen markieren",
    unread: "Neu:",
    graded: "Ihre Abgabe „{title}“ wurde bewertet",
    labGraded: "Ihre Laboraufgabe „{title}“ wurde bewertet",
    labMoved: "„{title}“ läuft jetzt in der neuesten Version der Laborumgebung",
    labSecurity: "Ihr Lab-Image „{title}“ hat einen neuen hohen oder kritischen Sicherheitsfund",
    verdict: {
      passed: "Bestanden",
      failed: "Nicht bestanden",
      returned: "Zur Überarbeitung zurückgegeben",
    },
  },
  team: {
    behind: "{count, plural, one {# Person ist} other {# Personen sind}} mit Pflichtschulungen im Rückstand.",
    fine: "Alle in Ihrem Team sind bei den Pflichtschulungen aktuell.",
    open: "Mein Team öffnen",
  },
  trainings: {
    title: "Meine Pflichtschulungen",
    state: {
      done: "Erledigt",
      open: "Offen",
      overdue: "Überfällig",
    },
    dueOn: "fällig am {date}",
    validUntil: "gültig bis {date}",
  },
} satisfies Widen<typeof en>;
