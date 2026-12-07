import type en from "../en/marketplace-stripe";
import type { Widen } from "../../types";

export default {
  title: "Auszahlungen über Stripe",
  about:
    "Die Plattform zahlt Ihren Marktplatz-Anteil auf Ihr eigenes Stripe-Konto. Verbinden Sie es einmal über Stripe: Stripe prüft, wer Sie sind, und nimmt Ihr Bankkonto auf; danach zahlt Stripe nach seinem Rhythmus auf Ihre Bank aus.",
  aboutAgency:
    "Ihre Organisation verkauft selbst: Käufer zahlen an Ihr eigenes Stripe-Konto, die Plattform behält dabei ihre Provision ein. Verbinden Sie es einmal über Stripe: Stripe prüft, wer Sie sind, und nimmt Ihr Bankkonto auf; danach zahlt Stripe nach seinem Rhythmus auf Ihre Bank aus.",
  ready: "bereit",
  notReady: "noch nicht bereit",
  platformMissing: "Die Plattform hat ihr Stripe-Konto noch nicht verbunden.",
  chargesOn: "Nimmt Zahlungen an: ja",
  chargesOff: "Nimmt Zahlungen an: noch nicht",
  transfersOn: "Empfängt Auszahlungen der Plattform: ja",
  transfersOff: "Empfängt Auszahlungen der Plattform: noch nicht",
  payoutsOn: "Zahlt auf Ihre Bank aus: ja",
  payoutsOff: "Zahlt auf Ihre Bank aus: noch nicht",
  due: "Stripe braucht noch {count} Angaben von Ihnen.",
  checked: "Bei Stripe geprüft am {date}",
  connect: "Mit Stripe verbinden",
  continue: "Bei Stripe fortsetzen",
  update: "Angaben bei Stripe ändern",
  dashboard: "Ihr Stripe-Dashboard öffnen",
  provider: "Ausgezahlt über",
  providerHint: "Bietet die Plattform mehrere Wege an, wählen Sie, wie Ihre Organisation ausgezahlt wird.",
  providerAuto: "Automatisch (Stripe, sobald bereit, sonst der nächste Weg)",
  providerNames: {
    stripe: "Stripe Connect",
    mollie: "Mollie Connect",
    mangopay: "Mangopay",
    adyen: "Adyen for Platforms",
    viva: "Viva.com",
    manual: "Manuell: Abrechnungen und eine Auszahlungsdatei",
  },
} satisfies Widen<typeof en>;
