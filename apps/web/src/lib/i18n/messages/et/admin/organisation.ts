// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../../en/admin/organisation";
import type { Widen } from "../../../types";

export default {
  organisation: {
    parts: {
      general: "Üldine",
      page: "Avalik lehekülg",
      legal: "Õiguslikud tekstid",
      branding: "Portaali välimus",
      domain: "Oma domeen",
      minors: "Alaealised",
    },
    title: "Profiil",
    hint: "Teie organisatsiooni nimi ja kirjeldus kuvatakse selle avalikul lehel, teenusepakkujate kataloogis, sisselogimisel, märkidel ja e-kirjades.",
    name: "Nimi",
    slug: "Teie lehe aadress jääb ümbernimetamisel samaks: /o/{slug}",
    region: {
      label: "Telefoninumbrite riik",
      hint: "{country}. Telefoninumbrid, mis on kirjutatud nii, nagu seal valitakse, ilma + või alguse 0-ta, tuvastatakse ja varjatakse küsimustes tehisintellektile ning teie teadmiste allikate dokumentides.",
      hintSeat: "Kahetäheline kood, nt DE või FR. Ilma selleta kehtib teie asukoht: {country}.",
      hintNone:
        "Kahetäheline kood, nt DE või FR. Ilma selleta tuvastatakse telefoninumbrid ainult nende kuju järgi: + või alguse 0-ga või rühmadena kirjutatud.",
    },
    timeZone: {
      label: "Organisatsiooni ajavöönd",
      hint: "Organisatsiooni paketikuu, statistika ja tähtajad kehtivad selles ajavööndis. Uued personalisüsteemi ühendused algavad selles.",
      earlier: "Ajavööndis {zone} algavad organisatsiooni päevad ja kuu {hours} tundi varem kui praegu.",
      later: "Ajavööndis {zone} algavad organisatsiooni päevad ja kuu {hours} tundi hiljem kui praegu.",
      same: "Ajavööndis {zone} algavad organisatsiooni päevad ja kuu samal ajal kui praegu.",
      confirm: "Muuda ajavööndit",
    },
    tagline: "Lühikirjeldus",
    taglineHint: "Üks või kaks lauset lehe ülaossa ja teenusepakkujate kataloogi. Jäänud tähemärke: {count}.",
    about: "Meie kohta (valikuline)",
    aboutHint: "Pikem tutvustus. Eraldage lõigud tühja reaga.",
    saved: "Profiil on salvestatud.",
    unsaved: "Salvestamata muudatused",
    publish: {
      title: "Avalik lehekülg",
      hint: "Leht teie logo, kirjelduse, avalike kursuste ja koolitajatega, mis on kuvatud ka teenusepakkujate kataloogis. Seda näevad platvormile sisse loginud inimesed; kõik teised registreeruvad kõigepealt.",
      label: "Avalda leht",
      address: "Aadress:",
      online: "Veebis",
      offline: "Avaldamata",
      view: "Ava leht",
      on: "Teie leht on veebis.",
      off: "Teie leht on võrguväljas.",
      internal:
        "Teie organisatsioon kasutab Academy ainult oma töötajate jaoks, seega pole tal avalikku lehekülge. Allpool olevad logo ja kirjeldused kuvatakse endiselt teie portaalis.",
    },
    audience: {
      title: "Kes kasutab Academy'd",
      hint: "Sõltuvalt sellest, kas koolitate ainult oma töötajaid või ka väljastpoolt tulijaid, määrab see, mida portaal teile pakub: avalik lehekülg, hinnad ja müük on seotud ainult välisosalejatega ning alles sel juhul vajate oma õiguslikke tekste.",
      unconfirmed: "Palun kontrollige",
      confirmedBy: "Kinnitas {name} {date}.",
      someone: "endine administraator",
      kinds: {
        internal: "Ainult meie enda töötajad",
        external: "Koos välisosalejatega",
      },
      hints: {
        internal:
          "Töötajad, praktikandid, internid ja teie heaks töötavad inimesed, sealhulgas vabakutselised. Ei avalikku lehekülge, ei hindu, ei müüki.",
        external:
          "Samuti väljastpoolt pärit kliendid või tasuta õppijad, tasuta või tasulised: avalik lehekülg, hinnad ja müük, koos teie enda õiguslike tekstidega.",
      },
      staffInformed:
        "Me teavitame oma töötajaid ise sellest, kuidas nende andmeid töödeldakse (näiteks meie töötajate privaatsusteates).",
      save: "Salvesta",
      confirm: "Kinnita",
      globalAdminsOnly: "Globaalne administraator kinnitab või muudab seda.",
      leaving: {
        title: "Üleminek ainult oma töötajatele:",
        page: "Teie avalik lehekülg lülitatakse maha.",
        prices:
          "Hinnaga pakkumised: {count}. Nende hinnad kaovad; avalikud kursused ja otseülekanded muutuvad sisemisteks.",
        noNew: "Keegi väljastpoolt ei saa enam liituda ega osta.",
        learners:
          "Välised õppijad: {count}. Nad säilitavad oma ostetud või broneeritud teenused; tagasimaksed, arved ja väljamaksed jätkuvad.",
        subscriptions: "Kehtivad tellimused: {count}. Lõpetage need esimesena.",
      },
      employeeNotice: "Teie töötajate privaatsusteade (valikuline)",
      employeeNoticeHint:
        "Link teie enda teatisele, näiteks teie intraneti lehel. Teie liikmete teated lisavad selle lingi platvormi privaatsuspoliitika kõrvale. Kui seda pole, märgitakse, et teie organisatsioon vastutab nende andmete eest töökohal.",
      employeeNoticeSaved: "Salvestatud.",
    },
    mascot: {
      parts: {
        choice: "Valik",
        names: "Nimi ja info",
        pictures: "Pildid",
        speech: "Hääle lisamine",
        remove: "Eemalda",
        rightsFirst: "Helifailide lisamiseks kinnitage esmalt õigused jaotises „Pildid“.",
        removeHint: "Kustutab teie enda maskoti komplekti; selle asemel hakatakse kasutama platvormi maskotti.",
      },
      title: "Õppimiskaaslase välimus",
      hint: "Kuidas AI-õppekaaslane teie töötajatele paistab. See on alati märgistatud kui AI.",
      operator: "Maskott",
      operatorHint: "Platvormi tegelane nägude ja poosidega.",
      neutral: "Neutraalne",
      neutralHint: "Tühi kujutis ilma iseloomujooneteta.",
      saved: "Salvestatud. Teie töötajad näevad muudatust järgmisel korral, kui nad portaali avavad.",
      own: "Oma maskott",
      ownHint: "Teie organisatsiooni oma tegelane, mis on allpool seadistatud.",
      ownNoFeature: "Teie pakett ei sisalda oma maskotti. Kaks kõrgemat paketti sisaldavad seda.",
      ownGlobalOnly: "Ainult teie globaalsed administraatorid saavad valida ja muuta teie oma maskotti.",
      fallbackPlan:
        "Teie pakett ei sisalda enam oma maskotti, seega näevad teie töötajad platvormi tegelast. Teie komplekt säilitatakse ja kuvatakse uuesti, kui teie pakett seda sisaldab.",
      fallbackNoSet: "Kuni pildid lisatakse, näevad teie töötajad platvormi tegelast.",
      fallbackBlocked:
        "Platvorm on teie maskoti blokeerinud, seega näevad teie töötajad blokeeringu kehtivuse ajal platvormi tegelast. Teie komplekt säilitatakse muutumatuna.",
      blocks: {
        title: "Platvormi poolt blokeeritud",
        intro:
          "Platvorm on blokeerinud siin loetletud sisu. Teie kasutajad ei näe seda blokeeringu kehtivuse ajal; teie maskotiga seotud sisu ei eemaldata ega muudeta. Blokeeringu tühistab ainult platvorm.",
        set: "Kogu maskott: teie meeskond näeb platvormi kujutist.",
        slot: "Pilt {slot}: teie meeskond näeb teie kogumikuga seotud pilti või neutraalset kujutist.",
        speech: "Kõnesilmus {variant}: teie organisatsiooni inimesed ei näe ega kuule seda.",
        since: "Alates {date}",
        reason: "Põhjus: {facts}",
        law: "Alus: seadus, {rule}",
        terms: "Alus: kasutustingimused, {rule}",
        statement: "Põhjenduskiri nr {ref}, saadetud ka teie globaalsetele administraatoritele e-posti teel.",
        change:
          "Saate oma maskoti pilte endiselt muuta. Asendatud pilt või kõnesilmus jääb blokeerituks, kuni platvorm blokeeringu tühistab. Võite selle ka muutmata jätta ja taotleda läbivaatamist.",
        review: "Taotlege läbivaatamist",
        previewOnlyYou:
          "Blokeeritud – seda eelvaadet näete ainult teie kui globaalne administraator. Teie kasutajad seda ei näe.",
      },
      set: {
        title: "Teie enda maskott",
        intro:
          "Teie tegelase nimi ja pildid. Teie kasutajad näevad seda ainult siis, kui valite ülalt „Oma maskott”. Pildita lahtris kuvatakse seotud pilt teie kogust, seejärel neutraalne tegelane, mitte kunagi platvormi oma.",
        none: "Andke oma tegelasele kõigepealt nimi; seejärel lisage tema pildid.",
        name: "Nimi",
        nameHint: "Nagu see on kirjas, nt ekraanil.",
        spokenName: "Hääldus",
        spokenNameHint:
          "Kuidas hääled seda hääldavad. Kirjutage see nii, nagu see kõlab, kui nime võidakse valesti hääldada.",
        save: "Salvesta",
        saved: "Salvestatud.",
        readOnly: "Ainult teie globaalsed administraatorid saavad teie maskotti muuta.",
        noFeature:
          "Kui teie pakett ei sisalda oma maskotti, saate komplekte vaadata ja sealt elemente kustutada, kuid uusi lisada ei saa.",
      },
      about: {
        title: "Kujutise kohta",
        hint: "Kirjeldage, kes on teie maskott, milline on tema iseloom ja lühike lugu. Õppeassistent kasutab seda vastust, kui temalt küsitakse, kes ta on. Ta jääb tehisintellekti assistendiks ja teatab seda ka ise.",
        rules: "Lihttekst, maksimaalselt {max} tähemärki keele kohta. Ei HTML-i, linke ega veebiaadresse.",
        save: "Salvesta",
      },
      rights: {
        label: "Meil on õigused nendele piltidele.",
        hint: "Kinnitage seda enne iga üleslaadimist. See salvestatakse komplektiga ja auditeerimisprotokolli.",
        needed: "Veenduge esmalt, et teie organisatsioonil on õigused nendele piltidele.",
      },
      folder: {
        title: "Laadige kaust üles",
        hint: "Vali kaust, kus pildid on nimetatud nende slotide järgi, nt emoji.smile.png või role.courses.portrait.png (PNG, WebP või JPEG, kuni 15 MB ja 4096 pikselit igaühe puhul). Hääletükid paigutatakse kaustadesse nagu speech.nod/, millest igaühel peab olema oma WebM-fail, sprite ja timing.json. Kõik läheb lõpus üheaegselt eetrisse.",
        choose: "Vali kaust",
        plan: "{pictures} pildid, {speech} kõnesilmused, {skipped} vahele jäetud.",
        done: "{done} pildid ja kõnesilmused on eetris.",
        nothing: "Selles kaustas ei leitud ühtegi kasutatavat elementi.",
        failed: "Mitte kasutatud:",
        skipped: "Sõnumid jäeti vahele",
        skippedUnknown: "ei ole pesa nimi",
        skippedTwice: "sama pesa jaoks teine pilt",
        skippedSpeech: "kõnesilmus vajab täpselt ühte WebM-faili, ühte sprite'i ja faili timing.json",
        skippedFolder: "ei ole kõnesilmuse kaust",
        badTiming: "timing.json-faili ei saa lugeda",
        draftOpen: "Eelmine kausta üleslaadimine jäi lõpetamata.",
        dropDraft: "Jäta see kõrvale",
      },
      slots: {
        title: "Pildid",
        summary: "{slots}-slotid, {speech}-kõnesilmused, {kb} KB.",
        none: "Pilte pole veel.",
        empty: "Tühi",
        fallsBack: "näitab {slot}",
        neutral: "neutraalne tegelane",
        replace: "Asenda",
        editAlt: "Alternatiivtekst",
        remove: "Eemalda",
        confirmRemove: "Kas soovite pildi {slot} kustutada? Siis näevad teie kasutajad {fallback}.",
        blocked: "Platvormi poolt blokeeritud",
        altHint:
          "Kirjeldab pilti inimestele, kes seda näha ei saa. {name} tähistab teie tegelase nime. Kuni 200 tähemärki koos nimega. Vajalik on inglise keel.",
        cancel: "Tühista",
        groups: {
          emoji: "Meeleolud",
          pose: "Asendid",
          role: "Valdkonnad",
          portrait: "Portree",
          symbol: "Sümbolid",
        },
      },
      speech: {
        title: "Kõnesilmused",
        hint: "Valige loopi kaust: WebM (VP9 alfa-kanaliga, ruudukujuline), sprite ja timing.json.",
        empty: "Puudub",
        frames: "{frames} kaadrit, {ms} ms, {size} px",
        confirmRemove: "Kas soovite kõnesilmust {variant} kustutada?",
        blocked: "Platvormi poolt blokeeritud",
      },
      remove: {
        button: "Eemalda oma maskott",
        confirm:
          "Kas soovite eemaldada oma maskoti koos kõigi piltidega? Siis näevad teie kasutajad platvormi sümbolit. Seda toimingut ei saa tagasi võtta.",
      },
    },
    logo: {
      title: "Logo",
      pageTitle: "Logo avalikul lehel",
      hint: "JPEG, PNG või WebP, kuni 2 MB. Parim on lai logo läbipaistval või valgel taustal.",
      upload: "Laadi logo üles",
      replace: "Vaheta logo välja",
      remove: "Eemalda",
      uploading: "Üleslaadimine…",
      saved: "Logo salvestatud.",
    },
    contact: {
      title: "Kontakt ja lingid",
      hint: "Kõik on vabatahtlikud. Kuvatakse teie avalikul lehel. Kasutage https-aadresse: veebisait kuvab ainult neid.",
      website: "Veebisait",
      email: "E-post",
      phone: "Telefon",
      links: "Veel linke",
      linkLabel: "Silt, nt LinkedIn",
      linkUrl: "Aadress",
      addLink: "Lisa link",
    },
    withdrawal: {
      title: "Taganemisõiguse kinnitused",
      hint: "Enne kui keegi ostab teie digitaalset kursusesisu, märgib ta kaks eraldi kasti: sõnaselge nõusoleku, et alustate selle edastamist enne 14-päevase taganemistähtaja lõppu, ja kinnituse, et ta kaotab taganemisõiguse, kui edastamist alustatakse. Kinnituskiri tsiteerib mõlemat koos nende andmise ajaga.",
      seat: "Teie asukohariik",
      seatHint:
        "Kahetäheline kood, nt EE või DE. Kui seda pole, loetakse kehtivaks teie turuplatsi müüja andmetes märgitud riik: {country}.",
      seatHintNone: "Kahetäheline kood, nt EE või DE.",
      confirmations: "Küsida enne ostu mõlemat kinnitust",
      required: "Nõutav organisatsioonidele, mille asukoht on ELis või EMPs, või kui asukohta ei ole märgitud.",
      optional:
        "Kui teie asukoht on väljaspool ELi ja EMPd, otsustate teie, kas ostjad märgivad mõlemad lahtrid; kui neid ei märgita, märgivad nad ühte loobumislahtrisse.",
    },
    legal: {
      title: "Õiguslikud tekstid",
      howTitle: "Kus neid kuvatakse ja millal neid vaja on",
      notSet: "Määramata",
      set: "Seadista",
      neededForSales: "Müügiks vajalik",
      hint: "Teie enda õiguslikud tekstid, millele on viidatud seal, kus inimesed teiega liituvad või teilt ostavad. Valige igaühe puhul, kuidas te seda esitate: link teie enda lehele, Termly poliitika (selle ID, vaataja aadress või sisseehitatud kood) või kirjutage tekst siia.",
      where:
        "Need kuvatakse teie organisatsiooni profiilis veebisaidil ja ainult seni, kuni teie leht on avaldatud. Sisse logitud kasutajad leiavad need ka portaalist. Kui koolitate ainult oma töötajaid, ei pea te midagi avaldama.",
      platform:
        "Academy kasutustingimused ja privaatsuspoliitika kehtivad alati samuti: need reguleerivad Academy enda kasutamist. Teie omad hõlmavad seda, mida te ise teete: mida pakute ja müüte, milliste AI-teenusepakkujatega te koostööd teete ja kuidas te oma liikmete andmeid kasutate.",
      selling:
        "Müüd kursusi tarbijatele? Siis peate esitama oma väljaandjaandmed, privaatsuspoliitika, müügitingimused ja taganemise teabe.",
      missing:
        "Kui teie leht on avalikult müügil, kuid need puuduvad, kuvatakse teade: {documents}. Leht jääb siiski avalikku, kuid uute hindade kuvamine ootab, kuni need lisatakse.",
      privacyMissing:
        "Teie privaatsusteade puudub. Teie liikmete teated viitavad seetõttu ainult platvormi privaatsuspoliitikale ja märgivad, et teie oma pole veel olemas. Lisage oma teade allpool: see peaks hõlmama seda, kuidas teie organisatsioon Academy't kasutab.",
      view: "Näita oma lehel",
      kind: "Kuidas seda pakute",
      kinds: {
        link: "Link",
        termly: "Termly",
        text: "Kirjutage siia",
      },
      placeholders: {
        link: "https://…",
        termly: "Termly poliitika ID, vaataja aadress või sisseehitatud kood",
      },
      write: "Kirjutage",
      preview: "Eelvaade",
      markdownHint:
        "Markdown: # pealkirjad, **paks**, loendid, tabelid ja lingid. Pilte ja HTML-i ei toetata. Jäänud on {count}.",
      previewEmpty: "Hetkel pole midagi näidata.",
      previewNote: "Avaldatud tekst säilitab selle struktuuri; selle välimus järgib lehekülge, millel see kuvatakse.",
      docs: {
        imprint: "Väljaandja andmed",
        privacy: "Andmekaitse teade",
        terms: "Osalemistingimused",
        sales: "Müügitingimused",
        withdrawal: "Teave taganemisõiguse kohta",
      },
      hints: {
        imprint: "Teie organisatsiooni nimi, aadress, e-post, registreerimis- ja käibemaksunumber.",
        privacy:
          "Mida teete oma liikmete andmetega: teie eesmärgid, teie poolt ühendatud tehisintellekti pakkujad, pakkumisi käsitlevad e-kirjad, teie maksepakkuja.",
        terms: "Vabatahtlik: teie kursustel ja tundidel osalemise eeskirjad.",
        sales: "Teie kursuste müügitingimused.",
        withdrawal: "Tarbijate 14-päevane taganemisõigus koos näidisvormiga.",
      },
    },
    trainers: {
      title: "Lehel kuvatavad koolitajad",
      hint: "Vali, millised treenerid teie lehel kuvatakse ja millises järjekorras. Valida saab ainult neid treenereid, kes on oma avalik profiil sisse lülitanud (Minu konto → Profiil → Avalik koolitajaprofiil).",
      none: "Ükski koolitaja pole veel oma avalikku profiili sisse lülitanud.",
      noneShown: "Veel ei kuvata ühtegi koolitajat.",
      shown: "{count, plural, one {Kuvatakse # koolitaja} other {Kuvatakse # koolitajat}}",
      available: "Saadaval",
      show: "Näita",
      hide: "Peida",
      up: "Liiguta {name} üles",
      down: "Liiguta {name} allapoole",
      noHeadline: "Lühipealkirja pole",
      photoPrivate: "foto pole avalik",
    },
  },
} satisfies Widen<typeof en>;
