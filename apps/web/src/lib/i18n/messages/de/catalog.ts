// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/catalog";
import type { Widen } from "../../types";

export default {
  signIn: "Anmelden",
  myCourses: "Zu meinen Kursen",
  headline: "Lernen Sie Neues mit {organisation}",
  intro: "Online-Kurse in Ihrem eigenen Tempo. Wählen Sie einen Kurs aus und legen Sie noch heute los.",
  coursesHeading: "Unsere Kurse",
  browse: "Kurse entdecken",
  courseCount: "{count, plural, one {# Kurs} other {# Kurse}}",
  empty: "Noch sind keine Kurse verfügbar. Schauen Sie bald wieder vorbei.",
  loading: "Wird geladen …",
  notFound: "Diese Seite wurde nicht gefunden. Der Link ist möglicherweise veraltet.",
  loadFailed: "Diese Seite konnte nicht geladen werden.",
  tryAgain: "Erneut versuchen",
  backHome: "Zur Startseite",
  free: "Kostenlos",
  lessons: "{count, plural, one {# Lektion} other {# Lektionen}}",
  minutes: "{count} Min.",
  hours: "{count, plural, one {# Stunde} other {# Stunden}}",
  hoursMinutes: "{hours} Std. {minutes} Min.",
  viewCourse: "Kurs ansehen",
  pageTitle: "Kurse von {organisation}",
  footer: "Online-Kurse von {organisation}",
  platform: {
    headline: "Kurse und Seminare von Bildungsanbietern",
    intro:
      "Lernen Sie online in Ihrem eigenen Tempo, bei Organisationen, die ihr Fach verstehen. Finden Sie einen Kurs oder lernen Sie die Anbieter kennen.",
    findProvider: "Anbieter finden",
    providerCount: "{count, plural, one {# Anbieter} other {# Anbieter}}",
    coursesHeading: "Kurse",
    providersHeading: "Bildungsanbieter",
    searchCourses: "Kurse durchsuchen",
    searchProviders: "Anbieter durchsuchen",
    noCourseMatch: "Kein Kurs passt zu Ihrer Suche.",
    noProviderMatch: "Kein Anbieter passt zu Ihrer Suche.",
    noProviders: "Noch hat kein Anbieter seine Seite veröffentlicht.",
    shown: "{shown} von {total}",
    more: "Mehr anzeigen",
    visit: "Zum Anbieter",
    ranking: "Wie Kurse und Anbieter hier sortiert sind",
    rankingTitle: "Reihenfolge im Katalog",
  },
  rankingPage: {
    intro: "Dies sind die wichtigsten Parameter, die die Reihenfolge der Kurse und Anbieter im Katalog bestimmen:",
    courses:
      "Die Kursliste zeigt alle veröffentlichten Kurse an, deren Titel, Zusammenfassung oder Anbietername den Suchbegriffen entspricht. Der zuletzt veröffentlichte Kurs steht an erster Stelle.",
    providers:
      "Die Liste der Anbieter zeigt veröffentlichte Anbieter, deren Name oder Slogan die Suchbegriffe enthält, in alphabetischer Reihenfolge.",
    home: "Wenn auf der Startseite der Katalog eines Anbieters angezeigt wird und keine Plattform-Einstellung vorliegt, wird der Anbieter mit den meisten öffentlichen Kursen angezeigt.",
    providerPage:
      "Auf der Seite eines einzelnen Anbieters erscheinen seine Kurse nach Veröffentlichungsdatum (neueste zuerst), seine Trainer in der vom Anbieter festgelegten Reihenfolge und seine öffentlichen Live-Sitzungen nach Beginn (bei Serien nach dem nächsten Termin).",
    ratings: "Bewertungen werden neben einem Kurs angezeigt, beeinflussen jedoch nicht die Reihenfolge.",
    paid: "Eine bessere Platzierung kann nicht gekauft werden. Die eigenen Angebote der Plattform werden nicht vor den Kursen der Anbieter platziert.",
    binding:
      "Maßgeblich ist Anhang F der Nutzungsbedingungen für Organisationen in englischer Sprache. Änderungen werden den Anbietern mindestens 15 Tage im Voraus angekündigt.",
    terms: "Lesen Sie die Nutzungsbedingungen für Organisationen.",
  },
  about: {
    heading: "Über {organisation}",
    contact: "Kontakt",
    website: "Website",
    email: "E-Mail",
    phone: "Telefon",
  },
  checkout: {
    open: "Buchen",
    title: "Ihre Buchung",
    summary: "Was Sie buchen",
    total: "Gesamtpreis: {price}",
    totalWithVoucher: "Gesamtpreis mit Ihrem Gutschein: {price}",
  },
  legal: {
    heading: "Rechtliches",
    title: "Rechtliches von {organisation}",
    intro:
      "Diese Texte stammen von {organisation}. Für die Nutzung der Academy selbst gelten deren Nutzungsbedingungen und Datenschutzerklärung.",
    none: "{organisation} hat hier noch keine Rechtstexte veröffentlicht.",
    opensExternal: "Öffnet die Seite von {organisation}",
    opensTermly: "Öffnet den Text von {organisation} bei Termly",
    opensOwn: "Öffnet den Text von {organisation}",
    onWebsite: "{organisation} auf der Website",
    updated: "Zuletzt geändert {date}",
    open: "Öffnen Sie {document}",
    back: "Zurück zu {organisation}",
    seller: "Anbieter: {organisation}",
    sellerPlatform: "Verkauf durch die Academy im Auftrag von {organisation}",
    trader:
      "{organisation} verkauft als Unternehmen. Es gelten Ihre Rechte als Verbraucher, auch das Widerrufsrecht, wo das Gesetz es vorsieht. {organisation} ist für den Kurs und für diese Rechte verantwortlich; die Academy betreibt die Plattform.",
    traderPlatform:
      "Die Academy verkauft als Unternehmen. Es gelten Ihre Rechte als Verbraucher, auch das Widerrufsrecht, wo das Gesetz es vorsieht. Die Academy ist dafür verantwortlich; {organisation} stellt den Kurs bereit.",
    traderSession:
      "{organisation} verkauft als Unternehmen. Es gelten Ihre Rechte als Verbraucher, auch das Widerrufsrecht, wo das Gesetz es vorsieht. {organisation} ist für den Termin und für diese Rechte verantwortlich; die Academy betreibt die Plattform.",
    traderSessionPlatform:
      "Die Academy verkauft als Unternehmen. Es gelten Ihre Rechte als Verbraucher, auch das Widerrufsrecht, wo das Gesetz es vorsieht. Die Academy ist dafür verantwortlich; {organisation} stellt den Termin bereit.",
    requirements:
      "Was Sie brauchen: einen aktuellen Webbrowser und eine Internetverbindung. Der Kurs läuft auch auf dem Smartphone.",
    contract: "Ihr Vertrag für diesen Kurs besteht mit {organisation}. Es gelten deren Bestimmungen:",
    contractPlatform:
      "Ihr Vertrag für diesen Kurs besteht mit der Academy; es gelten ihre Verkaufsbedingungen und ihre Widerrufsbelehrung. {organisation} stellt den Kurs bereit.",
    requirementsSession:
      "Was Sie brauchen: einen aktuellen Webbrowser und eine Internetverbindung. Der Termin läuft auch auf dem Smartphone.",
    contractSession: "Ihr Vertrag für diesen Termin besteht mit {organisation}. Es gelten deren Bestimmungen:",
    contractSessionPlatform:
      "Ihr Vertrag für diesen Termin besteht mit der Academy; es gelten ihre Verkaufsbedingungen und ihre Widerrufsbelehrung. {organisation} stellt den Termin bereit.",
    joining: "Beitritt zu {organisation}: Was {organisation} mit Ihren Daten tut, steht in ihren Datenschutzhinweisen.",
    platformTexts:
      "Für die Nutzung der Academy gelten die Nutzungsbedingungen und die Datenschutzerklärung der Academy.",
  },
  waiver: {
    content:
      "Ich verlange ausdrücklich, dass der Zugang sofort beginnt, noch vor Ablauf der 14-tägigen Widerrufsfrist. Mir ist bekannt, dass ich mein Widerrufsrecht verliere, sobald der Zugang beginnt.",
    service:
      "Ich verlange ausdrücklich, dass die Leistung vor Ablauf der 14-tägigen Widerrufsfrist beginnt. Widerrufe ich, zahle ich für das bis dahin Erbrachte; ist die Leistung vollständig erbracht, erlischt mein Widerrufsrecht.",
    consent:
      "Ich stimme ausdrücklich zu, dass {seller} vor Ablauf der 14-tägigen Widerrufsfrist mit der Bereitstellung der gekauften digitalen Kursinhalte beginnt.",
    acknowledge:
      "Mir ist bekannt, dass ich mein Widerrufsrecht verliere, sobald mit der Bereitstellung der digitalen Inhalte begonnen wird.",
  },
  trainers: {
    heading: "Unsere Trainer",
    at: "Trainer bei {organisation}",
    courses: "Kurse von {name}",
    noCourses: "Noch keine öffentlichen Kurse.",
  },
  course: {
    back: "Alle Kurse",
    whatsInside: "Das erwartet Sie",
    outlineEmpty: "Die Lektionen dieses Kurses werden gerade vorbereitet.",
    price: "Preis",
    oneTime: "Einmalige Zahlung",
    freeNote: "Kostenlose Teilnahme. Sie brauchen nur ein Konto.",
    securePayment: "Die Zahlung wird sicher über Stripe abgewickelt.",
  },
  register: {
    subtitle: "Damit melden Sie sich an und behalten Ihren Fortschritt im Blick.",
    name: "Ihr Name",
    submitPaid: "Registrieren und {price} bezahlen",
    haveAccount: "Sie haben bereits ein Konto?",
    signIn: "Anmelden",
    exists: "Mit dieser E-Mail-Adresse gibt es bereits ein Konto. Bitte melden Sie sich an, um fortzufahren.",
  },
  access: {
    joinWithAccount:
      "Sie sind angemeldet. Machen Sie mit Ihrem Konto als lernende Person bei {organisation} weiter: Die Organisation sieht Ihren Namen, Ihre E-Mail-Adresse und Ihren Fortschritt in ihren Kursen, sonst nichts.",
    joinButton: "Bei {organisation} weitermachen",
    youHaveIt: "Sie haben diesen Kurs.",
    open: "Kurs öffnen",
    join: "Kostenlos teilnehmen",
    joining: "Wird hinzugefügt …",
    buy: "Für {price} kaufen",
    vatIncluded: "Gesamtpreis inkl. MwSt.",
    vatByCountry: "Gesamtpreis inkl. MwSt. Der Steuersatz hängt von Ihrem Land ab.",
    vatNone: "Gesamtpreis. Der Verkäufer berechnet keine Umsatzsteuer.",
    redirecting: "Sie werden zur Zahlungsseite weitergeleitet …",
    paymentsUnavailable:
      "Online-Zahlung ist noch nicht verfügbar. Bitte wenden Sie sich an {organisation}, um diesen Kurs zu erhalten.",
    welcomeTitle: "Geschafft!",
    welcomeText: "Ihr Kurs ist bereit. Viel Freude beim Lernen!",
    start: "Kurs starten",
    confirming: "Ihre Zahlung wird bestätigt …",
    confirmingHint: "Das dauert meist nur wenige Sekunden. Bitte lassen Sie diese Seite geöffnet.",
    processingTitle: "Ihre Zahlung wird bearbeitet",
    processingText:
      "Manche Zahlungsarten dauern länger, manchmal einige Tage. Sie erhalten automatisch Zugang, sobald die Zahlung eingegangen ist.",
    goHome: "Zu meiner Startseite",
    cancelled: "Die Zahlung wurde abgebrochen und nichts wurde berechnet. Sie können es jederzeit erneut versuchen.",
    paidSignIn: "Vielen Dank für Ihre Zahlung! Melden Sie sich an, um Ihren Kurs zu öffnen.",
  },
  events: {
    heading: "Kommende Live-Termine",
    meta: "{minutes} Min. · mit {host}",
    seatsLeft: "{count, plural, one {Noch # Platz frei} other {Noch # Plätze frei}}",
    full: "Ausgebucht",
    notFound: "Diesen Termin gibt es nicht (mehr), oder der Einladungslink ist nicht mehr gültig.",
    kicker: "Live-Termin",
    about: "Worum es geht",
    noDescription: "Noch keine Beschreibung.",
    when: "Wann",
    duration: "Dauer",
    minutes: "{count, plural, one {# Minute} other {# Minuten}}",
    host: "Leitung",
    course: "Kurs",
    places: "Plätze",
    privacy:
      "Sie nehmen im Browser teil, ohne Installation. Bild und Ton laufen über den eigenen Medienserver der Organisation; ob Sie Ihre Kamera einschalten, entscheiden Sie selbst.",
    ended: "Dieser Termin ist vorbei.",
    registered: "Sie sind angemeldet. Die Details und einen Kalendereintrag haben wir Ihnen per E-Mail geschickt.",
    joinNow: "Jetzt teilnehmen",
    openRoom: "Zum Warteraum",
    cancel: "Anmeldung zurückziehen",
    register: "Anmelden",
    registerTitle: "Anmelden",
    registerSubtitle: "Legen Sie Ihr Konto an: Damit nehmen Sie teil und finden den Termin später wieder.",
    book: "Zahlungspflichtig buchen ({price})",
    registerSubmitPaid: "Konto anlegen und {price} bezahlen",
    paymentsUnavailable:
      "Online-Zahlung ist noch nicht verfügbar. Bitte wenden Sie sich an {organisation}, um diesen Termin zu buchen.",
    replay: "Aufzeichnung",
    replaySignIn: "Anmelden, um die Aufzeichnung anzusehen",
    recorded: "Dieser Termin wird aufgezeichnet.",
    seriesDates: "{count, plural, other {Alle # Termine}}",
    seriesOneRegistration: "Eine Anmeldung gilt für alle Termine.",
    cancelled: "Dieser Termin wurde abgesagt.",
  },
  consent: {
    notice:
      "Mit der Buchung erhält {organisation} Ihren Namen, Ihre E-Mail-Adresse und Ihren Fortschritt in dem, was Sie buchen; nichts aus anderen Organisationen.",
  },
  shared: {
    title: {
      course: "Was {organisation} für diesen Kurs erhält",
      event: "Was {organisation} für diese Live-Sitzung erhält",
      class: "Was {organisation} für diese Klasse erhält",
    },
    items: {
      identity: "Ihr Name und Ihre E-Mail-Adresse, Beitrittsdatum und letzte Anmeldung",
      bookings: "Ihre Buchungen und Zahlungen",
      progress: "Ihr Fortschritt in den Lektionen",
      quizzes: "Ihre Quizantworten und -ergebnisse sowie die daraus abgeleiteten Kompetenzbewertungen",
      submissions: "Ihre Abgaben inklusive Noten und Feedback",
      labs: "Ihr Code und dessen Ausführung in den Programmierübungen",
      modules: "Was die Kurspakete und externen Inhalte melden, wie z. B. Punktestände und Abschluss",
      policies: "Ihre Zustimmung zu den Richtlinien",
      live: "Ihre Anmeldung und Teilnahme an Live-Sitzungen, Ihre Chat-Nachrichten und – bei aktivierten Untertiteln – das, was Sie sagen",
      class:
        "Ihr Platz in der Klasse: Trainer und andere Lernende dort sehen Ihren Namen und Ihr Bild, Trainer auch, was Sie dort abgeben",
      mentoring:
        "Wenn Sie betreut werden: Aufgaben, Meilensteine und der Titel Ihres Mentoring-Bereichs sowie die Themen Ihrer Termine (Nachrichten, Dateien und Notizen bleiben zwischen Ihnen und Ihrem Mentor)",
      certificate: "Ihr Zertifikat nach Abschluss des Kurses",
      rating: "Ihre Bewertung oder Ihr Kommentar",
      forwarding: "{organisation} leitet Anmeldungen, Abschlussdaten und Zertifikate an die eigenen Systeme weiter",
    },
    notShared:
      "Nicht weitergegeben: Ihre Unterhaltungen mit dem KI-Lernbegleiter, was Sie ihm über sich sagen und wie viel Sie ihn nutzen, Ihre Anmeldung, Ihre privaten Notizen und Nachrichten und Ihr Lernen bei anderen Organisationen.",
  },
} satisfies Widen<typeof en>;
