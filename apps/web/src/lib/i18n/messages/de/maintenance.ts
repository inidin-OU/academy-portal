import type en from "../en/maintenance";
import type { Widen } from "../../types";

export default {
  title: "Die Academy wird gerade gewartet",
  body: "Wir arbeiten gerade an der Academy. Bis wir fertig sind, ist keine Anmeldung möglich; zu Beginn der Wartung wurden alle abgemeldet.",
  until: "Geplant bis {time}.",
  overrun:
    "Die Wartung dauert länger als geplant. Wir sind dran und geben die Academy wieder frei, sobald alles funktioniert.",
  checking: "Diese Seite prüft jede Minute, ob die Academy wieder da ist.",
  back: "Die Academy ist wieder erreichbar.",
  signIn: "Anmelden",
  noteLabel: "Vom Academy-Team",
  banner:
    "Geplante Wartung: von {from} bis etwa {until} ist die Academy nicht erreichbar, und zu Beginn werden alle abgemeldet.",
  hide: "Ausblenden",
  warning:
    "Die Wartung beginnt in {minutes} Minuten, um {time}. Bitte speichern Sie Ihre Arbeit: Was dann nicht gespeichert ist, geht verloren. Neue Kursgenerierungen, Lab-Sitzungen und Live-Sitzungen starten nach der Wartung.",
  understood: "Verstanden",
  dialog:
    "In 15 Minuten, um {time}, beginnt die Wartung und Sie werden abgemeldet. Was dann nicht gespeichert ist, geht verloren. Speichern Sie jetzt Ihre Arbeit oder melden Sie sich gleich ab.",
  signOutNow: "Jetzt abmelden",
  countdown: "Die Wartung beginnt in {left}: Sie werden abgemeldet. Speichern Sie jetzt Ihre Arbeit.",
} satisfies Widen<typeof en>;
