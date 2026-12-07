// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/consents";
import type { Widen } from "../../types";

export default {
  texts: {
    keep_recordings:
      "Säilitage minu keelekursuste kõneülesannete salvestusi 30 päeva, et saaksin neid uuesti kuulata. Need on krüpteeritud minu enda võtmega: ainult mina saan neid kuulata, minu õpetajad ja minu organisatsioon ei kuule neid kunagi. Ma võin selle loa igal ajal tühistada; säilitatud salvestused kustutatakse seejärel.",
    photo_public:
      "Näita minu profiilifotot {organisation} avalikul leheküljel, näiteks minu koolitaja profiilis ja kursuse leheküljel, kus seda näevad ka sisselogimata kasutajad. Ma võin selle loa igal ajal tühistada; seejärel viiakse foto uuele privaatsele aadressile ja avalikud leheküljed lõpetavad selle kuvamise.",
    trainer_listing:
      "{organisation} võib kuvada minu avalikul kursuse lehel minu avalikku profiili: minu nimi, pealkiri, elulugu, avalikud kursused ja minu foto, kui ma olen selle avalikuks teinud. Iga internetikasutaja saab seda näha. Ma võin selle loa igal ajal tagasi võtta; seejärel eemaldatakse kande ja leht.",
    organisation_offers:
      "{organisation} võib teile saata e-kirju oma pakkumistega, näiteks kupongide ja uute kursuste kohta. E-kirju teie broneeringute, maksete ja sessioonide kohta saadetakse niikuinii. Te võite selle loa igal ajal tühistada menüüs „Minu konto“ → „Minu andmed“ või iga e-kirjas oleva loobumislingi kaudu, ilma sisse logimata.",
    course_recommendations:
      "Saada mulle e-kiri, kui mu õppekaaslasel on mulle uudiseid: uued kursused, mis sobivad sellega, mida ma õppida tahan, ka teiste organisatsioonide kursused avalikust kataloogist ning meeldetuletused minu õppetee kohta. Kõige rohkem üks e-kiri päevas; selles öeldakse vaid, et on uudiseid, mitte mida täpselt. Ma võin selle loa igal ajal tühistada menüüs „Minu konto“ → „Minu andmed“ või iga e-kirjas oleva tühistamislingi kaudu, ilma sisse logimata.",
  },
  kinds: {
    keep_recordings: "Minu kõnesalvestuste säilitamine",
    photo_public: "Minu foto avalikul lehel",
    trainer_listing: "Mina avalikul kursuse lehel",
    organisation_offers: "Pakkumised e-posti teel",
    course_recommendations: "Uudised minu õppekaaslaselt e-posti teel",
  },
  title: "Teie nõusolekud",
  hint: "Millega te nõustusite, just nendes sõnades, millega nõustusite. Siin saate iga nõusoleku igal ajal tagasi võtta sama lihtsalt, kui te selle andsite.",
  given: "Antud {date}",
  notGiven: "Ei ole antud",
  give: "Nõustun",
  withdraw: "Tühista",
  withdrawConfirm: "Kas soovite selle nõusoleku tagasi võtta? Sellega lubatud tegevus lõpeb kohe.",
  suspended:
    "Lülitatud välja {date}: valisite selle enne, kui nõusolekud sõnadega registreeriti, ja sõnad, millega nõustusite, ei ole registreeritud. Kui soovite seda, nõustuge ülaltoodud tekstiga.",
  confirmCurrent: "Kinnitage see tekstiga",
  newVersion: "Tekst on muutunud pärast seda, kui te nõustusite. Lugege see uuesti ja nõustuge või võtke tagasi.",
  none: "Siin pole veel millegagi nõustuda.",
  foldMeta: "{given} antud · {open} antud pole",
  history: "Teie nõusolekute ajalugu",
  historyLine: "{kind}, {organisation}: antud {given} ({via}), tekstiversioon {version}",
  historyWithdrawn: "tagasi võetud {date}",
  historyUnproven: "väljalülitatud {date}, kuna selle sõnad ei olnud registreeritud",
  historyUnsubscribed: "tühistas tellimuse e-kirjas oleva lingi kaudu kuupäeval {date}",
  via: {
    account: "Teie kontol",
    booking: "broneeringu tegemisel",
    learning: "rubriigis „Minu õppimine“",
    migration: "ülekantud",
  },
  restriction: {
    title: "Piirata oma andmete töötlemist",
    hint: "GDPR artikli 18 alusel võite oma andmete töötlemist piirata, näiteks ajaks, mil kontrollitakse nende õigsust. Valige, mida see hõlmab. Nendel eesmärkidel säilitatakse teie andmeid, kuid neid ei kasutata muul viisil, ilma eranditeta, välja arvatud juhul, kui teie organisatsioon (või platvormikonto puhul meie) registreerib erandi seadusega lubatud põhjusel.",
    change: "Muuda hõlmatud valdkondi",
    notCovered:
      "Teie sisselogimine, juurdepääs oma andmetele ja nende allalaadimine, konto kustutamine ning teie lepingud, maksed ja arved ei kuulu käesoleva piirangu alla. Nende piiramiseks saatke allpool andmepäring.",
    purposesLabel: "Mida piirang hõlmab",
    purposes: {
      ai: {
        title: "Töötlemine tehisintellekti abil",
        hint: "Ükski tehisintellekt ei tööta sellega, mida te kirjutate, ütlete või esitate, ega sellega, mida teie kohta teada on: õppimise kaaslane, harjutused, tasemetestid, tagasiside teie keeleoskusele, diktaat ja valjusti lugemine.",
      },
      evaluation: {
        title: "Teie õppimise hindamine ja profiilide koostamine",
        hint: "Me ei hindle, kui hästi olete oskusi omandanud, ei kohanda õppekava, ei genereeri kursuse analüütikat ega prognoose õpetajatele, ei paku soovitusi ega salvestata, milliseid videoid vaatate, ei genereeri Pro-aruannet.",
      },
      reminders: {
        title: "Meeldetuletused ja teated teie õppimisandmete kohta",
        hint: "Te ei saa meeldetuletusi kohustuslike koolituste kohta (ka teie juhid ei saa neid), ei meeldetuletusi ega uudiseid kaaslaselt ega teid puudutavaid automatiseeritud reeglite e-kirju.",
      },
      coursework: {
        title: "Teie kursustöö",
        hint: "Teie edusamme, viktoriini vastuseid, esitatud töid ja nende hindamist, laboritööde ja Creative Space esitusi ei töödeldata ning kõnesalvestusi ei säilitata. Piirangu kehtimise ajal ei saa te töid esitada.",
      },
      communications: {
        title: "Teie sõnumid",
        hint: "Te ei saa saata õpetajatele sõnumeid ega küsimusi ega saada teateid uutest sõnumitest. Teistelt saadetud sõnumid säilitatakse.",
      },
    },
    ground: "Miks piirata andmete töötlemist?",
    grounds: {
      accuracy: "Minu andmed on valed ja ma soovin, et nende töötlemist piirataks kuni nende kontrollimiseni",
      unlawful:
        "Andmete töötlemine on ebaseaduslik ja ma soovin, et andmete kustutamise asemel piirataks nende töötlemist",
      legal_claims: "Mul on vaja, et andmeid säilitataks õigusnõude esitamiseks",
      objection: "Esitasin töötlemise suhtes vastuväite ja otsus on veel tegemata",
    },
    bases: {
      consent: "Teie nõusolekul",
      legal_claims: "õigusnõuete esitamiseks",
      protection_of_others: "teise isiku õiguste kaitsmiseks",
      public_interest: "olulise avaliku huvi nimel",
    },
    restrict: "Piirata töötlemist",
    confirm:
      "Kas soovite piirata oma andmete töötlemist valitud alusel? Töötlemine peatatakse kohe ajutiselt ja teie organisatsioonidele antakse korraldus see läbi vaadata.",
    since: "Ajutiselt piiratud alates {date}. Põhjus: {ground}",
    reviewOrganisation: "Teie organisatsioon vaatab taotluse üle: {organisations}.",
    reviewPlatform: "Meie vaatame taotluse üle.",
    exceptions: "Erandid",
    exceptionLine: "{who} tegi erandi {purpose} ({basis}) suhtes {date}. Põhjus:",
    liftAnnounced:
      "{who} tühistab piirangu {date} suhtes, kus teie andmeid töödeldakse. Kui te ei ole sellega nõus, teatage neile sellest enne seda. Nende põhjendus:",
    liftedBy:
      "{who} tühistas piirangu {date} suhtes, kus teie andmeid töödeldakse. Võite siin uuesti taotleda. Nende põhjendus:",
    save: "Salvesta",
    lift: "Tõsta piirang",
    liftConfirm:
      "Kas soovite piirangu tühistada? Teie andmeid hakatakse uuesti täielikult töödelema ning sellest teavitatakse teie organisatsioone.",
    told: "Kui te piirangut muutate või tühistate, teavitatakse sellest teie organisatsioone. Keegi ei saa piirangut aega mööda automaatselt lõpetada: tühistada saate seda ainult teie ise või läbivaataja, kes on teile sellest eelnevalt teatanud.",
  },
  profiling: {
    title: "Vastuväide profiilide koostamisele",
    hint: "Teil on õigus esitada vastuväide profiilide koostamise suhtes. Platvormil iseseisva õppimise puhul pakub Akadeemia seda vabatahtlikult; kui teie organisatsioon hindab teie õpitulemusi oma õigustatud huvide alusel, on see teie õigus vastavalt GDPR-i artiklile 21. Sel juhul ei koosta Akadeemia hinnangut selle kohta, kui hästi te oskusi omandate, näitab teile iga kursust eraldi järjekorras, mitte kohandatud õppekava alusel, jätab teid välja kursuse analüütikast, mida teie õpetajad näevad, ning ei anna soovitusi ega meeldetuletusi teie tegevuse põhjal. Muudatusi ei toimu.",
    object: "Vastuväide profiilide koostamisele",
    since: "Teie vastuväide esitati {date}.",
    resume: "Tühista minu vastuväide",
  },
  recipients: {
    title: "Kes on teie andmeid saanud",
    hint: "Kui teie andmeid parandatakse, kustutatakse või nende töötlemist piiratakse, teavitatakse sellest neid vastuvõtjaid (GDPR artikkel 19), niivõrd kui AAcademyl on see võimalik.",
    foldCount: "{count, plural, =0 {Puuduvad saajad} other {# saajad} one {# saaja}}",
    foldNotices: "{count, plural, =0 {Teadet ei saadetud} other {# teadet saadetud} one {Saadetud # teade}}",
    kinds: {
      organisation: "{organisation}",
      automation: "{organisation} automatiseeritud protsessid",
      hr_system: "{organisation} personaliisüsteem",
      chat: "{name} {organisation}",
      calendar: "Teie kalender tellimus {organisation}",
      ai_service: "Teenus: {name}",
    },
    organisation: {
      member: "Teie olete liige.",
      learner: "Te õpite seal.",
    },
    ai: {
      platform: "Platvormi tehisintellekti jaoks.",
      organisation: "Teie organisatsiooni tehisintellekti jaoks.",
    },
    automations:
      "{count, plural, other {# automatiseerimist saavad inimestega seotud sündmusi.} one {# automaatne süsteem saab inimestega seotud sündmuste teateid.}}",
    notified: {
      notice: "Teavitatud haldajatele saadetud teate kaudu",
      event: "Teavitatud automaatselt",
      not_automatic: "Ei ole automaatselt teavitatud",
    },
    notAutomaticHint:
      "Academy ei ole võimalik teavitada teie organisatsiooni enda süsteeme ega teie kalendrit: teie organisatsioonile saadetud teates palutakse seda teha. Tehisintellekti teenused ei säilita vastamise väljaspool midagi, vastavalt nende tingimustele.",
    none: "Veel pole keegi.",
    notices: "Saadetud teated",
    changes: {
      rectified: "Parandamine",
      erased: "Kustutamine",
      restricted: "Piirangu kehtestamine",
      restriction_lifted: "Piirangu tühistamine",
    },
    noticeLine: "{change}: {organisation}, {date}",
    platform: "platvormi meeskond",
  },
} satisfies Widen<typeof en>;
