// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/ai-functions";
import type { Widen } from "../../types";

export default {
  switches: {
    title: "Inimeste taset hindavad AI-funktsioonid",
    intro:
      "Need tehisintellekti funktsioonid hindavad isiku taset või annavad tagasisidet tema keeleoskusele. Taseme hindamine ja keelealane tagasiside on sisse lülitatud, kuni te need siin välja lülitate. Õpitulemused on välja lülitatud, kuni te need kinnitusega sisse lülitate. Kui funktsioon on välja lülitatud, ei saa seda keegi teie organisatsioonis kasutada ja portaal peidab selle.",
    placement: "Taseme määramine",
    placementHint:
      "Hinnatakse isiku keeleoskuse taset lühikese vestluse põhjal ning õpisoovi taset lühikese testi põhjal.",
    evidence: "Õpitulemused",
    evidenceHint:
      "Märgib ära, mida isik keeleharjutuse seansil suutis teha. Kui neid on piisavalt kogunenud, tõuseb tema tase keeleõppeprogrammis. Seda salvestatakse ainult nende isikute puhul, kes lülitavad selle keeleõppeprogrammis ise sisse, ning seda ei näidata kunagi kellelegi teisele. Väljas: seansid lõpevad ainult kokkuvõttega.",
    language_feedback: "Keeleline tagasiside",
    language_feedbackHint: "Tagasiside suuliste vastuste, lause häälduse ja keelevestluse kohta.",
    on: "Sisse",
    off: "Väljas",
    note: "Platvormi tasuta kasutajad, kes osalevad teie kursustel, kasutavad platvormi tehisintellekti; need lülitid ei kehti nende suhtes. See ei ole õigusnõuanne: kas funktsioon on ELi tehisintellekti määruse kohaselt kõrge riskiga, on kirjeldatud käsiraamatus.",
  },
  evidence: {
    title: "Lülita õpitulemuste andmed sisse",
    intro:
      "See hindab õppijaid automaatselt ja aja jooksul, mis on profiilide koostamine (GDPR artikkel 4 lõige 4). Enne selle aktiveerimist dokumenteerige, miks seda funktsiooni kasutatakse, millisel õiguslikul alusel ja kuidas riski klassifitseeritakse, sealhulgas kas ELi tehisintellekti seaduse kohaselt loetakse seda teie kasutuspiirkonnas kõrge riskiga tegevuseks ja kas on vaja teha andmekaitse mõju hindamine (GDPR artikkel 35). Tulemust võib kasutada üksnes isiku enda arendamiseks, mitte kunagi juurdepääsu, hindamiste ega töösuhte otsuste tegemiseks. See ei ole õigusnõuanne.",
    confirm:
      "Kinnitan, et meie organisatsioon on dokumenteerinud õpitulemuste eesmärgi, õigusliku aluse ja riskiklassifikatsiooni.",
    note: "Kus see on dokumenteeritud",
    noteHint:
      "Näiteks: töötlemistoimingute register, kanne nr 12; 3. novembri 2026. aasta riskianalüüs. Vähemalt 10 tähemärki. Säilitatakse lüliti juures ja auditeerimislogis.",
    switchOn: "Lülita sisse",
    documented: "Dokumenteeritud: {note} (kinnitatud {name} poolt {date})",
    someone: "haldur",
  },
  staffEstimate: {
    title: "Õppimise hinnangud oskuste maatriksis",
    intro:
      "Õppemudel hindab viktoriini vastuste ja harjutuste põhjal, kui hästi iga inimene oskust valdab. Teised näevad ainult seda osa, mida tehisintellekt ei ole kirjutanud ega hinnanud: administraatorid ja personaliosakond oskuste maatriksis, juhid oma alluvate puhul, koolitajad keskmisena kursuse analüütikas ning teie organisatsioon eksporditavates andmetes. See on sisse lülitatud, kuni te selle välja lülitate, kuid teised näevad seda alles siis, kui administraator või personaliosakond kinnitab, et teie organisatsioon ei kasuta seda oma töötajate tulemuslikkuse hindamiseks. Iga inimene näeb alati omaenda hinnangut.",
    shown: "Näidatakse administraatoritele, personaliosakonnale, juhtidele ja koolitajatele. Kinnitas {name} {date}.",
    unconfirmed: "Sisse lülitatud, kuid veel mitte kuvatud: keegi pole selle eesmärki kinnitanud.",
    off: "Väljalülitatud: keegi peale asjaomase isiku ei näe seda.",
    confirm:
      "Kinnitan, et meie organisatsioon ei kasuta õppimise hinnangut oma töötajate tulemuslikkuse või käitumise hindamiseks ega nende töösuhetega seotud otsuste tegemiseks (ELi tehisintellekti seadus, III lisa nr 4(b)). See teenib ainult nende õppimise eesmärki.",
    confirmHint: "Teie kinnitus salvestatakse lüliti juurde ja auditeerimisprotokolli koos teie nime ja ajaga.",
    show: "Kinnita ja näita",
    switchOff: "Lülita välja",
    someone: "haldur",
    note: "Väljalülitamine peidab hinnangud kõigilt peale asjaomase isiku; see ei kustuta neid ning iga isiku õppekava kasutab neid edasi. Ei ole õigusnõustamine.",
  },
  inform: {
    title: "Teavitage oma töötajaid",
    picked:
      "{count, plural, other {Teie töötajatele: # funktsiooni} one {Teie töötajatele mõeldud tekst: #. funktsioon}}",
    intro:
      "Teavitage inimesi enne, kui nad hakkavad tööl tehisintellekti funktsioone kasutama (ELi tehisintellekti määrus, artikli 26 lõige 7, kui see on kohaldatav). See tekst on koostatud käsiraamatu süsteemikaartide põhjal ja loetleb iga funktsiooni kohta, mida see töötleb ja kes selle saab: teie ühendatud teenusepakkujad. Märkige ära, mida teie organisatsioon kasutab, öelge, kellelt inimesed saavad küsida, seejärel kopeerige tekst ja kohandage seda. See ei ole õigusnõustamine.",
    include: "Tekstis mainitud funktsioonid",
    switchedOff: "väljalülitatud",
    contact: "Kellelt inimesed saavad küsida või kellele saavad oma vastuseisu teatada",
    contactPlaceholder: "nt personaliosakond, hr@example.com",
    textLabel: "Kopeeritav tekst",
    copy: "Kopeeri tekst",
    copied: "Kopeeritud.",
    text: {
      heading: "Tehisintellekt meie õppeplatvormis",
      intro: "Meie organisatsioon kasutab oma õppeplatvormis järgmisi tehisintellekti funktsioone:",
      item: "{name}: {does} Vastaja: {serves}.",
      processing: "Andmed: {data}. Vastuvõtjad: {recipients}.",
      recipientsLocal: "keegi väljaspool õppeplatvormi; see töötab oma serveril",
      recipientsNone: "teenusepakkuja veel puudub: selleks pole ühtegi ühendatud",
      recipientsUnknown: "teenusepakkujad, kellega oleme selleks ühenduse loonud",
      ownServer: "meie enda tehisintellekti server",
      processor:
        "Õppeplatvormi haldab meie jaoks {company}, kes tegutseb meie andmetöötlejana. Eespool nimetatud teenusepakkujad töötlevad andmeid oma andmetöötlemistingimuste kohaselt; nende privaatsuspoliitikas on märgitud, kus seda tehakse.",
      assesses:
        "Taseme määramine, õpitulemuste jälgimine ja keelealane tagasiside annavad hinnangu teie tasemele või kommenteerivad teie keeleoskust. Need on lähtepunktid teie enda harjutamiseks, mitte hinded: need ei määra juurdepääsu, ei anna hinnet ega mõjuta teie tööhõivet. Taseme määramine toimub ainult siis, kui te selle ise käivitate. Õpitulemused salvestatakse ainult siis, kui te lülitate selle ise keeleõppeprogrammis sisse.",
      data: "Kõik, mida te AI-funktsiooni sisestate või sellele ütlete, saadetakse AI-teenusepakkujale, kes sellele vastab. AI võib eksida: kontrollige olulisi vastuseid.",
      contact: "Küsimused või kui teil on vastuväiteid tehisintellekti funktsiooni suhtes: {contact}.",
      contactMissing: "[kellelt küsida]",
      more: "Iga funktsiooni kirjeldus leiate käsiraamatu lehelt „Tehisintellekti funktsioonid ja süsteemikaardid”.",
    },
    data: {
      input: "see, mida te sellele kirjutate või ütlete",
      conversation: "vestlus",
      course_material: "kursuse materjali väljavõtted",
      companion_notes: "süsteemi poolt teie õppimise kohta salvestatud märkmed, mida saate vaadata ja kustutada",
      level_goal: "Teie tase ja sessiooni eesmärk",
      weak_topics: "teemad, millega teil on raskusi",
      voice: "Teie hääl",
      speaking_tries: "Teie salvestatud kõnekatseid",
      answers: "teie viktoriini- ja harjutuste vastused",
      documents: "meie dokumendid, mida võite lugeda",
      chat_messages: "Teie sõnumid Teamsis või Slackis",
      brief_sources: "autori lühikokkuvõte ja allikad",
      board_slides: "tahvel või slaidid, millega töötate",
      media_input: "ülesanded, stsenaariumid ja tõlgitavad tekstid",
      open_questions: "otseülekandes vastamata jäänud küsimused",
      lab_workspace: "labori väljamõeldud kirjad, kohtumised, kontaktid ja failid, millega ta töötab",
    },
  },
  serves: {
    organisation: "meie organisatsiooni tehisintellekti pakkujad",
    platform: "platvormi tehisintellekti pakkujad",
    by_account: "meie organisatsiooni tehisintellekti pakkujad",
    local: "õppeplatvorm ise, ilma tehisintellekti pakkujata",
  },
  cards: {
    companion: {
      name: "Tehisintellekti õppekaaslane",
      does: "Vastab küsimustele kursuste ja õppetundide kohta, aitab planeerida, mida õppida, ning soovitab kursuseid.",
    },
    practice: {
      name: "Harjutusküsimused",
      does: "Koostab harjutusküsimusi teie nõrkade kohtade kohta kursuse materjalide põhjal. Vastuseid kontrollitakse salvestatud lahenduste alusel, mitte tehisintellekti abil.",
    },
    language_partner: {
      name: "Keelepartner",
      does: "Harjutab keeles vestlemist kirjalikult või häälega ning teeb iga seansi lõpus uute sõnadega kokkuvõtte.",
    },
    placement: {
      name: "Paigutus",
      does: "Hinnatakse isiku keeleoskuse taset lühikese vestluse põhjal ja õpisoovi taset lühikese küsitluse põhjal, kuid seda tehakse ainult siis, kui isik selle alustab. Tulemus määrab ainult tema isikliku harjutustaseme.",
    },
    evidence: {
      name: "Õppimise tõendid",
      does: "Märgib, mida isik keeleharjutuse sessiooni jooksul suutis. Kui neid on piisavalt kogunenud, tõuseb tema tase keeleõppeprogrammis. Ainult neile, kes selle ise sisse lülitavad; neile privaatne.",
    },
    language_feedback: {
      name: "Keeleline tagasiside",
      does: "Annab tagasisidet kõneülesannete suuliste vastuste, lause häälduse ja keelekõneluse järel.",
    },
    speech: {
      name: "Kõnesisestus ja -väljund",
      does: "Muudab kõne tekstiks dikteerimise ja vestluste jaoks ning loeb tekste valjusti ette.",
    },
    knowledge: {
      name: "Teadmiste allikad",
      does: "Loeb ja sorteerib organisatsiooni dokumente, juhib tähelepanu vasturääkivustele ning võimaldab AI-õppekaaslasel vastata küsimustele dokumentide põhjal, mida inimene võib lugeda.",
    },
    knowledge_bot: {
      name: "Teadmistebot Teamsis ja Slackis",
      does: "Vastab küsimustele Microsoft Teamsi või Slacki isiklikus vestluses, kasutades organisatsiooni teadmisteallikaid.",
    },
    course_factory: {
      name: "Kursuste tehas",
      does: "See koostab autoritele teemakomplekte, kursuste kavasid ja õppetunde ning kontrollib neid; osa kontrollidest teostab teine tehisintellekti pakkuja. Inimesed otsustavad, mis avaldatakse.",
    },
    creative_assistants: {
      name: "Lõuendi- ja slaidide abimehed",
      does: "See pakub sisu Creative Space lõuenditele ja slaididele ning stsenaariume esitlusvideotele. Võite soovitusi kasutada või need kõrvale jätta.",
    },
    live_tutor: {
      name: "Live-juhendaja",
      does: "Reaalajas juhendaja ja esineja saadavad mikrofoniheli ning heakskiidetud kursuse- või slaidisisu meie vahendaja kaudu teenusele „OpenAI Realtime“. LiveAvatar võtab vastu genereeritud kõne avatari renderdamiseks, mitte mikrofoni voogu ega kursuse- või slaidisisu; vastus võib siiski sisaldada isikuandmeid. Hääle genereerimiseks kasutatakse organisatsiooni liikmete puhul organisatsiooni tehisintellekti ja tasuta õppijate puhul platvormi tehisintellekti. Lisaks koostab organisatsiooni tekstimudel vastused avatud reaalajas esitatud küsimustele, mis esitatakse moderaatorile heakskiitmiseks.",
    },
    media: {
      name: "Meedia loomine",
      does: "Loob pilte, avatari videoid, jutustusi ja tõlkeid organisatsiooni ühendatud kontode abil (nt HeyGen, Synthesia, FLUX, DeepL).",
    },
    workplace_agent: {
      name: "Töökohalabori agent",
      does: "Tehisintellekti agent töökohalabori seanssides, mis loeb ja kirjutab tööriistadega labori väljamõeldud kirju, kohtumisi, kontakte ja faile, nagu õppija palub. See töötab ainult õppija alustatud seansis, kursust pakkuva organisatsiooni tehisintellektiga. Iga päring salvestatakse krüpteeritult laboriprojekti tehisintellekti logisse, mida saavad lugeda õppija, projekti muutjad ja klassi koolitajad; see kustutatakse koos projektiga.",
    },
    adaptive: {
      name: "Kohanduv õppetee",
      does: "Viktoriinivastuste põhjal hinnatakse, kui hästi iga oskust valdate, ning soovitakse, mida peaksite järgmisena õppima. Tegemist on statistilise mudeliga, mitte keelemudeliga. Kui Te ei nõustu oma õppimise hindamisega, siis hinnangut ei anta ning varasemaid hinnanguid ei näidata kellelegi teisele.",
    },
  },
} satisfies Widen<typeof en>;
