// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/inbox";
import type { Widen } from "../../types";

export default {
  title: "Nachrichten",
  subtitleLearner:
    "Schreiben Sie den Menschen, mit denen Sie lernen und arbeiten: Unter Kontakte finden Sie sie. Fragen aus einer Lektion landen ebenfalls hier.",
  subtitleStaff:
    "Nachrichten von Lernenden, Kolleginnen und Kollegen, Fragen aus Lektionen und Antworten aus Live-Terminen.",
  newMessage: "Neue Nachricht",
  empty: "Noch keine Nachrichten.",
  pick: "Wählen Sie links eine Unterhaltung.",
  back: "Alle Nachrichten",
  unread: "{count, plural, one {# ungelesene Nachricht} other {# ungelesene Nachrichten}}",
  kinds: {
    direct: "Nachricht",
    question: "Kursfrage",
    live: "Live-Termin",
  },
  onlyYou: "Nur Sie",
  with: "Mit",
  you: "Sie",
  formerMember: "Ehemaliges Mitglied",
  reply: "Antworten",
  replyPlaceholder: "Antwort schreiben … (Strg+Enter sendet)",
  send: "Senden",
  typing: "{name} schreibt …",
  typingSeveral: "{names} schreiben …",
  readBy: "Gelesen von {names}",
  readByAll: "Von allen gelesen",
  noReplyLive:
    "Das sind die Antworten aus einem Live-Termin für alle Teilnehmenden. Für eine eigene Frage schreiben Sie dem Trainer eine neue Nachricht.",
  to: "An",
  toHintLearner: "Alle, die Sie unter Kontakte finden.",
  searchPeople: "Nach Namen suchen …",
  removeRecipient: "{name} entfernen",
  subject: "Betreff",
  message: "Nachricht",
  askedIn: "Gefragt in",
  fromLive: "Aus",
  liveSession: "Live-Termin",
  atSlide: "Folie {n}",
  atTime: "bei {time}",
  open: "Öffnen",
  tabs: {
    conversations: "Gespräche",
    contacts: "Kontakte",
  },
  contacts: {
    search: "Kontakte durchsuchen",
    searchColleagues: "Kolleginnen und Kollegen nach Name oder E-Mail suchen …",
    searchMine: "Ihre Trainer und Mitlernenden suchen …",
    noResults: "Niemand gefunden.",
    empty: "Ihre Trainer und Mitlernenden erscheinen hier, sobald Sie einen Kurs oder Live-Termin buchen.",
    emptyColleagues:
      "Suchen Sie oben nach Kolleginnen und Kollegen. Ihre Klassen, Kurse und Ihr Team erscheinen ebenfalls hier.",
    classTeachers: "Trainer · {name}",
    classmates: "Mitlernende · {name}",
    course: "Kurs · {title}",
    live: "Live-Termin · {title}",
    manager: "Meine Führungskraft",
    reports: "Mir unterstellt",
    peers: "Mein Team",
    admins: "Administration",
    write: "Schreiben",
    writeTo: "{name} schreiben",
  },
} satisfies Widen<typeof en>;
