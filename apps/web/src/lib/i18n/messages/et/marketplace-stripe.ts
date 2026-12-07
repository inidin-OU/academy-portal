// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/marketplace-stripe";
import type { Widen } from "../../types";

export default {
  title: "Väljamaksed Stripe'i kaudu",
  about:
    "Platvorm kannab teie turuosa teie enda Stripe’i kontole. Ühendage see Stripe’iga üks kord: Stripe kontrollib teie isikut ja salvestab teie pangakonto andmed; seejärel teeb väljamakseid teie panka oma ajakava järgi.",
  aboutAgency:
    "Teie organisatsioon müüb ise: ostjad maksavad teie enda Stripe’i kontole ja platvorm peab makse käigus kinni oma komisjonitasu. Ühendage konto üks kord Stripe’i kaudu: Stripe kontrollib teie isikut ja salvestab teie pangakonto andmed; seejärel teeb see väljamakseid teie panka oma ajakava järgi.",
  ready: "valmis",
  notReady: "veel mitte valmis",
  platformMissing: "Platvorm ei ole veel oma Stripe’i kontot ühendanud.",
  chargesOn: "Võtab makseid vastu: jah",
  chargesOff: "Võtab makseid vastu: veel mitte",
  transfersOn: "Saab väljamakseid platvormilt: jah",
  transfersOff: "Saab väljamakseid platvormilt: veel mitte",
  payoutsOn: "Teeb väljamakseid teie pangakontole: jah",
  payoutsOff: "Teeb väljamakseid teie pangakontole: veel mitte",
  due: "Stripe vajab teilt veel andmeid ({count}).",
  checked: "Stripe’is kontrollitud: {date}",
  connect: "Ühenda Stripe’iga",
  continue: "Jätka Stripe’is",
  update: "Uuenda andmeid Stripe’is",
  dashboard: "Ava oma Stripe’i juhtpaneel",
  provider: "Väljamakse teenus",
  providerHint: "Kui platvorm pakub mitut võimalust, valige, kuidas teie organisatsioonile makstakse.",
  providerAuto: "Automaatselt (kui Stripe on valmis, muidu järgmine)",
  providerNames: {
    stripe: "Stripe Connect",
    mollie: "Mollie Connect",
    mangopay: "Mangopay",
    adyen: "Adyen for Platforms",
    viva: "Viva.com",
    manual: "Käsitsi: aruanded ja väljamaksefail",
  },
} satisfies Widen<typeof en>;
