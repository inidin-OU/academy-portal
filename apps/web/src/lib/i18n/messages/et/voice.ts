// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/voice";
import type { Widen } from "../../types";

export default {
  dictate: "Dikteeri",
  stop: "Peata ja kasuta seda, mida ma ütlesin",
  working: "Kõne tuvastamine…",
  listening: "Kuulan…",
  dismiss: "Sulge",
  readAloud: "Loe ette",
  stopReading: "Peata lugemine",
  readFailed: "Seda ei olnud võimalik ette lugeda. Palun proovige uuesti.",
  speechLimit: {
    self: "Assistendid räägivad teiega {language} keeles ainult siis, kui OpenAI või Azure loeb nende vastused ette. Kui kumbagi pole seadistatud, räägivad nad teiega inglise keeles.",
    person:
      "Assistendid räägivad selle inimesega {language} keeles ainult siis, kui teie organisatsiooni AI-pakkujate hulgas on kõne jaoks OpenAI või Azure. Muidu räägivad nad temaga inglise keeles.",
    people:
      "Assistendid räägivad {language} keeles ainult siis, kui teie organisatsiooni AI-pakkujate hulgas on kõne jaoks OpenAI või Azure. Muidu räägivad nad nende inimestega inglise keeles.",
    setup: "Ava AI-pakkujad",
  },
  errors: {
    minutes: "Tänased AI-ga rääkimise minutid on ära kasutatud.",
    denied: "Mikrofoni kasutamine ei ole lubatud. Lubage see oma brauseri seadetes selle veebisaidi jaoks.",
    noMic: "Mikrofoni ei leitud.",
    unsupported: "See brauser ei saa mikrofoni kaudu salvestada.",
    nothingHeard: "Midagi ei olnud kuulda. Rääkige pärast mikrofoni puudutamist.",
    notUnderstood: "Seda ei mõistetud. Palun proovige uuesti.",
    failed: "Kõnetuvastus ei vasta hetkel. Palun proovige uuesti.",
    limit:
      "Tänased AI-päringud on ammendunud või dikteerisite lühikese aja jooksul palju. Palun proovige hiljem uuesti.",
    unavailable: "Teie jaoks pole enam kõnetuvastust seadistatud.",
  },
  settings: {
    minutes: "AI-ga rääkimine täna: kasutatud {used} / {limit} minutit.",
    minutesUnlimited: "Täna AI-ga rääkimine: {used} minutit.",
    title: "Dikteerimine",
    available:
      "AI-sisestusväljadel on mikrofoni nupp: puudutage seda, rääkige ja teie öeldu kuvatakse tekstina. Salvestust ei säilitata.",
    aiNotOffered: "Teie organisatsioon ei paku teile AI-d, seega ei ole ka dikteerimist.",
    noRecognition:
      "Teie organisatsioon ei ole kõnetuvastust veel seadistanud, seega diktaadi funktsioon veel ei tööta. Haldurid saavad selle seadistada menüüs „Haldus“ → „Integratsioonid“ → „AI“.",
    noRecognitionPlatform: "Platvormil pole veel kõnetuvastust seadistatud, seega dikteerimisfunktsiooni pole.",
    autoSend: "Saada kohe pärast dikteerimist",
    autoSendHint: "Muidu ilmub tekst esmalt väljale ja saadate selle ise ära. Kehtib sellel seadmel.",
  },
  notice: {
    title: "Enne rääkimist",
    what: "See, mida te mikrofoni räägite, saadetakse teenusepakkujale {providers}, kes teisendab selle tekstiks või vastab teile.",
    whoseOrganisation: "Teie organisatsioon valis selle teenusepakkuja.",
    whosePlatform: "Platvorm valis selle teenusepakkuja.",
    live: "Reaalajas vestlus käib meie serverite kaudu: teenusepakkuja kuuleb teid, kuid ei näe teie IP-aadressi. Mõned teenusepakkujad asuvad väljaspool ELi, näiteks USA-s.",
    kept: "Portaal ei säilita teie salvestusi. Keelekursustel saate valida, kas soovite kõneproove 30 päevaks säilitada. Palun ärge öelge midagi, mida te kirja ei paneks.",
    avatar:
      "Reaalajas avatar töötab teenuses {providers} (USA). Kõik käib meie serverite kaudu, nii et ükski teenusepakkuja ei näe teie IP-aadressi. LiveAvatar ainult näitab avatari ega kuule teid; teie hääl läheb OpenAI-le, mis teisendab selle tekstiks ja vastab.",
    ownServer: "oma kõneserver",
    continue: "Jätka",
    privacy: "Privaatsusteade",
    who: "Kes teid kuuleb: {providers}.",
    showAgain: "Näita teadet",
  },
  recognition: {
    organisation: "Teie organisatsiooni kõnetuvastus",
    platform: "platvormi kõnetuvastus",
  },
  admin: {
    minutes: "Minutid päevas inimese kohta vestlusrežiimis",
    minutesHint: "Kui kaua iga kasutaja võib iga päev AI-ga rääkida. Tühi: piirangut pole.",
    saved: "Salvestatud.",
  },
  conversation: {
    title: "Vestlus",
    start: "Räägi õppekaaslasega",
    stop: "Lõpeta vestlus",
    runningIn: "Vestlus käib: {area}",
    back: "Tagasi",
    running: "Vestlus on käimas",
    listening: "Kuulan …",
    thinking: "Mõtlen …",
    speaking: "Räägin … (katkestamiseks lihtsalt rääkige)",
    ended: "Vestlus on lõppenud.",
    endedQuiet: "Vestlus lõppes, sest keegi ei rääkinud mõnda aega. Jätkamiseks puudutage peakomplekti ikooni.",
    stillThere: "Kas olete veel seal? Rääkige lihtsalt edasi, kui olete valmis.",
    voiceOff: "Vastus jätkub ainult kirjalikult.",
    minutesLeft: "Täna jäänud {left} min",
    agent: "Reaalajas vestlus",
    turns: "Vestlus kordamööda",
    live: "Reaalajas",
    liveFailed: "Reaalajas vestlus ei õnnestunud; vestlus jätkub vaheldumisi.",
    agentHint: "Reaalajas: mudel kuuleb ja räägib ise; ta ei vaata iga küsimuse puhul teie õppematerjale.",
  },
} satisfies Widen<typeof en>;
