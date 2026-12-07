// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/viva";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Viva",
    about:
      "Platvorm maksab teie osa turuplatsi müügist välja Viva kaudu: väljamaksevoor kannab selle teie Viva kontole, kust see makstakse edasi teie pangakontole. Avage oma konto Vivas üks kord: Academy alustab avamist teie müüja andmete põhjal ja teie lõpetate selle Viva lehel, kus Viva teie organisatsiooni kontrollib.",
    aboutAgency:
      "Teie organisatsioon müüb ise: ostjad maksavad teile Viva kaudu ning Viva peab igast maksest kinni platvormi komisjonitasu ja edastab selle platvormile. Avage oma kauplejakonto Vivas üks kord platvormi kutse kaudu; Viva kontrollib seal teie organisatsiooni.",
    platformMissing: "Platvorm ei ole selleks veel Vivat seadistanud.",
    connected: "avatud",
    notConnected: "ei ole avatud",
    kindMismatch:
      "See Viva konto avati teise müügimudeli jaoks. Eemaldage see Academyst valikuga „Unusta konto“ ja avage seejärel uuesti.",
    sellerMissing: "Vival on esmalt vaja teie müüja andmeid: {fields}. Sisestage need jaotises „Müüja andmed“.",
    start: "Ava konto Vivas",
    continue: "Jätka Vivas",
    verifiedOn: "Viva on kinnitanud: jah",
    verifiedOff: "Viva on kinnitanud: veel mitte",
    paymentsOn: "Võtab makseid vastu: jah",
    paymentsOff: "Võtab makseid vastu: veel mitte",
    demo: "Viva demoversioonis ei tööta see kutseleht. Registreeruge demoversioonis ja sisestage seotud konto ID {id}.",
    checked: "Vivas kontrollitud {date}",
    ready: "Valmis: teie osa makstakse välja Viva kaudu.",
    readyAgency: "Valmis: ostjad maksavad teile Viva kaudu.",
    back: "Tagasi Vivast. Allpool olev staatus loetakse uuesti Vivast.",
    disconnect: "Unusta konto",
    disconnectConfirm:
      "Kas unustada teie Viva konto Academys? Müük ja väljamaksed Viva kaudu peatuvad, kuni konto uuesti avatakse. Konto ja selle saldo jäävad Vivasse.",
  },
  own: {
    title: "Viva (Teie enda konto)",
    about:
      "Müüge oma Viva kauplejakonto kaudu: ostjad maksavad otse Teile, platvorm ei võta teenustasu ja Academy väljastab arved Teie nimel. Sisestage oma konto andmed üks kord; Academy kontrollib neid Vivas ja seadistab Teie kontol oma makseallika. Kursustepakette, tellimusi ega arve alusel maksmist Viva puhul ei pakuta.",
    notConnected: "Ei ole ühendatud",
    notReady: "veel pole valmis",
    ready: "valmis",
    demo: "Viva'i demo",
    merchant: "Müüja ID: {id}",
    client: "Smart Checkouti klient: {id} (salasõna {hint})",
    sourceOn: "Makseallikas teie Viva-kontol: seadistatud",
    sourceOff: "Makseallikas teie Viva-kontol: veel seadistamata",
    checked: "Viva kontrollitud {date}",
    webhookTitle: "Teie Viva-dashboardis",
    webhookHow:
      "Valige Viva juhtpaneelil „Seaded“ → „API-juurdepääs“ → „Webhookid“ ja looge selle aadressiga webhook iga järgmise sündmuse jaoks: {events}. Viva kontrollib aadressi, kui Te selle salvestate.",
    webhookUrl: "Webhook-i aadress",
    webhookChecked: "Viva kontrollis aadressi {date}.",
    webhookWaiting: "Viva pole aadressi veel kontrollinud. Enne seda ei saa te Viva kaudu müüa.",
    webhookRefresh: "Uuenda",
    klarna: "Klarna on minu Viva-kontol sisse lülitatud",
    klarnaHint: "Lülitage Klarna esmalt Vivas sisse. Seejärel näevad ostjad seda Viva makselehel.",
    credentialsHint:
      "Need leiate oma Viva-dashboardist menüüst „Settings“ → „API Access“. Need on salvestatud krüpteeritult ja sisestatakse ainult siin.",
    merchantId: "Müüja ID",
    apiKey: "API-võti",
    clientId: "Smart Checkouti kliendi ID",
    clientSecret: "Smart Checkouti kliendi saladus",
    useDemo: "See on konto Viva demokeskkonnas (proovimiseks)",
    save: "Kontrollige ja salvesta",
    cancel: "Tühista",
    change: "Muutke autentimisandmeid",
    connect: "Sisestage autentimisandmed",
    disconnect: "Unusta konto",
    disconnectConfirm:
      "Soovite oma Viva kontot Academy'st eemaldada? See kustutab selle autentimisandmed Academy'st ning uued ostud makstakse jälle Stripe'i kaudu. Konto ise jääb Viva'sse. Hiljem seal tehtud tagasimaksed ei jõua enam Academy'sse.",
  },
} satisfies Widen<typeof en>;
