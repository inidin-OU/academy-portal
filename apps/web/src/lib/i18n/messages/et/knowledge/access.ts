// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../../en/knowledge/access";
import type { Widen } from "../../../types";

export default {
  conflicts: {
    title: "Vastuolud",
    intro:
      "Need sama teemat käsitlevad dokumendid ütlevad erinevaid asju. Parandage need nende allikas ja märkige seejärel vastuolu lahendatuks: töötajaid koolitatakse nende sisu põhjal.",
    version: "Versioon {version}",
    changed: "Muudetud {date}",
    resolved: "Lahendatud",
    dismissed: "Ei ole vastuolu",
  },
  courseSources: {
    notice:
      "Koostatud AI abil teie organisatsiooni dokumentide põhjal. Kontrollige iga õppetundi selle allikate järgi ja parandage see enne kursuse avaldamist.",
    label: "Allikad:",
    changed: "muudetud alates",
    gone: "pole enam teadmiste hulgas",
  },
  freshness: {
    summary:
      "{count, plural, one {# õppetund põhineb} other {# õppetundi põhinevad}} allikatel, mis on pärast koostamist muutunud. Koostage need uuesti või uuendage neid ise ja kinnitage, et need on ajakohased.",
    badge: "{count, plural, one {Allikad on muutunud (# õppetund)} other {Allikad on muutunud (# õppetundi)}}",
    changed: "Allikas on muutunud alates:",
    gone: "Allikas pole enam kättesaadav:",
    revise: "Koosta uuesti allikate põhjal",
    revising: "Õppetundi koostatakse uuesti praeguste allikate põhjal…",
    ready: "Uus kavand on valmis. Kontrollige seda enne rakendamist.",
    showDraft: "Näita kavandit",
    hideDraft: "Peida kavand",
    apply: "Rakenda",
    dismiss: "Sulge",
    failed: "Redigeerimine ebaõnnestus: {error}",
    confirm: "Uuendasin ise – märgi ajakohaseks",
    confirmHint: "Võtab allikad sellisena, nagu need praegu on; teade sulgub.",
  },
  access: {
    intro:
      "Dokumendi lugemisõigused tulenevad selle allikast: rühmad, inimesed, kõik ja sildid. Siin otsustate, millised sildid piiravad lugemist, millised meeskonnad esindavad rühmi, mida portaal ise paigutada ei suuda, ning mida koolitajad võivad näha lisaks oma õigustele. Otsing, AI-õppekaaslane ja kursuste kavandid kasutavad ainult seda, mida inimene näha tohib.",
    groupsTitle: "Allikatest pärit rühmad",
    groupsIntro:
      "Microsoft Entra ja Google’i rühmad sobitatakse inimestega automaatselt. Muude rühmade (nt Confluence’i, SharePointi saidirühmade või Entra-väliste Windowsi rühmade) puhul valige meeskonnad, kelle liikmed neisse kuuluvad.",
    noGroups: "Rühmi pole veel: need ilmuvad, kui konnektorid on õigused edastanud.",
    labelsTitle: "Sildid",
    labelsIntro:
      "Dokumentide sildid, näiteks tundlikkussildid. Lugemist piirav silt lubab selle dokumente lugeda ainult valitud meeskondade liikmetel, lisaks allika õigustele.",
    noLabels: "Sildid puuduvad.",
    restricts: "Piirab lugemist",
    restrictsShort: "piirab",
    groupTeams: "Meeskondade liikmed:",
    noTeams: "Meeskondi veel pole: looge need jaotises „Meeskonnad“ (või sünkroniseerige oma kataloogist).",
    clearedTeams: "Lubatud:",
    addTeam: "Lisa meeskond…",
    refresh: "Loe kõigi rühmi uuesti",
    refreshed:
      "{count, plural, one {# inimese rühmad loetakse} other {# inimese rühmad loetakse}} järgmiste minutite jooksul uuesti.",
    trainersTitle: "Koolitajad",
    trainersIntro:
      "Koolitajad näevad seda, mida nende enda õigused lubavad. Võite anda neile kogu teabe või ainult nende valdkondade rühmad ja sildid, mille kohta nad koolitust korraldavad.",
    noTrainers: "Koolitajaid pole.",
    allKnowledge: "Kogu teave",
    areas: "Valdkonnad:",
    addArea: "Lisa rühm või silt…",
    checkTitle: "Mida kasutaja näeb?",
    resolve: "Loe rühmi uuesti",
    sees: "Saab lugeda {documents} dokumenti {total} dokumendist; koolitajana {asTrainer}.",
    resolvedAt: "Rühmad loetud {time}.",
    notResolved: "Rühmi pole veel loetud.",
    everyone: "Kõik",
    via: {
      email: "aadress",
      directory: "kataloog",
      team: "meeskond",
      mapping: "määratud",
    },
    systems: {
      entra: "Entra",
      ad: "Windows",
      google: "Google",
      sharepoint: "SharePoint",
      confluence: "Confluence",
      purview: "Purview",
      email: "E-post",
      domain: "Domeen",
      org: "Organisatsioon",
      drive_label: "Ketta silt",
    },
  },
  audience: {
    title: "Kes võivad seda kursust läbida",
    previewTitle: "Kes võiksid seda läbida",
    openToAll: "Kõik organisatsiooni liikmed saavad allikaid lugeda.",
    restricted:
      "Kõiki selle allikaid saavad lugeda {people} inimest {total} inimesest. Ainult neile saab kursuse määrata.",
    labels: "silt {names}",
    classes: "klassid {names}",
  },
  live: {
    title: "Otsi allikatest reaalajas",
    intro:
      "Otsib konnektorite kaudu, mis allikates praegu leidub (konnektorite enda juurdepääsuga, seetõttu ainult siin), ja näitab iga kirje puhul, kas see on Academys juba olemas.",
    placeholder: "Allikatest otsitavad sõnad…",
    search: "Otsi reaalajas",
    searching: "Allikate otsimine…",
    none: "Sellest allikast ei leitud midagi.",
    noSources: "Ühtegi teie allikat ei saa reaalajas otsida.",
    notHeld: "Academys veel pole",
    sync: "Sünkroniseeri kohe",
    syncRequested: "Sünkroniseerimine taotletud",
    errors: {
      connector_offline: "Konnektor ei ole võrgus.",
      connector_timeout: "Konnektor ei vastanud õigeaegselt.",
      source_denied: "Allikas keeldus otsingust.",
      not_supported: "See konnektor ei toeta reaalajas otsingut.",
      other: "Otsing selles allikas ebaõnnestus.",
      detail: "Üksikasjad: {detail}",
    },
  },
  privacy: {
    process: {
      title: "Kuidas dokumenti kontrollitakse",
      meta: "Seitse sammu, iga dokumendi puhul samad",
      read: {
        title: "Lugemine",
        text: "Fail loetakse ja selle tekst on pitseeritult kontrollialal. Seda ei otsita veel ja ükski mudel seda ei loe.",
      },
      filter: {
        title: "Esimene puhastus",
        text: "Kindlad mustrid ja platvormi serveris töötav nimetuvastus eemaldavad nimed, e-posti aadressid, telefoninumbrid jms. Alles seejärel loeb analüüs algust ja liigitab dokumendi.",
      },
      review: {
        title: "Teie kontrollmudel",
        text: "Kui olete selle seadistanud, loeb teie oma mudel dokumendi uuesti ja leiab, mida filter ei märganud; inimesi käsitleva dokumendi puhul eraldab see sildid väärtustest. Kaitserežiimis on see kohustuslik.",
        textManaged:
          "Teie kontrollmudel, teie oma või see, mida platvorm teie jaoks majutab, loeb dokumendi uuesti ja leiab, mida filter ei märganud; inimesi käsitleva dokumendi puhul eraldab see sildid väärtustest. Kaitserežiimis on see kohustuslik.",
      },
      understand: {
        title: "Mõistmine",
        text: "Teie organisatsiooni mudel saab ainult puhastatud teksti, inimesi käsitleva dokumendi puhul ainult selle karkassi, ning selgitab sisu ja ülesehitust.",
      },
      check: {
        title: "Kontroll enne säilitamist",
        text: "Kui tulemuses ilmub originaali väärtus (number, kuupäev, nimi, initsiaalid), ei säilitata midagi valmisolevana: dokument ootab jaotises Kontrolli.",
      },
      state: {
        title: "Olek",
        text: "Valmis: seda kasutatakse. Kontrolli: inimene kinnitab, laseb uuesti lugeda või jätab välja. Välja jäetud: seda ei kasutata, koos põhjusega.",
      },
      tidy: {
        title: "Koristamine",
        text: "Toortekst kontrollialal kustutatakse kohe, kui dokument on valmis, hiljemalt seitsme päeva pärast.",
      },
    },
    review: {
      title: "Teie kontrollmudel",
      meta: "Mudel teie oma serveris (vabatahtlik, kaitserežiimis kohustuslik)",
      metaManaged:
        "Mudel teie oma serveris või platvormi poolt teie jaoks majutatud (vabatahtlik, kaitserežiimis kohustuslik)",
      optional:
        "Vabatahtlik: mudel teie oma serveris (vLLM, Ollama või llama.cpp) loeb iga dokumendi kõigepealt uuesti, leiab inimesed, keda filter ei märganud, ja mõistab ülesehitusi, mida platvorm ära ei tunne. Piisab väikesest 2–3 miljardi parameetriga mudelist protsessoril.",
      required: "Kaitserežiim on sees: dokumente loetakse ainult teie kontrollmudeli kaudu. Ilma selleta need ootavad.",
      url: "Serveri aadress",
      urlHint:
        "Ainult https, võtmega. Pilveteenuste API-d (OpenAI, Anthropic, Mistral, Azure OpenAI jms) lükatakse tagasi.",
      model: "Mudel",
      modelHint: "Nii, nagu server seda loetleb, nt qwen3.5:2b.",
      key: "Võti",
      keySet: "Võti on määratud: jäta väli tühjaks, et see alles jätta.",
      declaration:
        "Kinnitan, et see server kuulub meie organisatsioonile või töötab selle kontrolli all ega anna dokumendi teksti kolmandatele isikutele.",
      save: "Kontrolli ja salvesta",
      check: "Kontrolli uuesti",
      remove: "Eemalda",
      seen: "Nähtud aadressil {address}, sertifikaat {certificate}",
      checked: "kontrollitud {time}",
      state: {
        ok: "Valmis",
        changed: "Muutunud: kinnita uuesti",
        failed: "Pole kättesaadav",
      },
      server: {
        vllm: "vLLM",
        ollama: "Ollama",
        llamacpp: "llama.cpp",
      },
      managed: {
        badge: "Platvormi majutatud",
        state: {
          ok: "Valmis",
          changed: "Muutunud: platvorm kontrollib",
          failed: "Pole kättesaadav: platvorm tegeleb sellega",
        },
        intro:
          "Platvorm majutab seda kontrollmudelit teie organisatsiooni jaoks lisateenusena, mille olete tellinud; tingimused on kirjas selles tellimuses. Aadress ja võti jäävad platvormile; teie näete kasutatavat mudelit.",
        use: "Kasuta platvormi majutatud kontrollmudelit",
        onHint: "Sees: see loeb teie dokumente enne kõike muud. Teie enda seaded allpool on lukus ja jäävad alles.",
        offHint:
          "Väljas: loeb teie enda kontrollmudel allpool, kui olete selle seadistanud. Majutatud mudeli saate igal ajal uuesti sisse lülitada.",
        offRequired:
          "Kaitserežiim on sees: ilma kontrollmudelita teie dokumendid ootavad. Seadistage allpool oma või lülitage majutatud mudel uuesti sisse.",
        set: "Platvormi seadistatud {time}",
        switched: "ümber lülitatud {time}, {name}",
        locked:
          "Platvormi seadistatud: need väljad on kirjutuskaitstud. Oma kontrollmudeli seadistamiseks lülitage majutatud kontrollmudel välja.",
        hidden: "Platvormi seadistatud",
      },
    },
    protection: {
      title: "Kaitserežiim",
      intro:
        "Organisatsioonidele, kelle dokumendid on alati tundlikud: kliinikud, praksised, hooldusteenused, advokaadibürood, maksunõustajad ja teised ametisaladuse hoidjad. Kaitserežiimis loetakse dokumente ainult teie kontrollmudeli kaudu ning toimikutest tuletatu ootab inimese kinnitust. Haldaja lülitab selle sisse pärast teie deklaratsiooni kontrollimist; õiguslik alus jääb teie organisatsiooni vastutusele.",
      state: {
        off: "Väljas",
        requested: "Taotletud: haldaja kontrollib",
        on: "Sees",
        declined: "Tagasi lükatud",
      },
      requested: "Taotletud {time}",
      responsibility: "Organisatsioon ja vastutus",
      responsibilityHint: "Kes taotleb, kelle nimel, teie andmekaitse kontakt.",
      purposeBasis: "Eesmärk ja õiguslik alus",
      purposeBasisHint: "Milleks, kelle andmed, alus IKÜM art 6 järgi ja erand art 9 järgi, teie mõjuhinnang.",
      contractFlow: "Leping ja andmevoog",
      contractFlowHint:
        "Teie volitatud töötlejad, kus teie kontrollmudel töötab, kus andmed asuvad, millal need kustutatakse.",
      readiness: "Valmisolek",
      readinessHint: "Teie kontrollmudel testitud, kes dokumente kinnitab, kes mida näha tohib.",
      confirm:
        "Kinnitan, et need andmed on õiged ja et meie organisatsioon vastutab jätkuvalt oma töötlemise seaduslikkuse eest.",
      submit: "Taotle kaitserežiimi",
    },
  },
} satisfies Widen<typeof en>;
