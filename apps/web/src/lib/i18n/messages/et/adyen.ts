// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/adyen";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Adyen",
    about:
      "Platvorm kannab teie osa turuplatsi müügist Adyeni kaudu teie pangakontole. Avage oma konto Adyenis üks kord: Academy alustab avamist teie müüja andmete põhjal ja teie lõpetate selle Adyeni registreerimislehel, kus Adyen kontrollib teie organisatsiooni ja selle pangakontot.",
    aboutAgency:
      "Teie organisatsioon müüb ise: ostjad maksavad Adyeni kaudu, teie osa läheb otse teie Adyeni saldokontole ja platvorm võtab endale komisjonitasu; väljamaksed lähevad teie pangakontole. Avage oma konto Adyenis üks kord: Academy alustab avamist teie müüja andmete põhjal ja teie lõpetate selle Adyeni registreerimislehel.",
    platformMissing: "Platvorm ei ole veel Adyenit seadistanud.",
    connected: "avatud",
    notConnected: "ei ole avatud",
    sellerMissing: "Adyen vajab esmalt teie müüja andmeid: {fields}. Sisestage need jaotises „Müüja andmed“.",
    start: "Ava konto Adyenis",
    continue: "Jätka Adyenis",
    paymentsOn: "Võtab makseid vastu: jah",
    paymentsOff: "Võtab makseid vastu: veel mitte",
    payoutsOn: "Väljamaksed teie pangakontole: jah",
    payoutsOff: "Väljamaksed teie pangakontole: veel mitte",
    verification: "kinnitamine: {status}",
    problems: "Adyen vajab veel: {problems}",
    ready: "Valmis: maksed ja väljamaksed toimuvad Adyeni kaudu.",
    checked: "Adyenis kontrollitud {date}",
    back: "Tagasi Adyenist. Allpool olev staatus loetakse uuesti Adyenist.",
    disconnect: "Unusta konto",
    disconnectConfirm:
      "Kas unustada teie Adyeni konto Academys? Müük ja väljamaksed Adyeni kaudu peatuvad, kuni konto uuesti avatakse. Konto ja selle saldo jäävad Adyenisse.",
  },
  own: {
    title: "Adyen (teie enda konto)",
    about:
      "Müüge oma Adyeni kauplejakonto kaudu: ostjad maksavad Teile otse Adyeni makselehel, platvorm ei võta teenustasu ja Academy väljastab arved Teie nimel. Kursustepakette, tellimusi ega arve alusel maksmist Adyeni puhul ei pakuta.",
    notConnected: "Ei ole ühendatud",
    notReady: "veel pole valmis",
    ready: "valmis",
    test: "Adyeni test",
    merchant: "Müüja konto: {name}",
    key: "API-võti, mis lõpeb {hint}",
    checked: "Adyeniga kontrollitud {date}",
    webhookTitle: "Veebihook teie kliendikontol",
    webhookHow:
      "Adyeni kliendikeskuses looge rubriigis „Arendajad → Webhookid“ standardne webhook selle aadressiga ja sündmustega {events}. Genereerige seal selle HMAC-võti ja sisestage see allpool. Seejärel saatke webhooki lehelt testteade.",
    webhookUrl: "Veebihooki aadress",
    webhookChecked: "Viimane allkirjastatud webhook saadi {date}.",
    webhookWaiting: "Allkirjastatud webhooki pole veel saabunud. Enne selle saabumist ei saa te Adyeni kaudu müüa.",
    webhookRefresh: "Uuenda",
    klarna: "Klarna on minu Adyeni kontol sisse lülitatud",
    klarnaHint: "Lülitage Klarna esmalt Adyenis sisse. Seejärel näevad ostjad seda Adyeni makselehel.",
    credentialsHint:
      "Kauplejakonto ja API-võti (millega on seoses roll „Checkout”) asuvad kliendikeskuse jaotises „Arendajad” → „API-autentimisandmed”. Need on krüpteeritult salvestatud ja neid sisestatakse ainult siin.",
    merchantAccount: "Müüja konto",
    apiKey: "API-võti",
    hmacKey: "Webhooki HMAC-võti",
    useLive: "See on live-konto",
    livePrefix: "Tegelik URL-i eesliide",
    livePrefixHint:
      "Näidatud teie kliendikontos rubriigis „Arendajad“ → „API-URL-id“, näiteks 1797a841fbb37ca7-YourCompany.",
    save: "Kontrollige ja salvesta",
    cancel: "Tühista",
    change: "Muutke autentimisandmeid",
    connect: "Sisestage autentimisandmed",
    disconnect: "Unusta konto",
    disconnectConfirm:
      "Kas soovite oma Adyeni konto Academyst eemaldada? See kustutab konto autentimisandmed Academys ja uued ostud makstakse jälle Stripe'i kaudu. Konto ise jääb Adyenisse. Selle webhooke enam vastu ei võeta, nii et seal hiljem tehtud tagasimaksed ei jõua enam Academysse.",
  },
} satisfies Widen<typeof en>;
