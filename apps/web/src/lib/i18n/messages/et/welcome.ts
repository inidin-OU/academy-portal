// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/welcome";
import type { Widen } from "../../types";

export default {
  skip: "Jäta vahele",
  back: "Tagasi",
  next: "Järgmine",
  notSure: "Ei ole veel kindel – tutvusta mulle portaali",
  done: "Alustame",
  openHelp: "Ava abi",
  hello: {
    title: "Tere tulemast, {name}!",
    admin: "Siin haldate seda Academyt: inimesi, seadeid, müüki ja ühendatud teenuseid.",
    adminInternal: "Siin haldate seda Academyt: inimesi, seadeid ja ühendatud teenuseid.",
    instructor:
      "Siin õpetate: loote kursusi, salvestate videoid, viite läbi otsetunde ja jälgite, kuidas teie õppijatel läheb.",
    learner: "Siin õpite: teie kursused, otsetunnid, AI-õppekaaslane ja inimesed, kellega koos õppida.",
    learnerNoCompanion: "Siin õpite: teie kursused, otsetunnid ja inimesed, kellega koos õppida.",
    intro:
      "Hetke pärast näitame teile, kus kõik asub. Saate selle igal ajal vahele jätta ja uuesti avada menüüst „Abi“.",
  },
  notice: {
    title: "Enne alustamist",
    dialogTitle: "Enne jätkamist",
    text: "Palun ärge sisestage tundlikku teavet enda ega teiste kohta, näiteks tervise, usutunnistuse või poliitiliste vaadete kohta. See kehtib nii vestluste puhul AI-õppekaaslase või mentoriga kui ka postituste, sõnumite ja tugipäringute puhul.",
    ai: "Kõik, mida te AI-funktsioonidesse sisestate, lahkub Academyst ja läheb vastuse andvale AI-teenusepakkujale, kes töötleb seda andmetöötluslepingu alusel.",
    privacy: "Lugege privaatsuspoliitikat",
    understood: "Mõistan",
    continue: "Jätka",
    signOut: "Välju",
  },
  goal: {
    title: "Mida soovite esimesena teha?",
    hint: "Valige üks – viime teid sinna lõpus. Kõik muu saate teha hiljem.",
  },
  about: {
    title: "Veidi teist",
    hint: "Valikuline. AI-õppekaaslane kasutab seda, et kohandada selgitusi sobivale tasemele. Saate seda igal ajal muuta jaotises „Minu konto“.",
    hintNoCompanion:
      "Valikuline. See aitab kohandada selgitusi sobivale tasemele. Saate seda igal ajal muuta jaotises „Minu konto“.",
    level: "Kui hästi tunnete oma teemat?",
    levelNone: "Ma ei tahaks öelda",
    interests: "Mis teid huvitab?",
    interestsHint: "Näiteks: esmaabi töökohal, meeskonna juhtimine, Excel.",
  },
  tour: {
    title: "Academy ülesehitus",
    learn: {
      title: "Õppimine (vasakpoolne menüü)",
      text: "Minu kursused, otsetunnid, AI-õppekaaslane, mentorlus ja rühmad.",
      textNoCompanion: "Minu kursused, otsetunnid, mentorlus ja rühmad.",
    },
    teach: {
      title: "Õpetamine",
      text: "Kursused, mida loote ja redigeerite, Stuudio, klassid ja ülevaade õppijate edusammudest.",
    },
    studio: {
      title: "Stuudio",
      text: "Salvestage ekraani või kaamera pilti, koostage esitlusi, looge AI-avatarivideoid ning tõlkige tekste ja dokumente.",
    },
    manage: {
      title: "Haldus",
      text: "Inimesed ja rollid, teie organisatsioon, müük ja maksed, integratsioonid ja turvalisus.",
      textInternal: "Inimesed ja rollid, teie organisatsioon, integratsioonid ja turvalisus.",
    },
    search: {
      title: "Otsing (ülaosas)",
      text: "Leidab kursused, õppetunnid ja videotes öeldu. Klahvikombinatsioon Ctrl+K viib sinna igalt poolt.",
    },
    account: {
      title: "Teie pilt (ülemises paremas nurgas)",
      text: "Profiil, sisselogimine ja turvalisus, AI-assistendid, teie andmed, keel ja väljalogimine.",
    },
    help: {
      title: "Abi (menüü allosas)",
      text: "Iga lehe pildiga samm-sammult juhendid ja veel kord see sissejuhatus.",
    },
  },
  goals: {
    "start-course": {
      title: "Alusta oma kursust",
      text: "Teie pooleli jäänud kursused.",
      go: "Mine oma kursustele",
    },
    "ask-ai": {
      title: "Küsi AI-õppekaaslaselt",
      text: "Küsimused oma kursuse kohta igal ajal.",
      go: "Küsi AI-õppekaaslaselt",
    },
    live: {
      title: "Osale otsetunnis",
      text: "Planeeritud otsetunnid teie koolitajatega.",
      go: "Vaata otsetunde",
    },
    mentoring: {
      title: "Leia mentor",
      text: "Broneerige aeg kogenud inimese juurde.",
      go: "Leia mentor",
    },
    groups: {
      title: "Õpi koos teistega",
      text: "Rühmad, kus jagatakse märkmeid ja arutletakse.",
      go: "Mine rühmadesse",
    },
    "create-course": {
      title: "Loo kursus",
      text: "Moodulid, õppetunnid, testid ja videod.",
      go: "Loo kursus",
    },
    record: {
      title: "Salvesta video",
      text: "Ekraan, kaamera või mõlemad otse brauseris.",
      go: "Ava salvestaja",
    },
    presentation: {
      title: "Loo esitlus",
      text: "Slaidid lõuendil või üles laaditud PDF- või PowerPoint-fail.",
      go: "Ava esitlused",
    },
    class: {
      title: "Loo klass",
      text: "Rühmitage õppijad ja määrake neile kursused koos tähtaegadega.",
      go: "Mine klassidesse",
    },
    invite: {
      title: "Kutsu oma meeskond",
      text: "Lisage koolitajaid ja õppijaid ükshaaval või loendist.",
      go: "Kutsu inimesi",
    },
    organisation: {
      title: "Seadista oma organisatsioon",
      text: "Nimi, kataloogi aadress ja kuvamine.",
      go: "Ava organisatsiooni seaded",
    },
    sell: {
      title: "Müü kursusi veebis",
      text: "Stripe'i ühendamine, hindade määramine, kataloogi avaldamine.",
      go: "Seadista müük",
    },
    integrations: {
      title: "Ühenda teenused",
      text: "DeepL, HeyGen, Synthesia, LiveAvatar, õppeplatvormid.",
      go: "Ava integreerimised",
    },
  },
} satisfies Widen<typeof en>;
