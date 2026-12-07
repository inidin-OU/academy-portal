// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../../en/admin/channels-hr";
import type { Widen } from "../../../types";

export default {
  hrEvidence: {
    title: "Tõendite tagasisaatmine personalisüsteemi",
    intro: {
      personio:
        "Lõpetatud koolitused kantakse tagasi Personiosse: sertifikaat PDF-failina isiku toimikusse, teie valitud dokumendikategooriasse.",
      factorial:
        "Lõpetatud koolitused kantakse tagasi Factoriali: iga kursus välise koolitusena koos isiku lõpetamiskuupäevaga; kui autor on valitud, lisatakse sertifikaat ka tema dokumentide hulka.",
      hibob:
        "Lõpetatud koolitused kantakse tagasi Bobi: üks kirje iga koolituse kohta teie valitud kohandatud tabelisse (looge see esmalt Bobis, näiteks veergudega kursus, lõpetamiskuupäev ja kehtivusaeg).",
      odoo: "Lõpetatud koolitused kantakse tagasi Odoosse: üks rida töötaja CV-s (tüüp „Koolitus“, kui see on olemas) ja sertifikaat manusena.",
      frappe:
        "Lõpetatud koolitused kantakse tagasi Frappe HRMS-i: kommentaar töötaja andmetes ja sertifikaat privaatse manusena.",
    },
    saved: "Salvestatud.",
    enabled: "Saada HR-süsteemist pärit inimeste läbitud koolitused HR-süsteemi",
    pdf: "Lisa sertifikaat PDF-failina",
    mandatoryOnly: "Ainult kohustuslikud koolitused",
    category: "Dokumendikategooria Personios",
    choose: "Vali …",
    none: "Ei kasutata",
    table: "Kohandatud tabel Bobis",
    columns: {
      course: "Kursuse veerg",
      completedAt: "Lõpetamiskuupäeva veerg",
      validUntil: "Kehtivusaja veerg",
      score: "Tulemuse veerg (%)",
    },
    author: "Sertifikaatide autor Factorialis (e-post)",
    authorHint:
      "Factorial vajab üleslaaditud dokumentidele autoriks isikut. Jätke väli tühjaks, et saata lõpetamised ilma PDF-failita.",
    sent: "{n} saadetud",
    pending: "{n} ootab",
    failed: "{n} ebaõnnestus",
    since: "Alates {date} läbitud koolitused.",
    status: {
      pending: "Ootab",
      sent: "Saadetud",
      failed: "Ebaõnnestus",
    },
    retry: "Proovi uuesti",
  },
  outlook: {
    title: "Outlooki kalender",
    intro:
      "Broneeritud otsetunnid ja mentorluskohtumised lisatakse otse inimeste Outlooki kalendritesse ning muudatused ja tühistamised järgnevad. Selleks kasutatakse teie Microsofti sisselogimise Entra-rakendust. Need, kes seda sisselogimist ei kasuta, saavad kalendrikutse e-postiga nagu varemgi.",
    needsMicrosoft:
      "Seadistage esmalt jaotises „Sisselogimine“ Microsofti sisselogimine (Entra ID); Outlook kasutab selle rakenduse registreeringut.",
    step1:
      "Microsoft Entra ID-s avage rakenduse registreerimine → API-õigused → Microsoft Graph → Rakenduse õigused → {permission} ja andke administraatori nõusolek.",
    step2:
      "Soovitus: piirake rakenduse juurdepääsu õppijate postkastidele rakenduste juurdepääsupoliitika või Exchange Online’i RBAC-i abil.",
    step3: "Valige siin sisselogimine, lülitage see sisse ja saatke endale test.",
    connection: "Microsofti sisselogimine",
    enable: "Lülita sisse",
    saved: "Salvestatud.",
    ready: "Sisse lülitatud",
    problem: "Viga",
    lastUsed: "Viimati kirjutatud {date}.",
    notUsed: "Siin pole veel midagi kirjutatud.",
    test: "Testi oma kalendriga",
    tested: "Outlook võttis testkirje vastu ja see on uuesti eemaldatud.",
    remove: "Lülita välja",
    removeConfirm:
      "Kas lõpetada Outlooki kirjutamine? Juba seal olevad kirjed jäävad alles; hilisemad muudatused saadetakse e-posti teel kutsetena.",
  },
  msteams: {
    intro:
      "Academy rakendusena Teamsis: inimesed näevad vahekaardil oma (ja oma meeskonna) kohustuslikke koolitusi, olles Teamsiga sisse logitud, ning võivad saada teateid oma tegevusvoogu. See kasutab teie organisatsiooni enda Entra-rakendust, sama, mida kasutab teie Microsofti sisselogimine.",
    needsMicrosoft:
      "Seadistage esmalt jaotises „Sisselogimine“ Microsofti sisselogimine (Entra ID); Teamsi rakendus kasutab selle rakenduse registreeringut.",
    connection: "Kasutatav Microsofti sisselogimine",
    connectionHint: "Rakenduse registreering, mille kliendi-ID-ga Teams-rakendus sisse logib.",
    activity: "Teated Teams’i tegevusvoos (vajab Graph-õigust {permission})",
    saved: "Salvestatud.",
    ready: "Seadistatud",
    version: "Paketi versioon 1.0.{version}",
    moved:
      "Akadeemia on kolinud uuele aadressile. Laadige pakett uuesti alla ja laadige see Teamsi halduskeskuses üles uuendusena (Rakenduste haldamine → rakendus → Uuenda), et Teams avaks selle ka edaspidi.",
    revised:
      "Paketis on uusi tekste: teadmistebot nimetab end nüüd AI-assistendiks. Laadige pakett uuesti alla ja laadige see Teams’i halduskeskuses üles värskendusena (Rakenduste haldamine → rakendus → Värskenda).",
    step1:
      "Microsoft Entra ID-s avage selle rakenduse registreering → API avalikustamine ja seadke rakenduse ID URI järgmiseks:",
    step2: "Lisage ulatus access_as_user (administraatorid ja kasutajad saavad nõusoleku anda):",
    step3: "Lisage Teams selle ulatuse volitatud kliendirakenduste hulka:",
    step4:
      "API-õiguste all lisage „Microsoft Graph“ → „Rakenduse õigused“ → „{permission}“ ja andke administraatori nõusolek.",
    step5:
      "Laadige rakenduspakett alla ja seejärel üles Teams’i halduskeskusesse (Teams’i rakendused → Rakenduste haldamine → Uue rakenduse üleslaadimine), seejärel tehke see oma töötajatele kättesaadavaks. Pärast siin tehtud muudatusi laadige uus pakett üles.",
    download: "Laadi rakenduspakett alla",
    test: "Saada mulle testteade",
    tested: "Saadetud. Vaadake oma Teamsi tegevusvoogu.",
    bot: "Teadmistebot: inimesed esitavad rakendusega isiklikus vestluses küsimusi oma organisatsiooni dokumentide kohta",
    botHint:
      "Vastab ainult selle põhjal, mida iga inimene tohib lugeda, ja lisab lingid allikatele. Vajab teadmiste allikaid ja AI-õppekaaslast; vestlus on näha ka brauseris õppekaaslases.",
    botStep1:
      "Looge Azure portaalis Azure Bot (tasuta hinnatase F0): valige „Single Tenant“, „Kasuta olemasolevat rakenduse registreeringut“ ning sisestage selle rakenduse registreeringu kliendi ID ja kataloog.",
    botStep2: "Jaotises „Configuration“ määrake sõnumite lõpp-punktiks:",
    botStep3: "Kanalite alt lisage „Microsoft Teams“. Seejärel laadige uus pakett alla ja seejärel üles.",
    remove: "Eemalda Teamsi rakendus",
    removeConfirm:
      "Kas eemaldada Teamsi rakendus? Vahekaartidel ei saa enam sisse logida ja teated saadetakse jälle e-postiga.",
  },
  delivery: {
    title: "Teated",
    default: "Kuidas inimesed koolitustest teada saavad",
    hint: "Iga kasutaja saab „Minu konto“ alt valida teistsuguse viisi. Kui kanalit pole seadistatud, on vaikimisi e-post.",
    saved: "Salvestatud.",
  },
  slack: {
    intro:
      "Paigaldage platvormi Slacki rakendus oma tööruumi: seejärel näevad inimesed oma koolitusi rakenduse vahekaardil „Home“ ja saavad valida meeldetuletused otsesõnumina. Inimesed leitakse nende e-posti aadressi järgi.",
    install: "Paigalda Slackisse",
    installed: "Paigaldatud",
    installedNow: "Slack on paigaldatud.",
    cancelled: "Paigaldamine tühistati Slackis.",
    failed:
      "Slacki ei õnnestunud paigaldada. Proovige uuesti või kontrollige, et seda tööruumi ei kasutaks mõni teine organisatsioon.",
    defaultHint: "Iga kasutaja saab valida menüüs „Minu konto“.",
    saved: "Salvestatud.",
    test: "Saada mulle testsõnum",
    tested: "Saadetud. Vaadake Slacki.",
    remove: "Eemalda Slackist",
    removeConfirm:
      "Kas eemaldada Slacki rakendus? Selle juurdepääs tühistatakse kohe; meeldetuletused saadetakse jälle e-postiga.",
  },
  hr: {
    identityPending: "Ootel on sisselogimiskataloogi uuendusi: {count}. Neid proovitakse automaatselt uuesti.",
    identityHint:
      "Nimi ja e-post on valikulised väljad, mida haldab HR-süsteem. E-posti muutmiseks on vaja kinnitatud organisatsiooni domeeni ja see logib isiku välja.",
    statusHint: "Kohandatud staatus peab sisaldama väärtust ACTIVE või INACTIVE.",
    mappingTitle: "Allikaväljad",
    mappingHint:
      "Standardväljad jäävad kasutusse, kui te ei vali kohandatud atribuuti. Laadige saadaolevad ID-d pärast ühenduse loomist. Tühjad atribuudiväärtused tühjendavad välja; kättesaamatud atribuudid peatavad käivituse.",
    loadFields: "Laadi allika atribuudid",
    endDate: "Viimane töötamise päev",
    managerMappingHint: "Atribuut peab sisaldama juhi isiku-ID-d süsteemis {system}.",
    managerMappingHintGeneric:
      "Väärtus peab nimetama juhti samamoodi nagu inimesed ise: e-posti aadress või töötaja number, vastavalt valikule „Inimeste sobitamine”.",
    attributeKind: "Atribuudi viide",
    notMapped: "Allikat pole valitud",
    standardField: "Standardväli",
    attributeId: "Atribuudi ID",
    globalId: "Globaalne ID",
    timeZone: "Organisatsiooni ajavöönd",
    timeZoneHint:
      "Igapäevased käivitused ja töösuhete kuupäevad kasutavad seda kohalikku aega; tühjaks jäetuna teie organisatsiooni ajavööndit. Vahele jäänud käivitused tehakse samal päeval järele.",
    title: "HR-süsteem",
    intro:
      "Võtke inimesed üle oma HR-süsteemist: uued töötajad lisatakse, ametinimetus, osakond, asukoht, tööleasumise kuupäev ja juht uuenevad selle järgi ning lahkunute kontod peatatakse (neid ei kustutata kunagi). Iga käivitus kuvatakse koos tehtud muudatustega.",
    connect: "Ühenda HR-süsteem",
    steps: {
      access: "Süsteem ja juurdepääs",
      fields: "Väljad ja kaardistamine",
      schedule: "Inimeste ja ajakava sobitamine",
    },
    runsMore: "Näita veel ({count} veel)",
    system: "HR-süsteem",
    hookDocsFor: "{system}: veebihookide dokumentatsioon",
    baseUrl: "Teie instantsi aadress",
    baseUrlHint:
      "https ja internetist kättesaadav. Ainult teie sisevõrgus olevad instantsid ühendatakse kohaliku konnektori kaudu.",
    database: "Odoo andmebaas",
    mappingHintFields: "Valikuline: lisage HR-süsteemist väli selle tehnilise väljanime järgi.",
    fieldName: "Välja nimi",
    authorizeHint:
      "OrangeHRM lubab juurdepääsu alles pärast seda, kui administraator on selle ühe korra heaks kiitnud. Registreerige see ümbersuunamisaadress OrangeHRM-i OAuth-kliendis (Admin → Configuration → Register OAuth Client) ja lubage seejärel juurdepääs.",
    authorize: "Luba juurdepääs OrangeHRM-is",
    authorized: "Juurdepääs OrangeHRM-ile on lubatud. Looge nüüd eelvaade.",
    authorizationFailed:
      "OrangeHRM ei lubanud juurdepääsu. Kontrollige klienti ja ümbersuunamisaadressi ning proovige uuesti.",
    webhookHintFrappe:
      "Looge Frappes dokumendi Employee jaoks veebihook (after insert, after save) selle aadressiga, lülitage turvalisus sisse ja sisestage siia selle saladus. Seejärel käivitavad muudatused sünkroonimise.",
    howTo: {
      personio:
        "Looge Personios menüüs „Settings“ → „Integrations“ → „API credentials“ API-autentimisandmed, millel on lugemisõigus isikute, töösuhete, organisatsiooniüksuste ja töökohtade andmetele, ning sisestage need siia.",
      frappe:
        "Frappe HRMS-is avage kasutaja, kellel on juurdepääs töötajate andmetele (lugemisõigused töötajate ja osakondade andmetele), genereerige võtmed menüüs „Settings → API Access“ ning sisestage siia API-võti ja salajane võti.",
      orangehrm:
        "Registreerige OrangeHRM 5-s menüüs „Admin → Configuration → Register OAuth Client“ OAuth-klient, kasutades salvestamise järel kuvatavat ümbersuunamisaadressi, ning sisestage seejärel siia kliendi ID ja salajane võti.",
      odoo: "Looge Odoos API-võti kasutajale, kellel on lugemisõigus töötajate andmetele (Preferences → Account Security → New API Key). Sisestage kasutaja kasutajanimi, võti ja andmebaas. Toetatud on Odoo 18 ja 19.",
      horilla:
        "Horillas kasutage kontot, millel on õigus vaadata kõiki töötajaid. Sisestage selle kasutajanimi ja parool; platvorm logib sisse Horilla API kaudu.",
      file: "Ekspordifail (nt Workday aruanne või DATEV-, SAP- või Exceli eksport) peab olema salvestatud CSV-vormingus ja platvorm peab saama sellele graafiku alusel ligi HTTPS-i või SFTP kaudu. Esimeses reas peavad olema veergude nimed; ID on e-posti aadress või töötaja number vastavalt valikule „Match people by“. Kuupäevad vormingus 2025-03-31 või 31.03.2025.",
      datev:
        "Põhiandmete eksport DATEV Lohn und Gehaltist või LODASist (Daten-Analyse-System, näiteks analüüs „Stammdatenexport“), salvestatud päisereaga CSV-failina kohta, kust platvorm selle graafiku järgi tõmbab: HTTPS-i kaudu või SFTP-serverist. Kui DATEV töötab ainult teie võrgus või teie maksunõustaja juures, kasutage kohalikku konnektorit DATEV-i veerunimedega. Tuvastatakse saksakeelsed väljanimed, nagu Personalnummer, Vorname, Familienname, E-Mail, Tätigkeit, Abteilung, Betriebsstätte, Eintrittsdatum ja Austrittsdatum; muud veerud valige allpool. Kui ekspordis pole kõigi e-posti aadresse, sobitage inimesed töötajanumbri järgi.",
      rest: "Iga personalisüsteem, millel on API, mis kuvab inimesi JSON-vormingus. Kirjeldage seda: nimekirja aadress, sisselogimine, kuidas leheküljed üksteisele järgnevad ning kus asuvad ID ja iga väli isiku kirjes. Eelvaade näitab seejärel, mida käivitamine muudaks.",
      connector:
        "HR-allikatele, millele internetist ligi ei pääse: kohalik DATEV, Active Directory või LDAP, HR-andmebaas. Konnektor töötab teie võrgus, loeb allikat oma autentimisandmetega, mis sealt kunagi ei lahku, ja vastab platvormile väljamineva ühenduse kaudu. Teadmiste allikaid ei pea selleks sisse lülitama.",
      factorial:
        "Factorialis looge API-võti menüüs „Settings → API Keys“ (kogu ettevõttele kehtiv juurdepääs) ja sisestage see siia.",
      hibob:
        "Looge Bobis teenuskasutaja (Settings → Integrations → Service users), kellel on lugemisõigus töötajate põhi-, töö- ja elutsükli väljadele, ning sisestage siia selle ID ja token.",
      workday:
        "Looge Workdays integratsioonisüsteemi kasutaja (Integration System User, ISU) oma turvarühma ja Get-juurdepääsuga töötajate andmetele, organisatsioonidele ja asukohtadele. Koostage kõigi töötajate, sealhulgas lahkunute kohta täpsustatud kohandatud aruanne (advanced custom report) järgmiste veerualiastega: Employee_ID, Email, First_Name, Last_Name, Business_Title, Department, Location, Hire_Date, Termination_Date, Active ja Manager_ID (juhi Employee_ID). Lubage see veebiteenusena, jagage seda ISU-ga ja sisestage siia aruande aadress (Actions → Web Service → View URLs, JSON) koos ISU nime ja parooliga.",
      successfactors:
        "Looge SuccessFactorsis tehniline kasutaja, kellel on lugemisõigused (Role-Based Permissions) kasutajatele ja nende ametikoha andmetele. Genereerige võtmepaar, registreerige X.509-sertifikaat menüüs „Admin Center“ → „Manage OAuth2 Client Applications“ ning sisestage siia oma andmekeskuse API-server, ettevõtte ID, tehnilise kasutaja ID, kliendi API-võti ja privaatvõti. Platvorm allkirjastab oma SAML-kinnituse; Basic-autentimist, mille SAP kasutuselt kõrvaldab, ei kasutata.",
    },
    credentials: {
      personio: {
        id: "Kliendi ID",
        secret: "Kliendi salajane võti",
      },
      frappe: {
        id: "API-võti",
        secret: "API saladus",
      },
      orangehrm: {
        id: "Kliendi ID",
        secret: "Kliendi salajane võti",
      },
      odoo: {
        id: "Kasutajanimi",
        secret: "API-võti",
      },
      horilla: {
        id: "Kasutajanimi",
        secret: "Parool",
      },
      sftp: {
        id: "Kasutajanimi",
        secret: "Parool",
      },
      basic: {
        id: "Kasutajanimi",
        secret: "Parool",
      },
      bearer: {
        id: "Token",
        secret: "Token",
      },
      rest_header: {
        id: "API-võti",
        secret: "API-võti",
      },
      oauth2: {
        id: "Kliendi ID",
        secret: "Kliendi salajane võti",
      },
      factorial: {
        id: "API-võti",
        secret: "API-võti",
      },
      hibob: {
        id: "Teenuskasutaja ID",
        secret: "Token",
      },
      workday: {
        id: "Integratsioonisüsteemi kasutaja",
        secret: "Parool",
      },
      successfactors: {
        id: "Tehniline kasutaja (kasutaja ID)",
        secret: "OAuth-kliendi API-võti",
      },
    },
    fileKind: "CSV-fail (HTTPS või SFTP)",
    datevKind: "DATEV Lohn und Gehalt / LODAS (eksportfail)",
    workday: {
      reportUrl: "Aruande aadress (veebiteenus)",
      reportUrlHint:
        "Workday kohandatud aruande JSON-aadress, …/ccx/service/customreport2/…; https ja internetist kättesaadav.",
    },
    successfactors: {
      apiServer: "API-server",
      apiServerHint:
        "Teie andmekeskuse API-aadress, näiteks https://api55.sapsf.eu (vt SAP-i API-serverite nimekirja).",
      companyId: "Ettevõtte ID",
      privateKey: "Privaatvõti (PEM)",
      privateKeyHint: "Krüpteerimata RSA-võti, mille sertifikaat on registreeritud OAuth-kliendi juures.",
      privateKeyKeep: "Jätke tühjaks, et säilitada salvestatud võti.",
    },
    mappingHintColumns: "Veerge loetakse nende standardnimede järgi (vt näidisfaili); valige siin väljale teine veerg.",
    columnName: "Veerg",
    file: {
      transport: "Edastusviis",
      encoding: "Kodeering",
      delimiter: "Eraldaja",
      auto: "Tuvasta",
      tab: "Tabulaator",
      url: "Faili aadress",
      auth: "Sisselogimine",
      authNone: "Puudub",
      authBasic: "Kasutajanimi ja parool",
      authBearer: "Token",
      host: "SFTP-server",
      port: "Port",
      path: "Faili asukoht",
      trusted: "Usaldusväärne hostivõti: {fingerprint}",
      sample: "Laadi alla näidisfail",
      hostUnknown:
        "SFTP-server näitab seda hostivõtit. Võrrelge seda võtmega, mille teie serveri administraator teile annab, ja seejärel usaldage seda.",
      hostChanged:
        "SFTP-serveri hostivõti on muutunud. See võib tähendada, et server on välja vahetatud või et keegi on vahele sekkunud. Usaldage uut võtit alles siis, kui serveri administraator on selle kinnitanud.",
      trustKey: "Usalda seda võtit ja salvesta",
      privateKey: "Privaatvõti (parooli asemel)",
      privateKeyHint: "OpenSSH või PEM. Kui on salasõna, sisestage see paroolina.",
    },
    restKind: "Muu HR-API (REST, JSON)",
    mappingHintPaths:
      "Iga välja asukoht isiku kirjes tee kujul, nt work.email; „Laadi väljad“ loetleb esimese isiku teed.",
    jsonPath: "JSON-tee",
    rest: {
      url: "Isikute nimekirja aadress",
      urlHint: "Koos püsivate päringuparameetritega, kui neid on. Peab olema https ja internetist kättesaadav.",
      auth: "Sisselogimine",
      auths: {
        none: "Puudub",
        header: "API-võti päises",
        bearer: "Bearer-token",
        basic: "Kasutajanimi ja parool",
        oauth2: "OAuth 2.0 kliendi autentimisandmed",
      },
      headerName: "Päise nimi",
      tokenUrl: "Tokeni aadress",
      scope: "Ulatus (valikuline)",
      itemsPath: "Vastuses oleva nimekirja tee",
      itemsPathHint: "Tühi, kui vastus ise on nimekiri.",
      idPath: "Isiku ID tee",
      pagination: "Leheküljed",
      modes: {
        none: "Kõik ühes vastuses",
        page: "Lehekülje number",
        offset: "Nihe",
        cursor: "Kursor",
        next_url: "Järgmise lehekülje aadress",
      },
      param: "Parameeter",
      cursorPath: "Järgmise kursori tee",
      nextPath: "Järgmise lehe aadressi tee",
      size: "Lehekülje suurus",
      sizeHint: "Parameetri nimi (valikuline) ja arv leheküljel.",
      sizeParam: "Parameeter",
      start: "Esimene lehekülg",
    },
    connectorKind: "Kohalik konnektor (teie tulemüüri taga)",
    connector: {
      type: "Konnektor",
      typeHint:
        "academy.people-ldap Active Directory või LDAP jaoks, academy.people-csv kohalikus serveris oleva ekspordifaili jaoks või teie enda konnektori ID.",
      create: "Loo konnektor",
      defaultName: "HR-konnektor",
      made: "Konnektor {type}",
      online: "Ühendatud",
      offline: "Pole ühendatud",
      tokenOnce:
        "Kopeerige need väärtused kohe; token kuvatakse ainult üks kord. Määrake need seal, kus konnektor töötab.",
      start:
        "Seejärel käivitage konnektor (vt dokumentatsioonist „Kohalikud HR-konnektorid“) ja klõpsake „Salvesta ja kontrolli“.",
    },
    webhookHintFactorial:
      "Registreerige Factorialis selle aadressi ja enda valitud väljakutsega (vähemalt 16 tähemärki) veebihook töötajate loomise, uuendamise ja töösuhte lõpetamise jaoks ning sisestage sama väljakutse siia. Seejärel käivitavad muudatused sünkroonimise.",
    webhookHintHibob:
      "Lisage Bobis selle aadressiga veebihook (v2) töötaja sündmuste jaoks (loodud, uuendatud, tööle asunud, lahkunud) ja kopeerige selle saladus siia. Bob allkirjastab iga päringu; seejärel käivitavad muudatused sünkroonimise.",
    clientId: "Kliendi ID",
    clientSecret: "Kliendi saladus",
    keepSecret: "Jätke tühjaks, et säilitada {hint}.",
    ownedFields: "Väljad, mida haldab HR-süsteem",
    ownedFieldsHint: "Neid ei saa siin enam muuta käsitsi ega CSV, SCIMi või Entra kaudu.",
    fields: {
      firstName: "Eesnimi",
      lastName: "Perekonnanimi",
      email: "E-post",
      status: "Töösuhte staatus",
      jobTitle: "Ametinimetus",
      department: "Osakond",
      location: "Asukoht",
      employeeNumber: "Töötaja number",
      entryDate: "Tööleasumise kuupäev",
      managerId: "Juht",
    },
    matchBy: "Inimeste leidmise alus",
    matchEmail: "E-posti aadress",
    matchNumber: "Töötaja number",
    teamsFrom: "Meeskondade allikas",
    noTeams: "Meeskondi pole",
    syncHour: "Igapäevane käivitamine kell",
    createPeople: "Lisa uued töötajad (ainult teie kinnitatud domeenide aadressidega)",
    deactivate: "Peata lahkunud töötajad ja need, kes puuduvad HR-süsteemist kahel käivitusel",
    enabled: "Käivita iga päev",
    saveAndCheck: "Salvesta ja kontrolli",
    saved: "Salvestatud ja kontrollitud.",
    running: "Käivitatakse iga päev",
    notConfirmed: "Veel kinnitamata",
    off: "Väljas",
    lastSuccess: "Viimane käivitamine {when}",
    confirmHint:
      "Kontrollige esmalt eelvaadet. Esimene käivitamine kinnitab ühenduse; pärast seda käivitatakse see iga päev.",
    preview: "Eelvaade",
    runNow: "Käivita kohe",
    confirmAndRun: "Kinnita ja käivita",
    confirmRun:
      "Kas soovite eelvaate muudatused kohe üle võtta? Kasutajad lisatakse, muudetakse ja peatatakse vastavalt loetelule.",
    settings: "Seaded",
    webhook: "Veebihooki aadress",
    webhookHint:
      "Looge Personios selle aadressiga veebihook isiku- ja töösuhte muudatuste jaoks. Looge Personios allkirjastamissaladus, seejärel sisestage see saladus ja ettevõtte ID siia. Muudatused pannakse järjekorda, kuni HR-ühendus on sisse lülitatud ja kinnitatud.",
    suppressed: "Sellest käivitusest jäeti välja kustutatud allikaidentiteete: {count}.",
    hookCompany: "Personio ettevõtte ID",
    hookSecret: "Allkirjastamise saladus",
    hookRotationHint:
      "Saladust ei kuvata enam kunagi. Vahetamisel uuendage mõlemat süsteemi korraga; eelmist saladust aktsepteeritakse seitse päeva.",
    hookConfigured: "Allkirjastatud kättetoimetamine on konfigureeritud",
    hookNotConfigured: "Allkirjastamine pole konfigureeritud",
    hookPending: "Sünkroniseerimist ootavad muudatused",
    hookReceived: "Viimati saadud {when}",
    hookRemove: "Lülita veebihook välja",
    hookSetupRequired:
      "Seadistage allkirjastatud Personio-edastus, et taastada kohesed uuendused. Igapäevane sünkroniseerimine jätkub.",
    disconnect: "Katkesta ühendus",
    disconnectConfirm:
      "Kas soovite HR-süsteemiga ühenduse katkestada? Kasutajad ja nende andmed jäävad alles, kuid sünkroonimine peatub.",
    failed: "Käivitus ebaõnnestus.",
    nothingToDo: "Muudatusi pole.",
    counts: "Inimesi: {people} · uusi: {create} · muudetud: {update} · peatatud: {deactivate} · vigu: {error}",
    modes: {
      preview: "Eelvaade",
      apply: "Käivitus",
    },
    triggers: {
      schedule: "iga päev",
      manual: "käsitsi",
      webhook: "veebihook",
    },
    actions: {
      create: "Uus",
      update: "Muudetud",
      deactivate: "Peatatud",
      reactivate: "Taasaktiveeritud",
      unchanged: "Muutmata",
      skip: "Vahele jäetud",
      error: "Viga",
    },
    messages: {
      hr_identity_scope: "Isikul peab olema selles organisatsioonis sisekonto.",
      user_exists: "Seda e-posti aadressi kasutab organisatsioonis juba mõni teine konto.",
      left: "(lahkunud)",
      not_here: "(siin puudub; lisamine on välja lülitatud)",
      no_email: "(e-posti aadress puudub)",
      employee_number_missing: "(töötaja number puudub)",
      employee_number_ambiguous: "(töötaja number vastab mitmele inimesele)",
      domain_not_proven: "(domeen pole kinnitatud)",
      manager_not_found: "(juhti ei leitud)",
      missing: "(puudub personalisüsteemist)",
      too_few_people: "(HR-süsteem tagastas liiga vähe inimesi; kedagi ei peatatud)",
      invalid_manager: "(juht ei ole kehtiv)",
      manager_cycle: "(alluvussuhe oleks tsükliline)",
    },
  },
} satisfies Widen<typeof en>;
