// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/mollie";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Mollie",
    about:
      "Platvorm kannab teie turuosa teie enda Mollie-kontole. Ühendage see üks kord: logige sisse Mollie-sse (või registreeruge seal) ja lubage platvormil suunata maksed sinna; Mollie teeb väljamakseid teie pangakontole.",
    aboutAgency:
      "Teie organisatsioon müüb ise: ostjad maksavad teie enda Mollie-kontole ja platvorm peab makse käigus kinni oma komisjonitasu. Ühendage see üks kord: logige Mollie’sse sisse (või registreeruge seal) ja lubage platvormil teie eest makseid vastu võtta.",
    aboutOwn:
      "Müüge oma Mollie-konto kaudu: ostjad maksavad sinna, Mollie kannab raha teie pangakontole ja platvorm ei võta tasu. Academy väljastab arved teie nimel. Ühendage see üks kord: logige Mollie'sse sisse (või registreeruge seal) ja lubage platvormil teie eest makseid vastu võtta.",
    klarna: "Klarna on minu Mollie-kontol aktiveeritud",
    klarnaHint:
      "Lülitage Klarna esmalt oma Mollie juhtpaneelil sisse. Ostjad sisestavad seejärel oma nime ja arveaadressi, mille Academy edastab Mollie'le ega säilita.",
    klarnaSaved: "Salvestatud.",
    subscriptionsHint:
      "Kursuste tellimuste müümiseks Mollie kaudu peate uuesti ühenduse looma: Mollie palub teil seejärel lubada ka kliente, volitusi ja tellimusi.",
    platformMissing: "Platvorm ei ole veel Mollie't seadistanud.",
    connected: "ühendatud",
    notConnected: "ühendamata",
    connect: "Ühenda Molliega",
    reconnect: "Ühenda uuesti",
    disconnect: "Katkesta ühendus",
    disconnectConfirm:
      "Kas soovite oma Mollie-konto ühenduse katkestada? Müük ja väljamaksed Mollie kaudu peatuvad, kuni te selle uuesti ühendate.",
    onboarding: {
      "needs-data": "Mollie vajab teilt veel andmeid.",
      "in-review": "Mollie kontrollib teie andmeid.",
      completed: "Mollie on teie andmed üle kontrollinud.",
    },
    paymentsOn: "Võtab makseid vastu: jah",
    paymentsOff: "Võtab makseid vastu: veel mitte",
    settlementsOn: "Teeb väljamakseid teie pangakontole: jah",
    settlementsOff: "Teeb väljamakseid teie pangakontole: veel mitte",
    checked: "Mollie’s kontrollitud: {date}",
    back: {
      done: "Teie Mollie-konto on ühendatud.",
      cancelled: "Ühendamine tühistati Mollie's.",
      error: "Ühendamine ei õnnestunud. Palun proovige uuesti.",
      taken: "See Mollie-konto on juba mõne teise organisatsiooniga ühendatud.",
      inUse:
        "Teie ühendatud Mollie-konto haldab endiselt kursuste ostmist, seega ei saa teine konto seda veel asendada.",
    },
  },
} satisfies Widen<typeof en>;
