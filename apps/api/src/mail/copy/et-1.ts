/** The mail texts in et, part 1 of 2 (the parts in the order the language lists them). */
import { purposeName, statementActionName, supportActionName, supportAdminActionName } from "./names.js";
import type { Lang } from "./types.js";

export const ET_1 = {
  rights_exception: {
    subject: (v) => `${v.organisation} jätkab teie andmete ühte töötlemist`,
    intro: (v) =>
      `Olete piiranud oma andmete töötlemist. ${v.organisation} on kandnud sisse erandi, mis puudutab järgmist: ${purposeName("et", v.topic)}. See töötlemine jätkub piirangust hoolimata (isikuandmete kaitse üldmääruse art 18 lg 2). Esitatud põhjendus:`,
    button: "Vaata minu andmeid",
    expiry: "Kõik muu, mida teie piirang hõlmab, jääb piiratuks.",
    ignore:
      "Saate selle e-kirja, sest piirasite oma andmete töötlemist. Kui te pole nõus, andke sellest teada, näiteks tugipileti kaudu.",
  },
  rights_lift_announced: {
    subject: (v) => `${v.organisation} tühistab teie andmete piirangu ${v.when ?? ""}`,
    intro: (v) =>
      `Olete piiranud oma andmete töötlemist. ${v.organisation} on teie taotluse läbi vaadanud ja tühistab piirangu ${v.when ?? ""} nende töötlemiste osas, mille eest ta vastutab (isikuandmete kaitse üldmääruse art 18 lg 3). Esitatud põhjendus:`,
    button: "Vaata minu andmeid",
    expiry:
      "Seni jääb piirang kehtima. Kui te pole nõus, andke sellest teada enne seda kuupäeva; piirangut saate ka ise muuta või tühistada menüüs „Minu konto“ → „Minu andmed“.",
    ignore: "Saate selle e-kirja, sest seadus nõuab teie teavitamist enne piirangu tühistamist.",
  },
  notice_received: {
    subject: (v) => `Teie teade nr ${v.count ?? ""}: kätte saadud`,
    intro: (v) =>
      `Saime teie teate sisu „${v.topic ?? ""}“ kohta kätte ${v.when ?? ""}. ${v.organisation} vaatab selle läbi ja teatab teile otsusest.`,
    button: "Ava Academy",
    expiry: "Hoidke number alles: see tähistab teie teadet, kui meile selle kohta kirjutate.",
    ignore: "Saate selle e-kirja, sest teatasite sisust. Kui see polnud teie, võite kirja tähelepanuta jätta.",
  },
  notice_decided: {
    subject: (v) => `Teie teade nr ${v.count ?? ""}: otsus`,
    intro: (v) => `${v.organisation} tegi otsuse teie teate kohta sisu „${v.topic ?? ""}“ kohta (${v.when ?? ""}).`,
    button: "Taotle läbivaatamist",
    expiry: "Nimetage number, kui meile selle kohta kirjutate.",
    ignore: "Saate selle e-kirja, sest teatasite sisust.",
  },
  statement_of_reasons: {
    subject: (v) => `${v.organisation}: otsus sisu „${v.topic ?? ""}“ kohta`,
    intro: (v) =>
      `${v.organisation} ${statementActionName("et", v.inviter)} (${v.when ?? ""}). Põhjused on järgmised (digiteenuste määruse artikkel 17):`,
    button: "Taotle läbivaatamist",
    expiry: "Hoidke see põhjendus alles.",
    ignore: "Saate selle e-kirja, sest otsus puudutab teid või teie sisu.",
  },
  notice_to_organisation: {
    subject: (v) => `${v.organisation}: uus teade sisu kohta`,
    intro: (v) =>
      `Keegi teatas ${v.when ?? ""} organisatsiooni ${v.organisation} sisust. Palun vaadake teade Academys läbi ja otsustage, mis sisuga saab. Kui teade on ${v.count ?? ""} päeva pärast veel lahtine, otsustab platvormi meeskond.`,
    button: "Vaata teatatud sisu",
    expiry: "Privaatsuse huvides ei sisalda see e-kiri üksikasju; näete neid Academys pärast sisselogimist.",
    ignore: "Saate selle e-kirja, sest olete Academys oma organisatsiooni administraator.",
  },
  support_action: {
    subject: (v) => `${v.organisation}: meie tugi ${supportActionName("et", v.topic)}`,
    intro: (v) =>
      `Platvormi tugi ${supportActionName("et", v.topic)} ${v.when ?? ""} (teie konto keskkonnas ${v.organisation}). Teavitame teid igast sellisest muudatusest, et märkaksite muudatust, mida te ei palunud.`,
    button: "Teatage, kui see polnud teie",
    expiry: "Kui palusite seda ise, pole midagi muud vaja teha.",
    ignore:
      "Kui te seda ei palunud, andke meile kohe teada ülaloleva nupuga (logige sisse, muutke parooli, seadistage teine samm uuesti). Kui te ei saa sisse logida, kasutage meie veebisaidi kontaktivormi.",
  },
  support_action_admins: {
    subject: (v) => `${v.organisation}: platvormi tugi tegutses liikme kontoga`,
    intro: (v) =>
      `${v.when ?? ""} tegutses platvormi tugimeeskond kasutaja ${v.inviter ?? ""} kontoga organisatsioonis ${v.organisation}: ${supportAdminActionName("et", v.topic)}. Oma inimeste üle otsustab teie organisatsioon; teavitame selle globaalseid administraatoreid igast sellisest sammust.`,
    button: "Ava auditilogi",
    expiry: "Teie organisatsiooni auditilogi hoiab sammu koos viitega alles.",
    ignore:
      "Saate selle e-kirja, sest olete oma organisatsiooni globaalne administraator. Kui keegi teie organisatsioonis seda ei palunud, vastake kohe tugipäringule või esitage kaebus.",
  },
  unsubscribe: {
    line: "Saate selle e-kirja, sest andsite selleks nõusoleku. Loobumiseks klõpsake lingil, sisse logimata:",
    link: "Loobu",
  },
  companion_news: {
    subject: () => "Teie õppekaaslasel on teile midagi uut",
    intro: () =>
      "Teie õppekaaslasel on teile midagi uut. Avage see, et näha, mis see on; teie privaatsuse kaitseks seda e-kirjas ei öelda.",
    button: "Ava õppekaaslane",
    expiry: "Selliseid e-kirju saate kõige rohkem ühe päevas.",
    ignore: "Need e-kirjad saate välja lülitada jaotises „Mida õppekaaslane minu kohta teab“.",
  },
  hr_sync_failed: {
    subject: () => "HR-sünkroniseerimine vajab tähelepanu",
    intro: () =>
      "HR-sünkroniseerimist ei õnnestunud turvaliselt lõpule viia. Ebaõnnestunud sünkroniseerimise andmeid ei rakendatud. Kontrollige käivituste logi jaotises Haldus ja looge uus eelvaade, kui seda palutakse.",
    button: "Ava HR-seaded",
    expiry: "Saate kõige rohkem ühe teate päevas, kuni mõni käivitus õnnestub.",
    ignore: "Saate selle organisatsiooni administraatorina.",
  },
  purchase_confirmed: {
    subject: (v) => `Teie ost: ${v.topic ?? ""}`,
    intro: (v) =>
      `Aitäh! Ostsite „${v.topic ?? ""}“ organisatsioonilt ${v.organisation}. See e-kiri kinnitab teie ostu; palun hoidke see alles.`,
    button: "Ava",
    expiry: "Arved ja kviitungid leiate jaotisest „Ostud ja arved“.",
    ignore: "Saate selle e-kirja, sest tegite selle ostu.",
  },
  contract_new_version: {
    subject: (v) => `Uus versioon: ${v.topic ?? ""}`,
    intro: (v) =>
      `„${v.topic ?? ""}“ organisatsiooni ${v.organisation} ja meie vahel on uues versioonis. See jõustub ${v.when ?? ""}. Palun lugege see läbi ja nõustuge sellega jaotises Organisatsioon → Lepingud.`,
    button: "Ava lepingud",
    expiry: "Seni võite selle asemel lepingu lõpetada (organisatsioonide tingimused, § 14).",
    ignore: "Saate selle e-kirja organisatsiooni globaalse administraatorina.",
  },
  contract_to_accept: {
    subject: (v) => `Palun nõustuge: ${v.topic ?? ""}`,
    intro: (v) =>
      `${v.organisation} kasutab Academyt dokumendi „${v.topic ?? ""}“ alusel. Globaalne administraator nõustub sellega jaotises Organisatsioon → Lepingud.`,
    button: "Ava lepingud",
    expiry: "Turuplatsi kaudu müümiseks peavad organisatsioonide tingimused olema aktsepteeritud.",
    ignore: "Saate selle e-kirja organisatsiooni globaalse administraatorina.",
  },
  restriction_notice: {
    subject: (v) => `Otsus organisatsiooni ${v.organisation} kohta: ${v.topic ?? ""}`,
    intro: (v) =>
      `Tegime organisatsiooni ${v.organisation} kohta otsuse: ${v.topic ?? ""}, alates ${v.when ?? ""}. Meie põhjused on järgmised:`,
    button: "Vasta või esita kaebus",
    expiry: "Saate asjaolusid täpsustada ja otsuse peale kaevata; vastame 14 päeva jooksul.",
    ignore: "Saate selle e-kirja organisatsiooni globaalse administraatorina (organisatsioonide tingimused, § 12).",
  },
  restriction_lifted: {
    subject: (v) => `Tühistatud: ${v.topic ?? ""}`,
    intro: (v) => `Tühistasime oma otsuse organisatsiooni ${v.organisation} kohta: ${v.topic ?? ""}.`,
    button: "Ava lepingud",
    expiry: "Muud midagi ei muutu.",
    ignore: "Saate selle e-kirja organisatsiooni globaalse administraatorina.",
  },
  mascot_block_lifted: {
    subject: (v) => `Blokeering on tühistatud: ${v.topic ?? ""}`,
    intro: (v) =>
      `Tühistasime organisatsiooni ${v.organisation} maskoti blokeeringu: ${v.topic ?? ""}. Teie organisatsiooni inimesed näevad seda uuesti nii, nagu te selle seadistasite.`,
    button: "Ava maskott",
    expiry: "Muud midagi ei muutu.",
    ignore: "Saate selle e-kirja organisatsiooni globaalse administraatorina.",
  },
  organisation_erasure_notice: {
    subject: (v) => `${v.organisation} kustutatakse ${v.when ?? ""}`,
    intro: (v) =>
      `${v.organisation} on Academyst lahkunud ja andmete kättesaamise tähtaeg on möödas. ${v.when ?? ""} kustutame organisatsiooni koos kõigi selle andmetega: liikmete kontod selles, kursused, meedia, tõendid ja seaded. Tehisintellekti videod, mille Academy HeyGenis või Synthesias tegi, ja LiveAvatari kontekstid kustutatakse seal niivõrd, kuivõrd nende liides seda võimaldab.`,
    button: "Ekspordi andmed kohe",
    expiry:
      "Seni saate veel sisse logida ja kõik jaotises Organisatsioon → Lepingud eksportida. Arved ja maksedokumendid, mida seadus nõuab säilitada, säilitatakse selle aja jooksul.",
    ignore:
      "Saate selle e-kirja organisatsiooni globaalse administraatorina (organisatsioonide tingimuste § 11 ja § 16).",
  },
  marketplace_terms_changed: {
    subject: (v) => `${v.organisation}: turuplatsi tingimused muutuvad ${v.when ?? ""}`,
    intro: (v) =>
      `Platvormi turuplatsi kaudu müümise tingimused muutuvad organisatsiooni ${v.organisation} jaoks. Muudatus jõustub ${v.when ?? ""} ja kehtib sellest ajast tehtud müükidele. Mis muutub:`,
    button: "Ava müük ja maksed",
    expiry:
      "Seni võite lõpetada turuplatsi kaudu müümise või öelda organisatsioonide tingimused üles muudatuse jõustumise päevast (§ 14).",
    ignore: "Saate selle e-kirja organisatsiooni peaadministraatorina.",
  },
  marketplace_terms_withdrawn: {
    subject: (v) => `${v.organisation}: turuplatsi tingimuste teatatud muudatus võetakse tagasi`,
    intro: (v) =>
      `Turuplatsi tingimuste muudatust, millest teatasime organisatsioonile ${v.organisation} jõustumisega ${v.when ?? ""}, ei tule. Teie tingimused jäävad samaks.`,
    button: "Ava müük ja maksed",
    expiry: "Teie müükide jaoks ei muutu midagi.",
    ignore: "Saate selle e-kirja organisatsiooni peaadministraatorina.",
  },
  organisation_erased: {
    subject: (v) => `${v.organisation} on kustutatud`,
    intro: (v) =>
      `Kustutasime ${v.organisation} Academyst ${v.when ?? ""} koos selle andmete, failide ja liikmete kontodega.`,
    button: "Ava Academy",
    expiry:
      "Arved ja maksedokumendid, mida seadus nõuab säilitada, säilitatakse selle aja jooksul. Mida HeyGen või Synthesia oma liidese kaudu kustutada ei saanud, jääb teie kontole seal, kuni selle kustutate.",
    ignore:
      "Saate selle e-kirja organisatsiooni endise globaalse administraatorina; see kinnitab kustutamist (organisatsioonide tingimuste § 11 lõige 3).",
  },
  export_ready: {
    subject: (v) => `Organisatsiooni ${v.organisation} eksport on valmis`,
    intro: (v) =>
      `Organisatsiooni ${v.organisation} kõigi Academy andmete eksport on allalaadimiseks valmis. See on saadaval kuni ${v.when ?? ""}.`,
    button: "Laadi eksport alla",
    expiry: "Hoidke seda turvaliselt: see sisaldab teie liikmete isikuandmeid.",
    ignore: "Saate selle e-kirja, sest tellisite ekspordi.",
  },
  maintenance_announced: {
    subject: (v) => `Academy planeeritud hooldus: ${v.when ?? ""}`,
    intro: (v) =>
      `${v.when ?? ""} teeme Academy hooldustöid. Selle aja jooksul ei ole Academy kättesaadav: sisse logida ei saa ja kõik sisselogitud kasutajad logitakse hoolduse alguses automaatselt välja.`,
    button: "Ava Academy",
    expiry: "Anname teada, kui aeg muutub. Kui saame varem valmis, saate kohe uuesti sisse logida.",
    ignore:
      "Saate selle e-kirja, sest teil on Academy konto. Teenuse toimimist puudutavad teated jõuavad teieni sõltumata teie teavitusseadetest.",
  },
  maintenance_changed: {
    subject: (v) => `Academy hoolduse uus aeg: ${v.when ?? ""}`,
    intro: (v) =>
      `Oleme teile teatatud Academy hoolduse aega muutnud. Hooldus toimub nüüd ${v.when ?? ""}. Selle aja jooksul ei ole Academy kättesaadav ja kõik sisselogitud kasutajad logitakse alguses automaatselt välja.`,
    button: "Ava Academy",
    expiry: "Anname teada, kui aeg muutub. Kui saame varem valmis, saate kohe uuesti sisse logida.",
    ignore:
      "Saate selle e-kirja, sest teil on Academy konto. Teenuse toimimist puudutavad teated jõuavad teieni sõltumata teie teavitusseadetest.",
  },
  maintenance_cancelled: {
    subject: () => "Academy hooldus jääb ära",
    intro: (v) =>
      `Academy hooldus, mis oli planeeritud ajale ${v.when ?? ""}, jääb ära. Saate Academy’t kasutada tavapäraselt.`,
    button: "Ava Academy",
    expiry: "Muud ei muutu.",
    ignore:
      "Saate selle e-kirja, sest teil on Academy konto. Teenuse toimimist puudutavad teated jõuavad teieni sõltumata teie teavitusseadetest.",
  },
  maintenance_live_affected: {
    subject: (v) => `Teie otseseanss ja Academy hooldus: ${v.when ?? ""}`,
    intro: (v) =>
      `${v.when ?? ""} on Academy hoolduses. Need otseseansid, milles osalete, jäävad sellesse aega ja nende otseruum ei ole siis saadaval:`,
    button: "Ava Academy",
    expiry: "Kui hoolduse aeg muutub, kirjutame teile uuesti.",
    ignore:
      "Saate selle e-kirja, sest juhite neid seansse, esinete neis või olete neile registreerunud. Teenuse toimimise teated jõuavad teieni sõltumata teie teavitusseadetest.",
  },
  maintenance: {
    save: (start) =>
      `Palun salvestage oma töö õigel ajal ja logige välja enne kella ${start}. Mis on hoolduse alguses salvestamata (avatud tekst redaktoris, vastus testis, pooleli vestlus), läheb kaotsi.`,
    courses: "Loomisel olevad kursused peatuvad ja jätkuvad hiljem iseenesest; uued algavad pärast hooldust.",
    lab: "Teie labikeskkonna seis salvestatakse hoolduse alguses.",
    live: "Sel ajal toimuvaid otseülekandeid ja otsekohtumisi ei toimu.",
    liveHost:
      "Juhite või esitlete vähemalt ühte neist: palun viige see teisele ajale või tühistage see, et osalejad saaksid sellest õigel ajal teada. Academy teavitab neid siis.",
    liveGuest:
      "Seansi juht otsustab, kas see viiakse teisele ajale; Academy annab teile siis teada. Seni arvestage palun hooldusega.",
    payments: "Sel ajal ei ole maksed võimalikud.",
    note: (n) => `Academy meeskonnalt: ${n}`,
  },
  hello: (n) => `Tere, ${n}!`,
  fallback: "Kui nupp ei tööta, kopeerige see link oma brauserisse:",
  replyByMail: "Päringule vastamiseks vastake sellele e-kirjale; kirjutage tsiteeritud teksti kohale.",
  calendar: {
    attached: "Kalendrikirje on lisatud; kui midagi muutub, uuendab teie kalender seda ise.",
    outlook: "Kohtumine on teie Outlooki kalendris.",
    removed: "Lisatud kalendrifail eemaldab kohtumise teie kalendrist.",
    removed_outlook: "Kohtumine on teie Outlooki kalendrist eemaldatud.",
  },
  rescheduled: {
    subject: (v) => `Muudetud: ${v.topic ?? ""}`,
    intro: (v) =>
      `Otsetund „${v.topic ?? ""}“ (korraldaja: ${v.organisation}) on muutunud. Uus toimumisaeg: ${v.when ?? ""}.`,
    button: "Ava otsetund",
    expiry: "Teie registreerumine jääb kehtima.",
    ignore: "Saate selle e-kirja, sest olete registreerunud.",
  },
  mentoring_booked: {
    subject: (v) => `Mentorlus broneeritud: ${v.when ?? ""}`,
    intro: (v) =>
      `Mentorluskohtumine on broneeritud. Aeg: ${v.when ?? ""}, teine osaleja: ${v.inviter ?? ""}${v.topic ? `, teema: „${v.topic}“.` : "."}`,
    button: "Ava mentorlus",
    expiry: "Algusajal viib link teid otse kõnesse.",
    ignore: "Ei saa osaleda? Tühistage kohtumine mentorluse tööruumis.",
  },
  mentoring_cancelled: {
    subject: (v) => `Mentorlus tühistatud: ${v.when ?? ""}`,
    intro: (v) => `Mentorluskohtumine (aeg: ${v.when ?? ""}, teine osaleja: ${v.inviter ?? ""}) on tühistatud.`,
    button: "Ava mentorlus",
    expiry: "Uue kohtumise saate broneerida tööruumis.",
    ignore: "Saate selle e-kirja, sest olite selle kohtumise osaleja.",
  },
  magic: {
    subject: (v) => `Teie sisselogimislink: ${v.organisation}`,
    intro: (v) => `Keskkonda ${v.organisation} sisselogimiseks klõpsake allolevat nuppu. Parooli pole vaja.`,
    button: "Logi sisse",
    expiry: "Link töötab ühe korra ja aegub 15 minuti pärast.",
    ignore: "Kui te seda ei taotlenud, võite selle e-kirja tähelepanuta jätta.",
  },
  reset: {
    subject: () => "Valige uus parool",
    intro: (v) => `Keegi (loodetavasti teie) palus lähtestada teie parooli keskkonnas ${v.organisation}.`,
    button: "Vali uus parool",
    expiry: "Link töötab ühe korra ja aegub 1 tunni pärast.",
    ignore: "Kui te seda ei taotlenud, jätke see e-kiri tähelepanuta: teie parool jääb samaks.",
  },
  invite: {
    subject: (v) => `Teid on kutsutud organisatsiooni ${v.organisation}`,
    intro: (v) =>
      `${v.inviter ?? "Teie organisatsioon"} kutsus teid õppima Academys koos organisatsiooniga ${v.organisation}.`,
    button: "Võta kutse vastu",
    expiry: "Kutse kehtib 7 päeva.",
    ignore: "Kui te seda ei oodanud, võite selle e-kirja tähelepanuta jätta.",
  },
  message: {
    subject: (v) => `Uus sõnum saatjalt ${v.inviter ?? v.organisation}`,
    intro: (v) =>
      `${v.inviter ?? "Keegi"} kirjutas teile keskkonnas ${v.organisation}${v.topic ? `: „${v.topic}“` : "."}`,
    button: "Loe sõnumit",
    expiry: "Palun vastake Academys: vastused sellele e-kirjale kohale ei jõua.",
    ignore: "Iga vestluse kohta saate ühe e-kirja, kuni olete selle läbi lugenud.",
  },
  registered: {
    subject: (v) => `Olete registreerunud: ${v.topic ?? ""}`,
    intro: (v) =>
      `Olete registreerunud otsetunnile „${v.topic ?? ""}“ (korraldaja: ${v.organisation}). Aeg: ${v.when ?? ""}.`,
    button: "Ava otsetund",
    expiry: "Algusajast alates viib link teid otsetundi, enne seda selle ooteruumi.",
    ignore: "Ei saa osaleda? Tühistage registreerumine otsetunni lehel.",
  },
  sso_expiry: {
    subject: (v) => `Ettevõtte sisselogimine (${v.organisation}): kliendi saladus aegub ${v.when ?? ""}`,
    intro: (v) =>
      `Organisatsiooni ${v.organisation} ettevõtte sisselogimise „${v.topic ?? ""}“ kliendi saladus aegub ${v.when ?? ""}. Pärast seda ei saa teie töötajad enam oma ettevõtte kontoga sisse logida. Looge oma rakenduse registreeringus uus saladus ja sisestage see jaotises Haldus → Sisselogimine.`,
    button: "Ava sisselogimise seaded",
    expiry: "Selle meeldetuletuse saate iga saladuse kohta üks kord.",
    ignore: "Saate selle organisatsiooni administraatorina.",
  },
  webhook_paused: {
    subject: (v) => `${v.organisation}: veebihook peatati`,
    intro: (v) =>
      `Saatmised organisatsiooni ${v.organisation} veebihookile ${v.topic ?? ""} ebaõnnestusid kolm päeva, seetõttu peatas platvorm selle. Sellele ei panda enam midagi järjekorda. Kontrollige vastuvõtvat serverit ja lülitage seejärel veebihook uuesti sisse jaotises Haldus → Integratsioonid → Veebihookid; seal saate ebaõnnestunud saatmised uuesti saata.`,
    button: "Ava veebihookid",
    expiry: "Saate selle iga kord, kui veebihook peatatakse.",
    ignore: "Saate selle organisatsiooni administraatorina.",
  },
} satisfies Partial<Lang>;
