// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../../en/admin/integrations";
import type { Widen } from "../../../types";

export default {
  platforms: {
    title: "Ühenda õppeplatvorm",
    subtitle:
      "Võimaldage kasutajatel avada teie kursusi Moodle’ist, Canvasest, Blackboardist või Brightspace’ist, kusjuures nende tulemused saadetakse automaatselt tagasi.",
    duplicate: "Teie organisatsioon on selle õppeplatvormi juba registreerinud (sama platvormi ID ja kliendi ID).",
    howTo: "Andke need andmed oma õppeplatvormi haldajale (ta lisab Academy „LTI 1.3 tööriistana“):",
    loginUrl: "Sisselogimise aadress",
    ownLoginUrl: "Selle platvormi sisselogimisaadress:",
    launchUrl: "Käivitusaadress",
    deepLinkUrl: "Kursusevaliku aadress",
    jwksUrl: "Avaliku võtme aadress",
    copied: "Kopeeritud",
    connected: "Ühendatud platvormid",
    none: "Ei ole veel ühtegi platvormi ühendatud.",
    remove: "Eemalda",
    removeConfirm: "Kas eemaldada {name}? Inimesed ei saa sealt enam kursusi avada.",
    addTitle: "Lisa platvorm",
    addHint: "Teie platvormi administraator saab need väärtused Academy lisamisel.",
    name: "Nimi",
    namePlaceholder: "Meie Moodle",
    issuer: "Platvormi ID (väljastaja)",
    clientId: "Kliendi ID",
    deploymentIds: "Paigalduse ID-d",
    deploymentIdsHint: "Eraldage need komadega.",
    authUrl: "Autoriseerimisaadress",
    tokenUrl: "Tokenite aadress",
    keysUrl: "Avaliku võtme aadress (JWKS)",
    add: "Lisa platvorm",
  },
  advanced: {
    intro: "Seaded, mida enamik organisatsioone kunagi muuta ei pea.",
    keys: {
      title: "Krüpteerimine",
      subtitle:
        "Vestlused AI-assistendiga ja mentorluse märkmed salvestatakse krüpteeritult teie organisatsiooni enda võtmega.",
      empty: "Võtit pole veel. See luuakse automaatselt, kui salvestatakse esimesed privaatsed andmed.",
      version: "Võti {version}",
      states: {
        active: "Kasutusel",
        retired: "Vana (endiselt loetav)",
        destroyed: "Hävitatud",
      },
      platformKey: "Haldab Academy",
      ownKey: "Teie võtmeteenus ({host})",
      rotate: "Loo uus võti",
      rotated: "Võti {version} on nüüd kasutusel.",
      reencrypt: "Krüpteeri vanemad andmed uuesti",
      reencrypted: "{count, plural, one {# kirje krüpteeriti} other {# kirjet krüpteeriti}} uuesti praeguse võtmega.",
      byokTitle: "Kasutage oma võtmeteenust",
      byokHint:
        "Organisatsioonidele, kes peavad oma võtmeid ise hoidma. Teie teenus pakib võtmed ja pakib need lahti; Academy ei näe kunagi teie peavõtit. Kui tühistate juurdepääsu, muutuvad andmed loetamatuks.",
      byokUrl: "Võtmeteenuse aadress",
      byokToken: "Juurdepääsutoken",
      byokSave: "Kasuta minu võtmeteenust",
      byokSaved: "Võtit {version} hoiab nüüd teie võtmeteenus.",
      destroyTitle: "Hävita kõik võtmed",
      destroyHint:
        "Ainult Academyst lahkumisel: kõik krüpteeritud andmed muutuvad jäädavalt loetamatuks, sealhulgas varukoopiates.",
      destroy: "Hävita kõik võtmed…",
      destroyMeta: "Ainult Academyst lahkumisel. Seda ei saa tagasi võtta.",
      destroyPrompt: "Seda toimingut ei saa tagasi võtta. Kinnitamiseks sisestage „{phrase}“.",
      destroyed: "{count, plural, one {# võti hävitati} other {# võtit hävitati}}.",
    },
    model: {
      title: "Õppemudel",
      subtitle:
        "Academy hindab, kui hästi iga õppija iga teemat tunneb. Piisava arvu vastuste korral kohandab süsteem hinnangut teie õppijate järgi. Teemad, mille kohta on liiga vähe andmeid, kasutavad mõistlikke vaikimisi väärtusi.",
      refit: "Värskenda kohe",
      refitting: "Uuendamine…",
      result: "{fitted} teemat (kokku {total}) on uuendatud teie õppijate vastuste põhjal.",
      empty: "Vastuseid pole veel piisavalt: kõigis teemades kasutatakse vaikimisi väärtusi.",
      colTopic: "Teema",
      colPrior: "Teadis juba",
      colLearn: "Õpib iga katse kohta",
      colSlip: "Hooletusest tingitud vead",
      colGuess: "Juhuslikult õiged vastused",
      colData: "Aluseks",
      data: "{learners} õppijat, {answers} vastust",
    },
  },
  payments: {
    title: "Veebimakse (Stripe)",
    intro:
      "Ühendage oma organisatsiooni Stripe'i konto, et inimesed saaksid tasulisi kursuseid osta. Ostjad maksavad Stripe'i turvalisel lehel; kursus avaneb niipea, kui Stripe on makse kinnitanud.",
    statusOwn: "Ühendatud kontoga {account}",
    statusOwnUnnamed: "Ühendatud teie Stripe-kontoga",
    statusMarketplace:
      "Maksed toimuvad platvormi turu kaudu: raha laekub platvormi Stripe'i kontole ja arve väljastab platvorm.",
    statusMarketplaceNotReady:
      "Müüte turu kaudu, kuid platvorm ei ole veel Stripe'i kontot ühendanud. Tasulisi kursusi ei saa veel osta.",
    statusNoWay: "Platvorm ei luba teie organisatsioonil hetkel müüa. Tasulisi kursusi ei saa osta.",
    statusNone: "Ühendust pole. Tasulisi kursusi ei saa veel osta.",
    live: "Reaalrežiim",
    test: "Testrežiim",
    keyHint: "Võti {hint}",
    step1: "Avage Stripe'i juhtpaneelis „Developers“ → „API keys“ ja kopeerige salajane võti.",
    step2:
      "Avage „Developers“ → „Webhooks“ → „Add endpoint“, kleepige sinna see aadress ja valige järgmised sündmused:",
    step3: "Salvestage lõpp-punkt ja kopeerige seejärel selle allkirjastamissaladus (signing secret).",
    webhookUrl: "Veebihooki aadress",
    events: "Sündmused",
    secretKey: "Salajane võti",
    secretKeyPlaceholder: "sk_live_…",
    secretKeyKeep: "Jätke väli tühjaks, et säilitada salvestatud võtmeid.",
    webhookSecret: "Veebihooki allkirjastamissaladus",
    webhookSecretPlaceholder: "whsec_…",
    smallBusiness: "Me ei arvesta käibemaksu",
    smallBusinessHint:
      "Näiteks teie riigi väikeettevõtjate erikorra alusel. Stripe Tax jääb välja lülitatuks. Kirjutage allolevasse märkusesse, mis peab arvel kirjas olema; milline reegel kehtib, sõltub teie riigist.",
    vatNote: "Miks te ei võta käibemaksu",
    vatNoteHint:
      "Ostjatele kuvatakse iga hinna all, pärast „Koguhind. Müüja ei võta käibemaksu.”: reegel, mis vabastab teid käibemaksust, nagu seda teie riigis nimetatakse. Kuni 300 tähemärki.",
    vatNotePlaceholder: "nt teie riigi väikeettevõtete eeskiri",
    invoiceNote: "Märkus igal arvel",
    invoiceNoteHint: "Iga arve allosas olev teie enda tekst, nt miks käibemaksu ei arvestata. Kuni 500 tähemärki.",
    invoiceNotePlaceholder: "nt märkus, mida teie riik nõuab väikeettevõtetelt",
    automaticTax: "Lisa käibemaks Stripe Taxi abil",
    automaticTaxHint: "Aktiveerige esmalt Stripe'i juhtpaneelis Stripe Tax. Seejärel sisaldavad hinnad maksu.",
    invoices:
      "Stripe väljastab iga ostu kohta teie nimel arve, millel on ostja aadress ja käibemaksukohustuslase number. Õppijad leiavad selle rubriigist „Ostud ja arved”.",
    connect: "Ühenda Stripe",
    change: "Muutke võtmeid ja maksuseadeid",
    save: "Salvesta",
    saving: "Kontrollitakse Stripe’iga…",
    saved: "Salvestatud. Stripe aktsepteeris võtme.",
    savedOptions: "Salvestatud.",
    disconnect: "Katkesta ühendus",
    disconnectConfirm: "Kas katkestada Stripe'i ühendus? Tasulisi kursusi ei saa osta enne, kui ühendate selle uuesti.",
    disconnected: "Stripe'i ühendus on katkestatud.",
    testCard: "Proovimiseks kasutage testvõtmeid (sk_test_…) ja kaarti 4242 4242 4242 4242.",
    routeTitle: "Kuidas teie organisatsioon müüb",
    route: {
      own: "Oma Stripe'i kontoga",
      marketplace: "Platvormi turu kaudu",
    },
    routeHint: {
      own: "Raha laekub otse teile ja Stripe väljastab arved teie nimel. Arvega maksmine ja kursusepaketid toimivad ainult sel viisil.",
      marketplace: "Teie enda Stripe'i kontot pole vaja: platvorm võtab maksed vastu ja väljastab arved.",
    },
    routeSaved: "Salvestatud.",
    ownNotAllowed: "Sellel platvormil müüvad organisatsioonid platvormi turu kaudu; neile ei pakuta oma Stripe-kontot.",
  },
  integrations: {
    speechTitle: "Kõnetuvastus",
    speechAbout:
      "Muudab kõne tekstiks: reaalajas subtiitrid otsetundides ja videote transkriptsioonid. Kasutage OpenAI Whisper API-d või oma OpenAI-ga ühilduvat Whisper-serverit, nii et kõne ei lahku kunagi teie infrastruktuurist.",
    speechWhere: "OpenAI-s: platform.openai.com → API-võtmed.",
    speechOwn: "Oma server (OpenAI-ga ühilduv)",
    speechEndpoint: "Serveri aadress",
    speechEndpointHint:
      "Selle baasaadress, nt https://whisper.example.com; see peab vastama aadressil /v1/audio/transcriptions.",
    speechKeyOptional: "API-võti (kui teie server seda vajab)",
    speechOwnKeyHint: "Jätke tühjaks, kui teie server võtab päringuid vastu ilma võtmeta.",
    speechModel: "Mudel",
    speechModelHint: "OpenAI-s „whisper-1“; oma serveris mudeli nimi, mida seal kasutatakse (nt large-v3).",
    speechModelIs: "Mudel {model}",
    embeddingsTitle: "Vektoresitused",
    embeddingsAbout:
      "Muudab teie teadmiste allikate lõigud vektoriteks, et otsida tähenduse järgi ning leida peaaegu identseid lõike ja vastuolusid. Kasutage OpenAI-d, Mistrali või oma OpenAI-ga ühilduvat serverit (Ollama, Text Embeddings Inference), nii et dokumendid ei lahku kunagi teie infrastruktuurist. Mudeli vahetamisel arvutatakse kõik vektoresitused uuesti.",
    embeddingsWhere: "OpenAI: platform.openai.com → API-võtmed. Mistral: https://api.mistral.ai, mudel mistral-embed.",
    embeddingsOpenai: "OpenAI",
    embeddingsEndpoint: "Serveri aadress",
    embeddingsEndpointHint:
      "Selle baasaadress, nt https://api.mistral.ai või https://embeddings.example.com; see peab vastama aadressil /v1/embeddings.",
    embeddingsKeyOptional: "API-võti (kui server seda vajab)",
    embeddingsOwnKeyHint: "Jätke tühjaks, kui teie server vastab päringutele ilma võtmeta.",
    embeddingsModel: "Mudel",
    embeddingsModelHint:
      "text-embedding-3-small (OpenAI), mistral-embed (Mistral); oma serveris mudeli nimi (nt bge-m3).",
    embeddingsModelIs: "Mudel {model}",
    llmTitle: "Keelemudel",
    llmAbout:
      "Sellel töötavad teie organisatsiooni AI-funktsioonid: harjutusküsimused, vastuste kavandid pärast otsetunde, videostsenaariumid ning teadmiste allikate analüüs koos kursuste kavanditega. Ühendage oma organisatsiooni konto Anthropicu, OpenAI, Mistral AI või Google Gemini juures või oma OpenAI-ga ühilduv server (nt Azure OpenAI, vLLM, Ollama). Tekstid saadetakse ainult teie valitud teenusepakkujale; kasutus arveldatakse teie sealsel kontol. Erand on AI-õppekaaslane („Küsi AI-lt“): see teenindab õppijaid üle organisatsioonide ja töötab platvormi AI-l.",
    llmMissing:
      "Kuni ühendus pole loodud, on harjutusküsimused ja kõik teised AI-tööriistad teie organisatsioonis välja lülitatud. AI-õppekaaslane töötab platvormi AI-l ja ei vaja seda.",
    llmVendor: "Pakkuja",
    llmCompatible: "Oma server (OpenAI-ga ühilduv)",
    llmWhere: {
      anthropic: "Anthropic: console.anthropic.com → API-võtmed.",
      openai: "OpenAI: platform.openai.com → API-võtmed.",
      mistral: "Mistral AI: console.mistral.ai → API-võtmed.",
      gemini: "Google Gemini: aistudio.google.com → Get API key.",
    },
    llmEndpoint: "Serveri aadress",
    llmEndpointHint:
      "Selle baasaadress, nt https://llm.example.com, või Azure OpenAI puhul https://<resource>.openai.azure.com/openai/v1; päringud saadetakse aadressile …/v1/chat/completions.",
    llmKeyOptional: "API-võti (kui teie server seda vajab)",
    llmOwnKeyHint: "Jätke tühjaks, kui teie server vastab päringutele ilma võtmeta.",
    llmModel: "Mudel",
    llmModelHint: "Mudeli täpne nimi teenusepakkuja poolt määratud kujul.",
    llmOwnModelHint:
      "Teie serveris töötava mudeli nimi (nt llama-3.3-70b-instruct; Azure OpenAI puhul paigalduse nimi).",
    llmModelIs: "Mudel {model}",
    llmKeyGuide: "Võtme loomist on kirjeldatud ülaltoodud juhendis.",
    models: {
      check: "Kontrolli",
      reload: "Laadi mudelid",
      loading: "Mudelite laadimine …",
      first: "„Kontrolli“ kontrollib võtit teenusepakkuja juures ja laadib mudelid, mida saate sellega kasutada.",
      storedHint: "„Laadi mudelid” küsib salvestatud võtmega seotud mudeleid, nt uuema valimiseks.",
      count: "{count, plural, one {# sobiv mudel} other {# sobivat mudelit}}, uuemad eespool.",
      option: "{model} ({date})",
      other: "Sisesta muu mudel…",
      otherLabel: "Mudeli nimi",
      unlisted: "See server ei näita oma mudeleid: sisestage nimi.",
      none: "Teenusepakkuja ei näita selle võtme jaoks sobivaid mudeleid: sisestage nimi.",
    },
    llmGuide: {
      title: "Seadistamisjuhend: {vendor}",
      intro:
        "Looge konto ja sõlmige leping teenusepakkujaga oma organisatsiooni nimel ning kleepige võti siia ise; ärge andke seda edasi. Teenusepakkujate konsoolide nimetused võivad muutuda.",
      ownServer: "Azure OpenAI või oma server",
      pick: "Klõpsake seejärel nuppu „Kontrolli” ja valige loendist „Mudel” üks variantidest.",
      steps: {
        account: "Konto",
        project: "Projekt või töökeskkond",
        key: "Võti",
        region: "Andmete asukoht",
        limit: "Kulutuste piirmäär",
        dpa: "Andmetöötlemise leping",
      },
      anthropic: {
        account:
          "Looge oma organisatsioonile konto aadressil console.anthropic.com ja lisage jaotises „Billing“ makseviis või krediit.",
        project:
          "Looge Academy jaoks eraldi töökeskkond menüüs „Settings“ → „Workspaces“, et kasutus ja limiidid oleksid eraldi.",
        key: "Looge töökeskkonnas jaotises „API Keys“ võti, kopeerige see ja kleepige allolevasse lahtrisse; see kuvatakse ainult üks kord.",
        region:
          "Anthropic API ei taga, et päringud töödeldakse ELis. Kui vajate töötlemist ELis, valige Mistral AI või Azure OpenAI ELi piirkonnas.",
        limit: "Määrake töökeskkonnale igakuine kulutuste piirmäär menüüs „Settings“ → „Limits“.",
        dpa: "Andmetöötlemisleping standardlepingutingimustega on osa Anthropicu äritingimustest (anthropic.com/legal); säilitage see oma dokumentide hulgas.",
      },
      openai: {
        account:
          "Looge organisatsioon aadressil platform.openai.com ja lisage makseviis või krediit menüüs „Settings“ → „Billing“.",
        project: "Looge Academy jaoks eraldi projekt menüüs „Settings“ → „Projects“.",
        key: "Looge projektis jaotises „API keys“ võti, kopeerige see ja kleepige allolevasse lahtrisse; see kuvatakse ainult üks kord.",
        region:
          "Vaikimisi töötleb OpenAI päringuid ka väljaspool ELi. Andmete asukoha Euroopas valite projekti loomisel; OpenAI peab selle teile võimaldama. Ühendage selline projekt siin valikuga „Oma server (OpenAI-ga ühilduv)“ ja aadressiga https://eu.api.openai.com.",
        limit: "Määrake organisatsioonile ja projektile eelarve ning hoiatus menüüs „Settings“ → „Limits“.",
        dpa: "Sõlmige andmetöötluse lisakokkulepe aadressil openai.com/policies/data-processing-addendum, kasutades seal viidatud vormi.",
      },
      mistral: {
        account: "Looge konto ja organisatsioon aadressil console.mistral.ai ning lisage jaotises „Billing“ makseviis.",
        project: "Looge Academy jaoks eraldi töökeskkond, et kasutus ja võtmed oleksid eraldi.",
        key: "Looge töökeskkonnas jaotises „API Keys“ võti, kopeerige see ja kleepige allolevasse lahtrisse.",
        region:
          "Mistral AI asub Prantsusmaal ja kinnitab, et hoiab API-andmeid ELis; täpne asukoht on toodud teenusepakkuja dokumentatsioonis.",
        limit: "Määrake igakuine kulutuste piirang jaotises „Billing“ või „Limits“.",
        dpa: "Andmetöötlusleping on osa kasutustingimustest (mistral.ai/terms). Kontrollige seadetes, et teie andmeid ei kasutata mudelite treenimiseks, ja kahtluse korral laske Mistralil seda kinnitada.",
      },
      gemini: {
        account:
          "Logige sisse aadressil aistudio.google.com oma organisatsiooni Google’i kontoga; arveldamine toimub Google Cloudi projekti kaudu.",
        project:
          "Jaotises „Get API key“ looge või valige Academy jaoks eraldi Google Cloudi projekt ja lülitage sellele sisse arveldus: ELis tohib kasutada ainult tasulisi teenuseid.",
        key: "Looge samas projektis API-võti, kopeerige see ja kleepige allolevasse lahtrisse.",
        region:
          "Gemini API ei võimalda piirkonna valikut; päringuid võidakse töödelda väljaspool ELi. Google pakub ELi piirkondi ainult Vertex AI kaudu, mis ei ole siin ühendatud.",
        limit:
          "Määrake Google Cloud Console’is menüüs „Billing“ → „Budgets & alerts“ eelarve koos hoiatusega. Eelarve ainult hoiatab, kasutust see ei peata.",
        dpa: "Tasulist kasutamist reguleerivad Gemini API tingimused (ai.google.dev/gemini-api/terms) koos Google’i andmetöötlemislepinguga; säilitage mõlemad oma dokumentide hulgas.",
      },
      compatible: {
        account:
          "Azure OpenAI: looge Azure'i portaalis Azure OpenAI ressurss või Azure AI Foundry projekt. Oma server: käivitage server OpenAI-ga ühilduva liidesega, nt vLLM või Ollama.",
        project: "Azure’is võtke mudel kasutusele (deployment); selle nimi kuvatakse allpool mudelina.",
        key: "Azure: kopeerige võti jaotisest „Keys and Endpoint“ ja sisestage serveri aadressiks https://<resource>.openai.azure.com/openai/v1. Oma server: selle aadress ja vajaduse korral võti.",
        region:
          "Azure: looge ressurss ELi piirkonnas ja valige paigalduse tüübiks selles piirkonnas „Data Zone EU“ või „Standard“. Oma server: andmed jäävad sinna, kus te serverit käitate.",
        limit:
          "Azure: määrake jaotises „Cost Management“ eelarve koos hoiatusega ja piirake paigalduse kvooti (tokeneid minutis).",
        dpa: "Azure: teie lepingu puhul kehtib Microsofti toodete ja teenuste andmekaitse lisakokkulepe (DPA). Oma server: kui käitate seda ise, ei ole kaasatud ühtegi teist teenusepakkujat.",
      },
    },
    title: "Integratsioonid",
    intro:
      "Ühendage oma organisatsiooni enda kontod (AI-pakkujatel on oma vahekaart „Pakkujad ja ülesanded“): DeepL (tõlkimine), HeyGen ja Synthesia (AI-videod) ning LiveAvatar (reaalajas juhendaja). Võtmeid kontrollitakse teenusepakkuja juures ja hoitakse krüpteeritult; kasutus arveldatakse teie sealsetel kontodel. AI loodud videod on õppijatele alati sellistena märgistatud.",
    liveavatarAbout:
      "Kursuste reaalajas juhendaja ja esitluste esitaja: rääkiv avatar, kes vastab häälega kursuse materjali põhjal või esitab slaide.",
    liveavatarWhere: "LiveAvatar (app.liveavatar.com): Seaded → API-võti. Seansid kasutavad teie LiveAvatar-krediiti.",
    deeplAbout:
      "Tõlgib vajadusel tekste, õppetunde, terveid kursusi, videote subtiitreid ja dokumente (PDF, Word, PowerPoint) enam kui 30 keelde.",
    deeplWhere:
      "DeepL-is: Konto → API-võtmed. Tasuta võtmed (lõpuga :fx) toimivad samuti, kuid neil on igakuine tähemärkide piirang.",
    bflAbout:
      "AI loodud kursusepildid: väga realistlikud fotod õppijatest, klassiruumidest, töökohtadest ja muust. Töötab Black Forest Labsi (Saksamaa) ELi serverites.",
    bflWhere: "BFL-i juhtpaneelis (dashboard.bfl.ai): API-võtmed → loo võti. Iga pilt kasutab teie konto krediiti.",
    openaiAbout: "OpenAI GPT Image'iga loodud kursuse pildid: järgivad täpselt üksikasjalikke kirjeldusi.",
    openaiWhere:
      "OpenAI-platvormil (platform.openai.com): API-võtmed → loo salajane võti. Piltide genereerimiseks võib olla vaja kinnitatud organisatsiooni.",
    gemini_imageAbout:
      "Kursusepildid, mille teeb tehisintellekt Google'i Gemini pildimudelitega („Nano Banana“): tugevad detailsete stseenide ja pildis loetava teksti poolest.",
    gemini_imageWhere:
      "Google AI Studios (aistudio.google.com/apikey): looge võti arveldusega Google Cloudi projektis ja piirake see Gemini API-ga.",
    fireflyAbout:
      "Kursusepildid, mille teeb tehisintellekt Adobe Fireflyga, mida on treenitud sisuga, mida Adobe tohib kasutada; igal pildil on Adobe Content Credentials.",
    fireflyWhere:
      "Adobe Developer Consoles: teie Firefly API projekt → OAuth Server-to-Server → client secret. Kliendi ID sisestage ülal.",
    pictures: {
      model: "Mudel",
      modelHint: "Saab hiljem muuta ilma võtit uuesti sisestamata.",
      clientId: "Kliendi ID",
      secret: "Client secret",
      price: "Hind pildi kohta (€)",
      priceHint: "Mida üks pilt teie organisatsioonile Adobe lepingu järgi maksab.",
      guideTitle: "Kuidas seadistada {name}",
      guideIntro:
        "Looge konto ja leping teenusepakkujaga oma organisatsiooni nimel ning kleepige võti siia ise; ärge andke seda edasi. Nimetused pakkujate konsoolides võivad muutuda.",
      steps: {
        account: "Konto",
        key: "Võti",
        region: "Andmete asukoht",
        cost: "Kulud",
        dpa: "Andmetöötlusleping",
      },
      bfl: {
        account: "Looge oma organisatsioonile konto aadressil dashboard.bfl.ai ja ostke krediiti (1 krediit = 0,01 $).",
        key: "Looge jaotises API keys võti, kopeerige see ja kleepige allpool.",
        region: "Academy kasutab Black Forest Labsi ELi otspunkti (api.eu.bfl.ai); päringuid töödeldakse ELis.",
        cost: "Arveldatakse megapikslite järgi; üks Academy 16:9 pilt loeb 2 megapikslina: FLUX.2 [pro] umbes 0,05 €, [max] ja [flex] umbes 0,10 €, [klein] umbes 0,02 €. Piltidel on Black Forest Labsi Content Credentials.",
        dpa: "Andmetöötluse tingimused on BFL API tingimuste osa (bfl.ai/legal); lisage need oma dokumentide juurde.",
      },
      openai: {
        account:
          "Looge organisatsioon aadressil platform.openai.com ja lisage krediiti jaotises Settings → Billing; GPT Image võib vajada kinnitatud organisatsiooni.",
        key: "Looge Academy jaoks eraldi projektis jaotises API keys võti, kopeerige see ja kleepige allpool.",
        region: "Vaikimisi töötleb OpenAI päringuid ka väljaspool ELi.",
        cost: "Pildi kohta valitud kvaliteediga: madal umbes 0,02 €, keskmine umbes 0,07 €, kõrge umbes 0,25 €. Kui OpenAI on ühendatud, kontrollib selle tasuta modereerimine ka teiste generaatorite pilte.",
        dpa: "Sõlmige Data Processing Addendum aadressil openai.com/policies/data-processing-addendum sealse vormi kaudu.",
      },
      gemini_image: {
        account:
          "Logige aadressil aistudio.google.com sisse oma organisatsiooni Google'i kontoga ja lülitage Google Cloudi projektil sisse arveldus: pildimudelitel pole tasuta taset ja ELis tohib kasutada ainult tasulisi teenuseid.",
        key: "Looge jaotises Get API key selles projektis võti, piirake see Gemini API-ga, kopeerige ja kleepige allpool.",
        region:
          "Gemini API ei võimalda piirkonda valida; päringuid võidakse töödelda väljaspool ELi. Igal pildil on Google'i nähtamatu SynthID vesimärk.",
        cost: "16:9 pildi kohta Google'i hinnakirja järgi: Nano Banana Pro umbes 0,14 €, Nano Banana 3 umbes 0,06 €, Nano Banana 2 umbes 0,11 €, Nano Banana 2 Lite umbes 0,04 €.",
        dpa: "Tasulisele kasutusele kehtivad Gemini API tingimused koos Google'i andmetöötluse lisaga; Google ei kasuta tasulise kasutuse päringuid ega pilte oma toodete parandamiseks.",
      },
      firefly: {
        account:
          "Adobe litsentsib Firefly Services'i lepingu alusel. Kui Adobe Developer Console ei paku Firefly API-t, küsige oma Adobe kontaktisikult.",
        key: "Looge Adobe Developer Consoles (developer.adobe.com/console) projekt, lisage Firefly API valikuga „OAuth Server-to-Server“ ning kopeerige kliendi ID ja client secret („Retrieve client secret“) allolevatesse väljadesse.",
        region:
          "Adobe töötleb päringuid oma pilves; kus, määrab teie leping Adobega. Igal pildil on Adobe Content Credentials, mille Academy säilitab.",
        cost: "Adobe ei avalda pildi hinda: sisestage, mida üks pilt teie organisatsioonile lepingu järgi maksab.",
        dpa: "Andmetöötluse tingimused on teie Adobe lepingu osa; lisage need oma dokumentide juurde.",
      },
      order: {
        title: "Pildigeneraatorite järjekord",
        intro:
          "Milline ühendatud generaator teeb pildi esimesena. Fotod ja kaanepildid järgivad üht loendit, illustratsioonid ja diagrammid teist; loendist puuduvat generaatorit seda liiki piltide jaoks ei kasutata. Kui oma järjekorda pole, kehtib platvormi oma.",
        photo: "Fotod ja kaanepildid",
        drawing: "Illustratsioonid ja diagrammid",
        own: "Kehtib teie organisatsiooni oma järjekord.",
        platform: "Kehtib platvormi järjekord.",
        notConnected: "ühendamata",
        up: "Üles",
        down: "Alla",
        remove: "Eemalda",
        add: "Lisa {provider}",
        save: "Salvesta järjekord",
        follow: "Kasuta platvormi järjekorda",
        saved: "Järjekord salvestatud.",
      },
    },
    pexelsAbout:
      "Kursuse kaanepiltideks mõeldud tasuta fotod Pexelsist. Valitud foto laaditakse alla; fotograafi nimi on märgitud kaanepildi all.",
    pexelsWhere: "Tasuta aadressil pexels.com/api: taotlege API-võti (tasuta).",
    pixabayAbout:
      "Kursuse kaanepiltideks mõeldud tasuta fotod Pixabayst. Valitud foto laaditakse alla; fotograafi nimi on märgitud kaanepildi all.",
    pixabayWhere: "Tasuta aadressil pixabay.com/api/docs: teie võti kuvatakse seal pärast sisselogimist.",
    heygenAbout:
      "Avatari videod skripti või malli alusel, Video Agent (video, mis luuakse sisestuse ja teie dokumentide põhjal) ning tõlkimine paljudesse keeltesse.",
    heygenWhere: "HeyGenis: Settings → API → kopeerige API-võti.",
    heygenNote:
      "HeyGeni tasuta kontod on mõeldud ainult isiklikuks kasutuseks. Koolituste jaoks kasutage tasulist paketti.",
    synthesiaAbout:
      "Avatarivideod skriptide ja mallide põhjal, tasuta testvideod vesimärgiga ning dubleerimine paljudesse keeltesse.",
    synthesiaWhere:
      "Synthesias: Account → Integrations → API key. API kasutamiseks on vaja tasulist paketti, mis seda sisaldab.",
    notConnected: "Pole ühendatud",
    connectedAs: "Ühendatud kontoga {account}",
    connected: "Ühendatud",
    keyHint: "Võti {hint}",
    webhookOn: "Teavitused sisse lülitatud",
    webhookOff: "Teavitusi pole: valmis videoid kontrollitakse iga paari minuti järel.",
    apiKey: "API-võti",
    apiKeyReplace: "Salvestatud võtme asendamiseks sisestage uus võti.",
    apiKeyKeep: "Jätke tühjaks, et säilitada salvestatud võti; uus võti asendab selle.",
    connect: "Ühenda",
    replace: "Asenda võti",
    apply: "Rakenda",
    checking: "Kontrollitakse teenusepakkujaga {provider}…",
    saved: "Ühendatud. {provider} aktsepteeris võtme.",
    disconnect: "Katkesta ühendus",
    disconnectConfirm:
      "Kas katkestada ühendus teenusega {provider}? Koolitajad ei saa sellega uusi videoid teha enne, kui ühendate selle uuesti. Meediateegis juba olevad videod jäävad alles.",
    disconnected: "Ühendus teenusega {provider} katkestati.",
  },
} satisfies Widen<typeof en>;
