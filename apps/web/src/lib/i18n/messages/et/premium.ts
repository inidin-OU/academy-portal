// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/premium";
import type { Widen } from "../../types";

export default {
  title: "Pro",
  subtitle:
    "Academy on tasuta, koos tehisintellektiga. Pro lisab kuu- või aastatasu eest funktsioone, et õppida paremini korraldatult ja isikupärasemalt.",
  what: "Pro õppijatele",
  activeBadge: "Pro-pakett on aktiivne",
  freeBadge: "Tasuta",
  features: {
    planner: "Isiklik õppeplaneerija eesmärkide, nädalaplaani ja meeldetuletustega",
    ownDocuments: "Teie dokumendid AI-õppekaaslases",
    flashcards: "Õppekaardid intervallkordamisega",
    insights: "Isiklik õppestatistika kõigis teie organisatsioonides",
    lab: "Labor: reaalajas eelvaatega veebilehed ja teie enda programmid, salvestatud koos versioonidega",
  },
  notEligible: "Kui õpite organisatsiooni kaudu, otsustab see, millised funktsioonid on teile kättesaadavad.",
  manual: "Platvormi meeskond andis teile Pro.",
  manualUntil: "Platvormi meeskond andis teile Pro kuni {date}.",
  yourPlan: "Teie Pro-pakett: {price} {interval}",
  per: {
    month: "kuus",
    year: "aastas",
  },
  plans: {
    month: "Igakuine",
    year: "Iga-aastane",
  },
  trialUntil:
    "Tasuta prooviperiood kuni {date}. Kui te tellimust enne seda ei lõpeta, algab tasuline tellimus ja selle eest võetakse tasu.",
  renews: "Uuendatakse {date}.",
  pastDue:
    "Viimane makse ebaõnnestus. Stripe proovib uuesti; uuendage oma kaardiandmeid portaalis, et Pro-pakett jätkuks.",
  endsOn: "Leping lõpetatud: Pro lõpeb {date}. Rohkem tasu ei võeta.",
  ended: "Teie tellimus on lõppenud.",
  resume: "Jäta Pro alles",
  cancel: "Lõpeta",
  cancelConfirm: "Kas soovite Pro lõpetada? See jääb aktiivseks kuni {date} ja lõpeb siis; rohkem tasu ei võeta.",
  portal: "Arved ja makseviis",
  cancelRule:
    "Kuupakett: saate selle lõpetada igal ajal kuni uuendamisele eelneva viimase päevani; lõpetamine jõustub makstud kuu lõpus. Aastapakett: kehtib aasta, seejärel jätkub igakuiselt ja selle saab lõpetada iga kuu. Pärast uuendamist tuleb tasuda uue kuu eest.",
  unavailable: "Pro'd ei saa veel tellida. Palun proovige hiljem uuesti.",
  choose: "Valige oma pakett",
  trial:
    "Proovige tasuta {days} päeva. Seejärel {price} {interval}, kui te tellimust prooviperioodi jooksul ei lõpeta.",
  noTrial: "Teil oli juba tasuta prooviperiood: tellimus algab kohe.",
  accept:
    "Nõustun <terms>Pro tingimustega</terms> ja olen teadlik, et tellimus uueneb automaatselt, kuni ma selle lõpetan.",
  startTrial: "Alusta tasuta prooviperioodi",
  buy: "Telli Pro",
  stripe: "Maksate Stripe’i turvalisel lehel; Academy ei näe kunagi teie kaardiandmeid.",
  yearThen:
    "Kehtib kuni {date}, seejärel jätkub igakuiselt hinnaga {price} ja selle saab lõpetada iga kuu. Lõpetada saate kuni {date}.",
  yearNote: "Esimene aasta on fikseeritud, seejärel {price} kuus, lõpetatav iga kuu.",
  terminate: {
    cancelTitle: "Lõpeta lepingud siin",
    withdrawTitle: "Taganen lepingust",
    kinds: {
      cancel: "Lepingu lõpetamine",
      withdraw: "Lepingust taganemine",
    },
    cancelIntro: "Lõpetage oma Pro tellimus. Seejärel näete kinnituslehte ja kinnitame kättesaamist e-postiga.",
    withdrawIntro:
      "14 päeva jooksul pärast tellimist võite Pro lepingust põhjust esitamata taganeda. Pro lõpeb kohe ja saate makstud summa tagasi.",
    contract: "Leping",
    account: "Teie konto",
    ticket: "Midagi muud või ei tea, milline leping?",
    openTicket: "Avage pilet",
    contractLabel: "Millise lepingu kohta on tegemist?",
    contracts: {
      premium: "Academy Pro",
      organisation: "Ost organisatsioonilt: kursus, kursuse tellimus, otsetund või mentorlus",
      academy: "Tellimuskursus või punktipakett Academylt",
    },
    reference: "Milline leping täpselt (valikuline)",
    referenceHint: "Organisatsioon, kursus või tellimuse number. Edastame teie avalduse lepingu müüjale.",
    cancelIntroOther: "Lõpetage leping. Seejärel näete kinnituslehte ja kinnitame kättesaamist e-postiga.",
    withdrawIntroOther:
      "Tavaliselt saate 14 päeva jooksul pärast lepingu sõlmimist lepingust põhjust esitamata taganeda. Digitaalse sisu puhul, mille kohest saamist te soovisite, võib taganemisõigus olla lõppenud. Edastame teie avalduse lepingu müüjale.",
    type: "Lõpetamise liik",
    ordinary: "Lepingu korraline lõpetamine",
    extraordinary: "Lepingu erakorraline lõpetamine mõjuval põhjusel",
    when: "Lepingu korraline lõpetamine jõustub järgmisel võimalikul kuupäeval: makstud perioodi lõpus.",
    reasonRequired: "Erakorralise lõpetamise mõjuv põhjus",
    reasonOptional: "Põhjus (vabatahtlik)",
    next: "Jätka",
    check: "Palun kontrollige oma avaldust",
    what: "Avaldus",
    who: "Nimi ja e-post",
    whenLabel: "Jõustub",
    next_possible: "järgmisel võimalikul kuupäeval",
    confirmCancel: "Lõpeta kohe",
    confirmWithdraw: "Kinnitan taganemise",
    back: "Tagasi",
    other: "Lepingu võite lõpetada või sellest taganeda ka e-kirjaga aadressil {email}.",
    withdrawalInfo: "Taganemisõigus ja näidisvorm",
    received: "Kätte saadud",
    endsOn: "Pro lõpeb",
    endedOn: "Pro lõppes",
    refund: "Tagasimakse",
    done: {
      cancelled: "Teie lepingu lõpetamise avaldus on kätte saadud",
      withdrawn: "Teie taganemisavaldus on kätte saadud",
      already_ended: "Teie avaldus on kätte saadud: teie tellimus on juba lõppenud",
      not_found: "Teie avaldus on kätte saadud",
      late_withdrawal: "Teie taganemisavaldus on kätte saadud",
      received: "Teie avaldus on kätte saadud",
    },
    review: "Meie meeskond kontrollib seda ja võtab teiega ühendust e-posti teel.",
    mailed:
      "Oleme saatnud selle kinnituse teie konto e-posti aadressile. Võite selle lehe ka salvestada või välja printida.",
    receivedHint:
      "Kui aadress kuulub meie süsteemis olevale kontole, saadetakse kinnitus sinna; seal on näha, kes teie avaldust menetleb. Võite selle lehe ka tõendina salvestada või välja printida.",
    notFoundHint:
      "Selle aadressiga ei leitud ühtegi kehtivat Pro-lepingut. Kui teil on selline leping, palun kirjutage aadressile {email}. Võite selle lehe tõendina salvestada või välja printida.",
    print: "Salvesta või prindi",
  },
  aiFree:
    "AI-õppekaaslane, harjutusküsimused ja kogukonna postituste tõlkimine on kõigile tasuta, kuni {count} AI-päringut päevas.",
  reworking:
    "Pro-paketti pannakse praegu uuesti kokku: funktsioonid, mis aitavad õppida paremini korraldatult ja isiklikumalt, nagu õppeplaneerija, oma dokumendid õppekaaslases, õppekaardid ja isiklik õppestatistika. Anname teada, kui see algab.",
} satisfies Widen<typeof en>;
