// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/de.json, not this file.
import type en from "../en/ownProviders";
import type { Widen } from "../../types";

export default {
  title: "Anbieter für Ihr eigenes Konto",
  hint: "Neue Käufe werden über diesen Anbieter bezahlt. Für Kurspakete und Abonnements ist Stripe oder Mollie erforderlich, die Zahlung per Rechnung erfordert Stripe.",
  saved: "Anbieter gespeichert.",
  choose: "Wählen Sie einen Anbieter aus",
  providers: {
    stripe: "Stripe",
    mollie: "Mollie",
    viva: "Viva",
    adyen: "Adyen",
  },
  tax: {
    title: "Steuersätze für Ihre Rechnungen",
    about:
      "Academy stellt die Rechnungen für Ihre Verkäufe in Ihrem Namen aus. Dafür gelten diese Sätze, je Land des Käufers und Art des Verkaufs; * steht für jedes andere. Die Preise sind brutto: Die Steuer ist der Anteil des Satzes am Preis. Ohne eigene Sätze gelten die der Plattform.",
    none: "Keine eigenen Sätze: Es gelten die der Plattform.",
    country: "Land",
    kind: "Art",
    kinds: {
      any: "Alle",
      course: "Kurse",
      live: "Live-Termine",
      mentoring: "Mentoring",
    },
    rate: "Satz (%)",
    note: "Hinweis auf der Rechnung",
    add: "Satz hinzufügen",
    remove: "Entfernen",
    save: "Sätze speichern",
    saved: "Steuersätze gespeichert.",
  },
} satisfies Widen<typeof en>;
