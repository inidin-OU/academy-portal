// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../../en/knowledge/documents";
import type { Widen } from "../../../types";

export default {
  browse: {
    open: "Sirvi…",
    title: "Tee",
    top: "Üles",
    enter: "Ava",
    choose: "Vali",
    chooseHere: "Vali see kaust",
    empty: "Siin pole kaustu.",
  },
  documents: {
    intro:
      "Mida analüüs igas dokumendis leidis. Säilitatakse ainult lõigud, kokkuvõte ja kategooriad; originaal jääb allikasse.",
    empty: "Dokumente pole veel.",
    source: "Allikas",
    allSources: "Kõik allikad",
    statusLabel: "Staatus",
    allStatuses: "Kõik staatused",
    allTopics: "Kõik teemad",
    allTypes: "Kõik tüübid",
    search: "Otsi pealkirju",
    title: "Dokument",
    type: "Tüüp",
    topics: "Teemad",
    page: "Lehekülg {page} / {pages}",
    total: "{count, plural, other {# dokumenti} one {# dokument}}",
    status: {
      awaiting_content: "Ootab sisu",
      pending: "Ootab analüüsi",
      processing: "Lugemisel",
      quarantined: "Ootab kinnitust",
      ready: "Valmis",
      review: "Läbivaatamiseks",
      excluded: "Välistatud",
      skipped: "Vahele jäetud",
      failed: "Ebaõnnestunud",
    },
    analysing: "Analüüsitakse",
    queued: "Ootab analüüsi järjekorras.",
    stage: {
      analysing: "Analüüs: loeb algust ja liigitab dokumendi.",
      people: "Eemaldab inimesed, keda see nimetab.",
      structure: "Kirjeldab ülesehitust, ilma selles olevate inimesteta.",
    },
    now: {
      awaiting_content: "Ootab sisu: allika järgmine sünkroonimine toob selle.",
      pending: "Ootab analüüsi järjekorras.",
      processing: "Loetakse praegu.",
      quarantined: "Ootab, et administraator faili kinnitaks.",
      ready: "Valmis: otsing, kursused ja teadmusbot kasutavad seda.",
      readySearchOnly:
        "Valmis: seda kasutavad ainult otsing ja teadmusbot. Tulemus näitab lõiku koos nimedega, mis loetakse otse allikast, neile, kes tohivad originaali seal lugeda.",
      review: "Ootab sind: avalda see või jäta välja.",
      excluded: "Välja jäetud: otsing, kursused ja bot seda ei kasuta.",
      skipped: "Üle ei võetud.",
      failed: "Ebaõnnestunud.",
    },
    why: {
      confidential:
        "Analüüs pidas seda konfidentsiaalseks (lepingud, rahandus, turvadetailid jms): avalda see oma allika sihtrühmale või jäta välja.",
      restricted:
        "Sellel on allikas oma õigused, mida konnektor teatada ei saa: avalda see oma allika sihtrühmale või jäta välja.",
    },
    showDetails: "Näita üksikasju",
    hideDetails: "Peida üksikasjad",
    handling: {
      title: "Käsitlemine",
      intro:
        "Kuidas portaal seda dokumenti edaspidi käsitleb. Välja arvatud valiku „Jäta edaspidi vahele“ puhul analüüsitakse see muutmise järel uuesti.",
      auto: "Automaatne",
      autoHint:
        "Otsustavad reeglid: inimeste kohta käiv dokument jäetakse välja, inimesi nimetavast eemaldatakse nad, eriliigid eemaldatakse tervikuna.",
      skip: "Jäta edaspidi vahele",
      skipHint:
        "Välja jäetud ja uuesti ei analüüsita, ka siis, kui see allikas muutub. Märgitakse ise, kui reeglid dokumendi välja jätavad.",
      force: "Töötle igal juhul",
      forceHint:
        "Inimeste tõttu seda kunagi välja ei jäeta: nad eemaldatakse igast lõigust (nimed, e-posti aadressid, telefoninumbrid …), tervise, veendumuste jms lõigud eemaldatakse endiselt tervikuna ja dokument annab tulemuse.",
      search_only: "Ainult otsing",
      search_onlyHint:
        "Töödeldakse nagu valiku „Töötle igal juhul“ puhul, kuid kasutavad ainult otsing ja teadmusbot, mitte kunagi kursused ega mentor. Tulemus näitab lõiku päris nimedega, mis loetakse otse allikast, neile, kes tohivad originaali seal lugeda.",
      byRules: "Määratud ise: reeglid jätsid selle dokumendi välja. Vali muu käsitlemine, et seda uuesti loetaks.",
      skipNote:
        "See jäetakse nüüdsest vahele, ka siis, kui see allikas muutub. Vali jaotises Käsitlemine muu valik, et seda uuesti loetaks.",
      skipConfirm:
        "Kas jätta see dokument edaspidi vahele? Selle lõigud kustutatakse ja seda ei analüüsita uuesti, kuni valid midagi muud.",
      searchOnlyConfirm:
        "Ainult otsing: need, kes tohivad originaali selle allikas lugeda, näevad selle lõike päris nimedega otsingus ja teadmusbotis. Sinu organisatsioon otsustab, et see on selle dokumendi puhul õige. Kas jätkata?",
    },
    peopleRemoved: "Isikuandmed eemaldatud: {kinds}. Sisuline osa jääb alles.",
    oldRule:
      "See jäeti varasema reegli alusel välja, kuna dokumendis nimetati isikut. Palun lugege see uuesti, et kohaldada tänast reeglit: „Analüüsige uuesti” ühendaja dokumenti puhul või laadige see uuesti üles.",
    removedKind: {
      names: "{count, plural, one {# nimi} other {# nime}}",
      cells: "{count, plural, one {# tabelilahter} other {# tabelilahtrit}}",
      emails: "{count, plural, one {# e-posti aadress} other {# e-posti aadressi}}",
      phones: "{count, plural, one {# telefoninumber} other {# telefoninumbrit}}",
      ibans: "{count, plural, one {# IBAN} other {# IBAN-i}}",
      logins: "{count, plural, one {# kasutajanimi} other {# kasutajanime}}",
      special:
        "{count, plural, one {# lõik tervise, veendumuste vms kohta} other {# lõiku tervise, veendumuste vms kohta}}",
    },
    cutPassages: "{count, plural, one {# lõik} other {# lõiku}} üle dokumendi piiri jäi võtmata.",
    cut: {
      limit_storage:
        "{count, plural, other {Osaliselt loetud: # lõiku, mis ületasid organisatsiooni salvestusruumi, ei säilitatud. Salvestusruumi laiendus loob ruumi.} one {Osaliselt loetud: # lõiku, mis ületasid organisatsiooni salvestusruumi, ei säilitatud. Salvestusruumi lisamoodul loob ruumi.}}",
      limit_rows:
        "{count, plural, other {Osaliselt loetud: # rida lehekülje kohta ei säilitatud.} one {Osaliselt loetud: # rida lehekülje kohta, mida platvorm loeb, ei säilitatud.}}",
      limit_pages:
        "{count, plural, other {Osaliselt loetud: # lõiku, mis ületasid faili lehekülgede arvu, mida platvorm loeb, ei säilitatud.} one {Osaliselt loetud: # lõiku, mis ületasid faili lehekülgede arvu, mida platvorm loeb, ei säilitatud.}}",
    },
    partial: "Osaliselt loetud",
    copyProtected: "Kopeerimiskaitsega",
    copyProtectedHint:
      "Kopeerimist piirav PDF, mis loeti pärast seda, kui teie organisatsioon kinnitas oma õigused sisule.",
    copyProtectedConfirm: "Kinnita õigused ja loe",
    copyProtectedQuestion:
      "Kas teie organisatsioonil on õigus kasutada dokumendi „{title}“ sisu oma teadmistes, kuigi PDF piirab kopeerimist? Kuna see on krüpteeritud, ei saa seda skriptide ega muu aktiivse sisu suhtes kontrollida. Teie kinnitus salvestatakse koos teie nimega.",
    gapPages: "Lehekülgedel {pages}.",
    gap: {
      reader_partial: "Dokumendilugeja luges dokumendist vaid osa: mõned leheküljed või osad puuduvad (vead: {count}).",
      ocr_failed: "Tekstituvastus (OCR) ebaõnnestus osaliselt: nende lehekülgede tekst puudub (vead: {count}).",
      pictures_unread:
        "Lugemata pildid: {count}. Ületatud on dokumendi piltide maksimaalne arv, pilte ei ole võimalik kirjeldada või piltide kirjeldusi ei ole määratud. Väikeseid ikoone ja pilte, mis korduvad ikka ja jälle (näiteks logo igal slaidil), ei arvestata.",
      pages_without_text:
        "Lehekülgi ilma tekstita: {count}. Tühjad või skaneeringud, mida tekstituvastus ei suutnud lugeda.",
      pages_unknown: "Lehekülgede arvu ei õnnestunud tuvastada, seega ei saa kontrollida, kas kõik leheküljed loeti.",
      notes_unread: "Slaidid, mille esineja märkmeid ei õnnestunud lugeda: {count}.",
      formulas_without_value:
        "Valemiga, kuid salvestatud tulemuseta lahtrid: {count}. Academy ei arvuta valemeid: avage fail selle programmis, salvestage see ja saatke uuesti.",
    },
    progress: {
      bytes: "{done}. {total}. loetud",
      bytesSoFar: "{done} loetud",
      rows: "Rida {done} {total}",
      rowsSoFar: "{done} rida seni",
      pages: "Lehekülg {done} / {total}",
      pagesSoFar: "{done} lehekülge seni",
    },
    structureOnly:
      "Inimesi käsitlev dokument: säilitatakse ainult selle ülesehitus (osad, väljad ja nende tähendus), ilma väärtuste ja inimesteta.",
    reason: {
      review_required:
        "Ootab teie kontrollmudelit: kaitserežiimis loetakse dokumente ainult selle kaudu. Seadista see jaotises Andmekaitse.",
      review_changed:
        "Ootab: teie kontrollmudeli aadress või sertifikaat on pärast kinnitamist muutunud. Kinnita see jaotises Andmekaitse uuesti.",
      review_failed:
        "Ootab: teie kontrollmudel pole kättesaadav. Ükski teine mudel ei loe selle asemel; peagi proovitakse uuesti.",
      review_managed_changed:
        "Ootab: platvormi poolt teile majutatava kontrollmudeli server muutus. Platvorm kontrollib seda; seni saate selle jaotises Andmekaitse välja lülitada ja kasutada oma.",
      review_managed_failed:
        "Ootab: platvormi poolt teile majutatav kontrollmudel pole kättesaadav. Ükski teine mudel ei loe selle asemel; peagi proovitakse uuesti.",
      protection_review: "Kaitserežiim: säilitati ainult ülesehitus; inimene kinnitab selle enne kasutamist.",
      review_expired:
        "Ootas analüüsi seitse päeva: selle tekst kustutati. See loetakse allika järgmisel sünkroonimisel uuesti.",
      structure_leak:
        "Ülesehituse kirjeldus näib kordavat originaalist pärit väärtust. Kontrolli seda enne kasutamist.",
      structure_unrecognised:
        "Välja jäetud: inimesi käsitlev dokument, mille ülesehitust ei õnnestunud kindlalt ära tunda. Ei teksti ega kirjeldust ei säilitata.",
      people_partial:
        "Isikuandmed eemaldati, kuid dokument on pikem, kui nende otsing ulatus. Kontrolli seda enne kasutamist.",
      personal_data:
        "Välja jäetud: see käsitleb inimesi (avaldus, personalitoimik, hinnang vms). Ei teksti ega kokkuvõtet ei säilitata.",
      excluded_by_admin: "Administraator on selle välja jätnud.",
      skipped_by_admin:
        "Administraator jättis selle vahele: seda ei analüüsita uuesti, ka siis, kui see allikas muutub.",
      content_type_unsupported: "Sellist sisu veel ei töödeldata.",
      file_type_unsupported: "Seda failitüüpi ei saa lugeda.",
      file_type_mismatch: "Faili sisu ei vasta selle nimele, seetõttu seda ei loetud.",
      table_unreadable:
        "Tabelit ei õnnestunud lugeda: selle sisu ei ole kehtiv leht (või selles on deklareeritud dokumenditüüp).",
      table_reader_failed:
        "Platvormi tabelilugeja ei suutnud seda faili lugeda; põhjus ei ole failis endas. Platvormi haldaja näeb põhjust logis.",
      table_too_large: "Tabel on liiga suur, et seda platvormi mälus ja ettenähtud aja jooksul lugeda.",
      unpacked_too_large: "Fail pakib lahti suuremaks, kui platvorm lubab, seetõttu seda ei loetud.",
      image_too_large: "Pildil on rohkem piksleid, kui platvorm lubab, seetõttu seda ei loetud.",
      active_content:
        "Fail sisaldab midagi, mis käivitub (makrod, skriptid, manustatud programmid), seetõttu seda ei loetud.",
      malware_found: "Viirusetõrje leidis failist pahavara. Fail kustutati lugemata.",
      scanner_unavailable: "Viirusetõrje polnud saadaval; fail loetakse järgmisel sünkroonimisel.",
      no_speech_recognition:
        "Organisatsioonil pole oma kõnetuvastust ühendatud, seetõttu salvestist ei kuulatud. Ühenda see jaotises Integratsioonid → AI.",
      media_too_long: "Salvestis on pikem, kui platvorm lubab, seetõttu seda ei loetud.",
      instructions_suspected:
        "Tekst näib andvat tehisintellektile juhiseid või sisaldab peidetud teksti. Kontrolli seda enne kasutamist.",
      unreadable: "Faili ei õnnestunud lugeda.",
      encrypted:
        "Fail on krüpteeritud või parooliga kaitstud, mistõttu seda ei suudetud lugeda. Salvesta see ilma kaitseta ja laadi uuesti üles.",
      ocr_failed: "Selle faili puhul ebaõnnestus teksti tuvastamine (OCR), seega sellest midagi sisse ei loetud.",
      reader_unavailable: "Dokumendilugeja ei olnud kättesaadav; see loetakse uuesti järgmise sünkroniseerimise ajal.",
      empty: "Dokumendis puudub tekst.",
      refused: "Analüüs lükati tagasi.",
      bad_analysis: "Analüüs ei andnud kasutatavat tulemust.",
      analysis_failed: "Analüüs ebaõnnestus.",
      analysis_retrying: "Analüüsikatse ebaõnnestus; seda proovitakse mõne minuti pärast uuesti.",
      analysis_timeout_retrying: "Keelemudel vastas liiga kaua; analüüsi proovitakse mõne minuti pärast uuesti.",
      analysis_timeout:
        "Analüüs ületas korduvalt ajapiirangu ja katkestati. Kontrolli kontrollmudelit või keelemudelit ning lase dokumenti seejärel uuesti analüüsida.",
      budget_exhausted: "Organisatsiooni tänane tehisintellekti eelarve on ära kasutatud; analüüs jätkub homme.",
      ai_not_connected:
        "Oodatakse keelemudelit: analüüs algab, kui administraator ühendab selle menüüs „Integratsioonid“.",
      not_delivered:
        "Konnektor ei suutnud seda edastada (vt allika viimast sünkroniseerimist); seda küsitakse uuesti, kui see muutub, või analüüsige see uuesti.",
      limit_documents:
        "Teie organisatsiooni dokumentide piirang on täis; see lisatakse mõnel hilisemal sünkroniseerimisel, kui ruumi tekib.",
      limit_storage:
        "Teie organisatsiooni salvestusruumi piirang on täis; see lisatakse mõnel hilisemal sünkroniseerimisel, kui ruumi tekib.",
      limit_file_reads: "Tänane failide lugemise limiit on täis; see loetakse mõnel hilisemal sünkroniseerimisel.",
      copy_protected:
        "PDF on krüpteeritud ja võib piirata ainult kopeerimist. Seda ei saa skriptide ega muu aktiivse sisu suhtes kontrollida, sest see on krüpteeritud. See loetakse, kui administraator kinnitab, et teie organisatsioon tohib selle sisu kasutada (üleslaaditud fail siis, kui see selle kinnitusega uuesti üles laaditakse); kui selle avamiseks on vaja parooli, jääb see välja.",
    },
    types: {
      policy: "Poliitika",
      process: "Protsess",
      guide: "Juhend",
      product: "Toode",
      faq: "KKK",
      onboarding: "Sisseelamine",
      training: "Koolitus",
      minutes: "Protokollid",
      template: "Mall",
      other: "Muu",
    },
    value: {
      high: "Kõrge",
      medium: "Keskmine",
      low: "Madal",
      none: "Puudub",
    },
    sensitivityLevel: {
      internal: "Sisemine",
      confidential: "Konfidentsiaalne",
      personal: "Isiklik",
    },
    noSummary: "Kokkuvõtet pole.",
    trainingValue: "Koolitusväärtus",
    sensitivity: "Tundlikkus",
    restricted: "Õigused",
    restrictedYes: "Allikas annab sellele dokumendile oma õigused",
    department: "Osakond",
    validity: "Kehtiv",
    version: "Versioon",
    validityProposed: "AI poolt loetud ja veel kinnitamata: sellel pole mingit mõju, kuni te seda kinnitate",
    validityConfirmed: "Kinnitatud",
    validityEdit: "Kinnitage versioon ja kehtivus",
    validityFrom: "Kehtib alates",
    validityUntil: "Kehtib kuni",
    validityVersion: "Versioon",
    validityConfirm: "Kinnita",
    validityCancel: "Tühista",
    language: "Keel",
    passages: "Lõigud",
    duplicate: "Duplikaat",
    duplicateYes: "Sama tekst on teises dokumendis",
    nearDuplicate: "Peaaegu sama",
    nearDuplicateOf: "Peaaegu sama tekst kui „{title}“",
    readers: "Lugejad (allikast)",
    labels: "Sildid",
    accessUnknown: "Allikas ei ole seda märkinud: kehtib allika sihtrühm",
    modified: "Muudetud",
    analysed: "Analüüsitud",
    original: "Originaal",
    release: "Avalda",
    exclude: "Jäta välja",
    excludeConfirm: "Kas soovite selle dokumendi välja jätta? Sel juhul kustutatakse selle lõigud.",
    reanalyse: "Analüüsi uuesti",
    reread: "Loe uuesti",
    rereadConfirm:
      "Kas lugeda see dokument allikast uuesti, algusest? Kõik, mis selle jaoks praegu käib, peatatakse ja see analüüsitakse uuesti (sinu organisatsiooni tehisintellektiga).",
    viewOriginal: "Vaata originaali",
  },
  review: {
    intro:
      "Siin ootavad konfidentsiaalsed dokumendid ja need, millel on allikas eraldi juurdepääsuõigused. Avaldage need allika sihtrühmale või jätke need välja.",
    empty: "Läbivaatamiseks pole midagi.",
  },
  topics: {
    intro:
      "Analüüs pakub välja teemastruktuuri. Muutke seda ja kinnitage see: kinnitatud teemadest saavad teie organisatsiooni oskused, mida kasutavad õppetunnid ja õppeteed, ning dokumendid liigitatakse nende alla.",
    proposedTitle: "Ettepanek",
    proposedIntro:
      "Nimetage ettepanekuid ümber, paigutage neid üksteise alla, ühendage või kustutage, seejärel kinnitage need.",
    noProposals: "Ettepanekuid pole.",
    confirmedTitle: "Kinnitatud",
    noConfirmed: "Kinnitatud teemasid pole veel.",
    confirm: "Kinnita kõik",
    confirmed:
      "{count, plural, one {# teema kinnitatud} other {# teemat kinnitatud}}. Dokumendid paigutatakse nende alla.",
    propose: "Tee uus ettepanek",
    proposalAsked: "Seni analüüsitud dokumentide põhjal koostatakse ettepanek.",
    proposing: "Teemastruktuuri pakutakse välja…",
    filing: "Dokumendid paigutatakse kinnitatud teemade alla…",
    documents: "{count, plural, =0 {dokumente pole} one {# dokument} other {# dokumenti}}",
    name: "Nimi",
    parent: "Ülemteema",
    noParent: "Ülemine tase",
    mergeInto: "Ühenda teemaga",
    merge: "Ühenda",
    deleteConfirm: "Kas kustutada teema {name}? Dokumendid jäävad alles.",
    add: "Uus teema",
    addButton: "Lisa",
  },
  map: {
    title: "Teadmiste kaart",
    totals:
      "{documents, plural, one {# dokument} other {# dokumenti}}: {ready} valmis, {review} läbivaatamiseks, {excluded} välja jäetud",
    usage: "AI sel kuul: {tokens} tokenit {calls} päringus",
    documents: "{count, plural, other {# dokumenti} one {# dokument}}",
    highValue: "{count} kõrge koolitusväärtusega",
    review: "{count} läbivaatamiseks",
    conflicts: "{count, plural, one {# vastuolu} other {# vastuolu}} dokumentide vahel",
    fresh: "{percent}% ajakohased",
    unfiled: "{count, plural, one {# dokument ei kuulu} other {# dokumenti ei kuulu}} ühegi teema alla.",
  },
  search: {
    onlySource: "ainult allikas „{name}“",
    fromSource: "Allikas: {name}",
    names: {
      live: "Nimed loeti sinu jaoks otse allikast; akadeemia neid ei salvesta.",
      hidden:
        "Nimed eemaldatud: allikas ei ütle, kes tohib seda lugeda, sina ei kuulu nende hulka või see ei vastanud.",
    },
    showAll: "Näita kogu lõiku",
    showLess: "Näita vähem",
    label: "Otsi teadmisi",
    placeholder: "Otsi lõike sõnade või tähenduse järgi…",
    search: "Otsi",
    searching: "Otsitakse…",
    hybrid: "Leitud sõnade ja tähenduse järgi.",
    textOnly:
      "Leitud ainult sõnade järgi (tähenduse järgi otsimiseks seadistage vektoresitused menüüs „Integratsioonid“).",
    none: "Avaldatud dokumentidest ei leitud midagi.",
    matchedBy: {
      text: "Sõnad",
      vector: "Tähendus",
      both: "Sõnad ja tähendus",
    },
    pick: "Kasuta",
    picked: "Valitud",
  },
  passages: {
    title: "Salvestatud lõigud ({count})",
    intro:
      "Mida portaal sellest dokumendist hoiab, täielikult ja järjekorras – et kontrollida, kas iga rida ja lehekülg jõudis kohale. Lugemine logitakse.",
    number: "Lõik {n}",
    more: "Laadi veel",
    download: "Salvesta kõik tekstifailina",
  },
} satisfies Widen<typeof en>;
