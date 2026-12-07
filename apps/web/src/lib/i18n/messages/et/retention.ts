// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/retention";
import type { Widen } from "../../types";

export default {
  title: "Andmete säilitamine",
  intro:
    "Määrake oma organisatsiooni säilitamisajad. Midagi ei aegu automaatselt enne, kui olete eelvaate kinnitanud ja puhastamise lubanud.",
  rules: "Säilitamiseeskirjad",
  active: "Automaatne puhastamine on lubatud",
  paused: "Automaatne puhastamine on peatatud",
  schedule:
    "Käivitatakse iga päev pärast kella 03:00 platvormi ajavööndis. Iga käivitus töötleb kuni 200 kirjet andmeallika kohta; ülejäänud kirjed järgnevad hilisemates käivitustes. Tühjad väljad tähendavad säilitamist ilma ajalise piiranguta.",
  keep: "Ei aegu",
  enable: "Luba automaatne puhastamine",
  preview: "Eelvaade",
  pause: "Peata kohe",
  previewExpires: "Eelvaade kehtib kuni {date}.",
  category: "Kategooria",
  eligible: "Kustutatav",
  protected: "Kaitstud",
  hold: "Kustutuskeeld",
  held: "Kustutuskeelu all",
  protectionHint:
    "Aktiivsed või endiselt vajalikud tõendid, viidatud salvestised ja ootel olevad tõendite läbivaatamised on kaitstud. Arvud on praegused hinnangud; sõltuvused ja kustutuskeelud kontrollitakse puhastamise käigus uuesti.",
  confirm:
    "Olen kontrollinud arve ja valitud perioode ning annan loa pöördumatule puhastamisele vastavalt nendele reeglitele.",
  save: "Kinnita ja salvesta",
  saved: "Salvestatud.",
  holds: "Kustutuskeelud",
  holdHint:
    "Kustutuskeelud kaitsevad kogu kategooriat või kõiki kategooriaid automaatse puhastamise ja selle failijärjekorra eest. Need ei asenda eraldi kontrolle kontode kustutamise, organisatsioonide kustutamise ega võtmete hävitamise puhul.",
  all: "Kõik kategooriad",
  reason: "Halduslik põhjus või viide",
  addHold: "Loo kustutuskeeld",
  noHolds: "Teil ei ole kehtestatud õiguslikke säilitamiskohustusi.",
  released: "Keeld lõpetatud {date}",
  releaseWarning: "Pärast keelu lõpetamist võivad kehtivad säilitamisreeglid asjaomased aegunud andmed kustutada.",
  confirmRelease: "Lõpeta kustutuskeeld",
  cancel: "Tühista",
  release: "Vaata keelu lõpetamine üle",
  runs: "Puhastamise ajalugu",
  pendingFiles: "{count, plural, one {# faili kustutamine on ootel} other {# faili kustutamine on ootel}}",
  runConfirm:
    "Käivitage kohe üks partii juba kinnitatud reeglite alusel. Kustutatavad andmed eemaldatakse pöördumatult.",
  run: "Käivita puhastus kohe",
  done: "Puhastamine lõpetatud.",
  noRuns: "Puhastuskäike pole veel toimunud.",
  date: "Kuupäev",
  liveRecordings: "Otseülekande salvestused",
  liveRecordingsHint:
    "Salvestuste säilitamise aeg pärast seansi lõppu. Osalejad näevad seda enne nõusoleku andmist; seejärel kustutatakse salvestus iga päev pärast kella 03:00 platvormi ajavööndis, isegi kui eespool nimetatud reeglid on välja lülitatud (hoidmine säilitab selle). Juba planeeritud seansid säilitavad oma säilitamisaja. Enne säilitamisaja kehtestamist tehtud salvestustel puudub säilitamisaja pikkus, kuni nende korraldaja selle määrab.",
  liveRecordingsDays: "Päevi pärast seanssi",
  liveRecordingsSave: "Säilitamisperiood",
  categories: {
    records: "Lõppenud koolitusvoorud",
    attemptContents: "Testide vastuste sisu",
    recordings: "Kasutamata otsetundide salvestised",
    chat: "Otsetundide vestlused",
    externalEvidence: "Aegunud välised tõendid",
    usageLogs: "Kasutus- ja õppelogid",
  },
  hints: {
    records:
      "Päevad pärast sulgemist. Avatud voorud, kehtivad tõendid ja aktiivse nõude viimane täitmine jäävad alles.",
    attemptContents:
      "Päevad pärast katset. Vastused ja lõpetatud/aegunud küsimuste hetktõmmised kustutatakse; punktisummad ja katsete arv jäävad alles.",
    recordings:
      "Päevad pärast salvestist ja otsetunni lõppu. Salvestist kaitsevad selle praegune kasutamine kursusel ja kursuse varasemad versioonid.",
    chat: "Päevad pärast otsetundide vestluste lõppu. Vestlused AI-õppekaaslasega kuuluvad ainult inimesele endale ja jäävad selle reegli alt välja, nagu ka otsesõnumid postkastis.",
    externalEvidence:
      "Päevad pärast loomist. Eemaldatakse ainult tagasi lükatud, ebaõnnestunud või aegunud tõendid, millel pole seotud koolitusvooru.",
    usageLogs:
      "AI kasutus, xAPI-logid ja lõpetatud cmi5-, Tin Can- ja H5P-registreeringute üksikasjalikud logid (nende lõpetamine säilib; avatud registreeringud jäävad alles); vähemalt 32 päeva, et säilitada praegune eelarveperiood. Muutumatu turvaauditi jälg säilib.",
  },
} satisfies Widen<typeof en>;
