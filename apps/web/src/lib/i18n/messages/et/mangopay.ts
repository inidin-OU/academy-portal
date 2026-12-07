// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/mangopay";
import type { Widen } from "../../types";

export default {
  org: {
    title: "Mangopay",
    about:
      "Platvorm kannab teie turuplatsi osa Mangopay kaudu teie pangakontole. Avage oma konto Mangopays üks kord: autendite end seal, Mangopay kontrollib teie organisatsiooni ja te kinnitate oma pangakonto.",
    aboutAgency:
      "Teie organisatsioon müüb ise: ostjad maksavad Mangopay kaudu, platvorm võtab endale komisjonitasu ja teie osa laekub teie pangakontole. Avage oma konto Mangopays üks kord: autendite end seal, Mangopay kontrollib teie organisatsiooni ja te kinnitate oma pangakonto.",
    platformMissing: "Platvorm pole Mangopay veel seadistanud.",
    connected: "avatud",
    notConnected: "ei ole avatud",
    sellerMissing: "Mangopay vajab esmalt teie müüja andmeid: {fields}. Sisestage need jaotises „Müüja andmed“.",
    form: {
      title: "Avage Mangopay konto",
      intro:
        "Mangopay avab teie organisatsioonile konto, kasutades teie müüja andmeid ja teie seaduslikku esindajat. Esindaja andmed edastatakse ainult Mangopayle; Academy neid ei säilita. Konto avamisega nõustute Mangopay tingimustega.",
      type: "Organisatsiooni liik",
      types: {
        BUSINESS: "Äriühing",
        ORGANIZATION: "Ühing või sihtasutus",
        SOLETRADER: "Füüsilisest isikust ettevõtja",
        PARTNERSHIP: "Täisühing",
      },
      firstName: "Esindaja eesnimi",
      lastName: "Esindaja perekonnanimi",
      email: "Esindaja e-post",
      birthday: "Sünniaeg",
      nationality: "Kodakondsus (kaks tähte, nt DE)",
      residence: "Elukohariik (kaks tähte)",
      submit: "Ava konto ja autendi",
    },
    steps: {
      authenticate: "Autentige end Mangopays",
      verify: "Laske organisatsioon kontrollida",
      recipient: "Kinnitage oma pangakonto",
    },
    stepsAbout: {
      authenticate: "Esindaja kinnitab oma isiku Mangopay veebisaidil (link kehtib kümme minutit).",
      verify: "Mangopay kontrollib organisatsiooni ja selle dokumente oma lehtedel; see võib võtta paar päeva.",
      recipient:
        "Teie müüja andmetes olev IBAN muutub kontoks, millele Mangopay teeb väljamakseid; te kinnitate selle Mangopays.",
    },
    user: {
      ACTIVE: "Autenditud: jah",
      PENDING_USER_ACTION: "Autenditud: veel mitte",
    },
    verifiedOn: "Kinnitatud: jah",
    verifiedOff: "Kinnitatud: veel mitte",
    verification: "Kinnitamine: {status}",
    recipientOn: "Pangakonto on kinnitatud: jah",
    recipientOff: "Pangakonto kinnitatud: veel mitte",
    ready: "Valmis: maksed ja väljamaksed toimuvad Mangopay kaudu.",
    checked: "Mangopayst kontrollitud {date}",
    back: "Tagasi Mangopayst. Allpool olev seis loetakse uuesti Mangopayst.",
    disconnect: "Unusta konto",
    disconnectConfirm:
      "Kas unustada teie Mangopay konto Academys? Müük ja väljamaksed Mangopay kaudu peatuvad, kuni konto uuesti avatakse. Konto ja selle rahakotis olev raha jäävad Mangopaysse.",
  },
} satisfies Widen<typeof en>;
