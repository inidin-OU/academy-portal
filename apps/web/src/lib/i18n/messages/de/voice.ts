// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/voice";
import type { Widen } from "../../types";

export default {
  dictate: "Diktieren",
  stop: "Beenden und Gesagtes übernehmen",
  working: "Sprache wird erkannt …",
  listening: "Hört zu …",
  dismiss: "Schließen",
  readAloud: "Vorlesen",
  stopReading: "Vorlesen beenden",
  readFailed: "Das konnte nicht vorgelesen werden. Bitte versuchen Sie es noch einmal.",
  speechLimit: {
    self: "Die Assistenten sprechen nur dann {language} mit Ihnen, wenn OpenAI oder Azure ihre Antworten vorliest. Ist keiner der beiden eingerichtet, sprechen sie Englisch mit Ihnen.",
    person:
      "Die Assistenten sprechen nur dann {language} mit dieser Person, wenn unter den KI-Anbietern Ihrer Organisation OpenAI oder Azure für die Sprachausgabe eingerichtet ist. Sonst sprechen sie Englisch mit ihr.",
    people:
      "Die Assistenten sprechen nur dann {language}, wenn unter den KI-Anbietern Ihrer Organisation OpenAI oder Azure für die Sprachausgabe eingerichtet ist. Sonst sprechen sie Englisch mit diesen Personen.",
    setup: "KI-Anbieter öffnen",
  },
  errors: {
    minutes: "Die Minuten zum Sprechen mit der KI sind für heute aufgebraucht.",
    denied: "Das Mikrofon ist nicht erlaubt. Erlauben Sie es in den Einstellungen Ihres Browsers für diese Seite.",
    noMic: "Es wurde kein Mikrofon gefunden.",
    unsupported: "Dieser Browser kann nicht vom Mikrofon aufnehmen.",
    nothingHeard: "Es war nichts zu hören. Sprechen Sie nach dem Antippen des Mikrofons.",
    notUnderstood: "Das wurde nicht verstanden. Bitte versuchen Sie es noch einmal.",
    failed: "Die Spracherkennung antwortet gerade nicht. Bitte versuchen Sie es noch einmal.",
    limit:
      "Die KI-Anfragen für heute sind aufgebraucht, oder Sie haben in kurzer Zeit sehr viel diktiert. Bitte versuchen Sie es später noch einmal.",
    unavailable: "Für Sie ist keine Spracherkennung mehr eingerichtet.",
  },
  settings: {
    minutes: "Heute mit der KI gesprochen: {used} von {limit} Minuten.",
    minutesUnlimited: "Heute mit der KI gesprochen: {used} Minuten.",
    title: "Diktieren",
    available:
      "Die Eingabefelder der KI haben einen Mikrofon-Knopf: antippen, sprechen, und das Gesagte erscheint als Text. Die Aufnahme wird nicht gespeichert.",
    aiNotOffered: "Ihre Organisation bietet Ihnen die KI nicht an, daher gibt es auch kein Diktieren.",
    noRecognition:
      "Ihre Organisation hat die Spracherkennung noch nicht eingerichtet, daher ist die Diktatfunktion noch nicht verfügbar. Administratoren richten diese unter „Verwalten“ → „Integrationen“ → „KI“ ein.",
    noRecognitionPlatform: "Die Plattform hat noch keine Spracherkennung eingerichtet, daher gibt es kein Diktieren.",
    autoSend: "Nach dem Diktieren sofort senden",
    autoSendHint: "Sonst steht der Text erst im Feld, und Sie schicken ihn selbst ab. Gilt auf diesem Gerät.",
  },
  notice: {
    title: "Bevor Sie sprechen",
    what: "Was Sie ins Mikrofon sagen, geht an: {providers}. Dort wird es in Text umgewandelt oder beantwortet.",
    whoseOrganisation: "Ihre Organisation hat diesen Anbieter ausgewählt.",
    whosePlatform: "Die Plattform hat diesen Anbieter ausgewählt.",
    live: "Ein Live-Gespräch läuft über unsere Server: Der Anbieter hört Sie, sieht jedoch Ihre IP-Adresse nicht. Einige Anbieter haben ihren Sitz außerhalb der EU, beispielsweise in den USA.",
    kept: "Das Portal speichert Ihre Aufzeichnung nicht. Nur in Sprachkursen können Sie wählen, ob Ihre Sprechversuche 30 Tage lang gespeichert werden sollen. Bitte sagen Sie nichts, was Sie nicht auch schriftlich festhalten würden.",
    avatar:
      "Der Live-Avatar läuft über {providers} (USA). Alles läuft über unsere Server, sodass kein Anbieter Ihre IP-Adresse sieht. LiveAvatar zeigt nur den Avatar an und hört Sie nicht; Ihre Stimme wird an OpenAI weitergeleitet, das sie in Text umwandelt und antwortet.",
    ownServer: "ein eigener Sprachserver",
    continue: "Weiter",
    privacy: "Datenschutzerklärung",
    who: "Wer Sie hört: {providers}.",
    showAgain: "Hinweis anzeigen",
  },
  recognition: {
    organisation: "Spracherkennung Ihrer Organisation",
    platform: "Spracherkennung der Plattform",
  },
  admin: {
    minutes: "Minuten pro Person und Tag im Sprechmodus",
    minutesHint: "Wie lange jede Person täglich mit der KI sprechen darf. Leer: unbegrenzt.",
    saved: "Gespeichert.",
  },
  conversation: {
    title: "Gespräch",
    start: "Mit dem Lernbegleiter sprechen",
    stop: "Gespräch beenden",
    runningIn: "Gespräch läuft: {area}",
    back: "Zurück",
    running: "Ein Gespräch läuft",
    listening: "Hört zu …",
    thinking: "Denkt nach …",
    speaking: "Spricht … (einfach dazwischenreden, um zu unterbrechen)",
    ended: "Das Gespräch ist beendet.",
    endedQuiet:
      "Das Gespräch ist beendet, weil eine Weile niemand gesprochen hat. Tippen Sie auf den Kopfhörer, um fortzufahren.",
    stillThere: "Sind Sie noch da? Sprechen Sie einfach weiter, wenn Sie so weit sind.",
    voiceOff: "Die Antwort geht nur noch schriftlich weiter.",
    minutesLeft: "heute noch {left} Min.",
    agent: "Live sprechen",
    turns: "Runde für Runde sprechen",
    live: "Live",
    liveFailed: "Das Live-Gespräch hat nicht funktioniert; es geht Runde für Runde weiter.",
    agentHint: "Live: Das Modell hört und spricht selbst; es schaut dabei nicht für jede Frage in Ihre Kursinhalte.",
  },
} satisfies Widen<typeof en>;
