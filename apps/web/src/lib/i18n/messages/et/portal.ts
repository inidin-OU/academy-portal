// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/portal";
import type { Widen } from "../../types";

export default {
  notes: {
    title: "Minu märkmed",
    subtitle: "Kõik märkmed, mida olete oma kursustel teinud, sealhulgas lõpetatud kursustel. Neid näete ainult teie.",
    search: "Otsi minu märkmetest",
    course: "Kursus",
    allCourses: "Kõik kursused",
    export: "Laadi alla Markdown-vormingus",
    fileName: "minu-märkmed",
    open: "Ava õppetunnis",
    empty:
      "Märkmeid veel pole. Tehke õppetunnis märkmeid külgpaneeli jaotises „Minu märkmed“; kõik need kuvatakse siin.",
    count: "{count, plural, =0 {Ükski märge ei vasta} one {# märge} other {# märget}}",
  },
  classes: {
    creative: "Klassi Creative Space",
    openTitle: "Avatud klassid",
    openHint: "Selle organisatsiooni avalikud klassid, millega saate liituda.",
    viaCourse: "Liitusite kursusele „{course}“ registreerudes.",
    join: "Liitu klassiga",
    title: "Minu klassid",
    subtitle: "Klassid, kuhu kuulute: nende kursused, teie edusammud neis ja kes teiega koos õpivad.",
    empty: "Te ei kuulu veel ühtegi klassi. Teie koolitaja või organisatsioon lisab teid ühte klassi.",
    youTeach: "Teie õpetate",
    teachers: "Koos: {names}",
    learnerCount: "{count, plural, other {# õppijat} one {# õppija}}",
    courseCount: "{count, plural, other {# kursust} one {# kursus}}",
    courses: "Klassi kursused",
    coursesTab: "Kursused",
    peopleTab: "Inimesed",
    noCourses: "Sellele klassile pole veel ühtegi kursust määratud.",
    done: "Valmis",
    overdue: "Tähtaeg ületatud",
    percent: "{percent}% valmis",
    due: "tähtaeg {date}",
    teachersTitle: "Õpetajad",
    learnersTitle: "Õppijad ({count})",
    you: "Teie",
    group: {
      title: "Loo õppegrupp",
      hint: "Tehke kursustega koos tööd: rühmal on jagatud dokumendid ja vestlus. Valitud inimesed liituvad kohe.",
      name: "Rühma nimi",
      defaultName: "Õppegrupp {name}",
      description: "Õppegrupp klassist {name}",
      who: "Kes liituvad",
      create: "{count, plural, =0 {Loo rühm} one {Loo rühm # inimesega} other {Loo rühm # inimesega}}",
    },
  },
  downloads: {
    title: "Allalaadimised",
    subtitle: "Kõik teie kursustelt, otsetundidest ja mentorlusest pärit failid ühes kohas.",
    empty:
      "Faile pole veel. Siia jõuavad teie kursuste jaotusmaterjalid, otsetundides, kus osalesite, jagatud failid ja teie mentorluse failid.",
    search: "Otsi faile",
    from: "Allikas",
    allSources: "Kõik allikad",
    count: "{count, plural, =0 {Ükski fail ei vasta} one {# fail} other {# faili}}",
    by: "Allikas: {name}",
    sources: {
      course: "Kursus",
      live: "Otsetund",
      mentoring: "Mentorlus",
    },
    handouts: {
      title: "Materjalid",
      editorHint:
        "Failid, mida kursuse õppijad saavad alla laadida: töölehed, slaidid PDF-vormingus, kontrollnimekirjad. Õppijad leiavad need ka jaotisest „Allalaadimised“.",
      add: "Lisa faile",
      uploading: "Üleslaadimine … {percent}%",
      none: "Siin pole veel õppematerjale.",
      deleteConfirm: "Kustutada „{name}“? Saate faili prügikastist taastada 30 päeva jooksul, administraatorid 60.",
      tooLarge: "„{name}“ on suurem kui 100 MB.",
    },
  },
  courses: {
    title: "Minu kursused",
    search: "Otsi minu kursuseid",
    noMatch: "Sinu otsingule ei leitud ühtegi kursust.",
    subtitle: "Kõik, mida õpite, kõik, mille olete lõpetanud, ning arhiiv kursustest, mis pole teile enam avatud.",
    tabs: {
      active: "Käimas",
      done: "Lõpetatud",
      archived: "Arhiiv",
    },
    empty: {
      active:
        "Käimasolevaid kursusi pole. Siin kuvatakse teile määratud kursused ja need, mis on avatud kõigile teie organisatsiooni liikmetele.",
      done: "Te pole veel ühtegi kursust lõpetanud.",
      archived: "Arhiivis pole midagi.",
    },
    notOpen: "Pole enam saadaval",
    completedOn: "Lõpetatud {date}",
    lastActive: "Viimati õpitud {date}",
    notStarted: "Alustamata",
    notes: "{count, plural, one {# märge} other {# märget}}",
    archiveHint:
      "Need kursused on arhiveeritud või ei ole teile enam määratud. Teie märkmed nende kohta jäävad teile: leiate need jaotisest „Märkmed“.",
  },
  agents: {
    title: "Ühendage oma AI-agent",
    intro:
      "Kasutage oma Academyga Claude’i, Codexit, ChatGPT-d või mõnda muud MCP-d toetavat AI-agenti: kui olete õppija, loeb see teie kursusi, märkmeid ja sõnumeid ning aitab teil planeerida ja õppida; kui olete koolitaja või administraator, loob see kursusi ja teeb teiega koos teie tööd. Agent töötab teie juures, teie seadmes või teie enda kontol selle pakkuja juures, ja tegutseb täpselt teie õigustega.",
    address: "Academy aadress teie agendi jaoks (MCP-server)",
    howClaude:
      "Claude (claude.ai või töölauarakendus): Customize → Connectors → Add → Add custom connector, kleepige aadress.",
    howChatGpt:
      "ChatGPT: Seaded → Konnektorid (arendajarežiim) → Loo, kleepige aadress, sisselogimiseks valige „OAuth“.",
    howClaudeCode: "Claude Code teie arvutis: käivitage allolev käsk.",
    howCodex:
      "Codex (CLI, IDE-laiendus või rakendus): käivitage esimene käsk, seejärel teine, mis avab Academy'i brauseris sisselogimiseks.",
    howConsent: "Teie agent avab Academy: logige sisse ja klõpsake „Luba“. See ongi kõik, võtit pole vaja kopeerida.",
    connected: "Ühendatud agendid",
    howTitle: "Kuidas ühendada agent",
    howMeta: "Claude, ChatGPT, Claude Code, Codex",
    none: "Agenti pole veel ühendatud.",
    since: "ühendatud {date}",
    disconnect: "Katkesta ühendus",
    disconnectConfirm: "Kas katkestada ühendus agendiga „{name}“? See kaotab juurdepääsu kohe.",
    skills: {
      title: "Oskused teie assistendile",
      intro:
        "Oskused õpetavad Claude’ile või Codexile, kuidas teie rollide jaoks Academy’s töötada: milliseid samme astuda, mida teilt esimesena küsida, mis maksab raha. Laadige oma assistendi jaoks pakett alla ja paigaldage see üks kord; see sisaldab Academy’i aadressi, mitte kunagi parooli ega võtit.",
      yours: "Teie oskused",
      names: {
        basics: "Põhitõed",
        learner: "Õppimine",
        trainer: "Õpetamine",
        mentor: "Mentorlus",
        admin: "Haldus",
        hr: "Töötajate arendamine",
        finance: "Finantsid",
      },
      about: {
        basics: "Kuidas töötada Academys ohutult, kõigi jaoks",
        learner: "kursused, plaan, harjutused, laborid, sertifikaadid ja sõnumid",
        trainer:
          "koostage kursusi oma materjalide põhjal, tunnid, otseülekanded, hindamine; koostage ja jälgige kursusetehase teemakomplekte, otsustage nende üle ja käivitage töid",
        mentor: "mentorlusplaanid, ajavahemikud, paketid ja jagatud materjalid",
        admin: "inimesed, rollid, meeskonnad, sisselogimine, integratsioonid, teadmised ja turvalisus",
        hr: "nõutavad koolitused, andmed, tööhõive, oskused ja automatiseerimine",
        finance: "täiendavad teenused, müük, kupongid ja väljamaksed",
      },
      download: {
        claude: "Laadige alla Claude jaoks",
        codex: "Laadige alla Codexile",
      },
      version: "Versioon {version}",
      updated:
        "Teie oskused on viimasest allalaadimisest saadik muutunud (uued rollid või uuem versioon Academy'ist). Laadige need uuesti alla ja asendage vanad versioonid.",
      howTitle: "Kuidas installida",
      howMeta: "Claude, Claude Code, Codex",
      claudeTitle: "Claude",
      claudeUpload:
        "Claude (claude.ai või töölaua rakendus): Kohandamine → Pluginad → Lisa → Laadi plugin üles ja vali allalaaditud fail „academy-claude.zip“ sellisena, nagu see on.",
      claudeConnect:
        "Avage pistikprogrammi vahekaart „Connectors“ ja ühendage „academy“. Logige sisse Academy’sse ja klõpsake „Luba“.",
      claudeCode:
        "Claude Code: pakkige fail lahti oma kodukausta kausta .claude/skills, nii et tekiks kaust .claude/skills/academy.",
      claudeCodeSignIn: "Käivitage Claude Code, tippige /mcp, valige „academy“ ja logige brauseris Academy’sse sisse.",
      codexTitle: "Codex",
      codexCopy:
        "Pakige lahti fail „academy-codex.zip“ ja kopeerige kaustad „plugins/academy/skills“ oma kodukausta kausta „.agents/skills“.",
      codexServer: "Lisage Academy ja logige sisse: käivitage need kaks käsku.",
      codexApp:
        "Võite kasutada ka Codexi rakendust: lisage pistikprogrammide turul lahtipakitud kaust, taaskäivitage rakendus ja installige pistikprogramm „academy“ jaotises „Pistikprogrammid“.",
      noCredential:
        "Teie assistent logib sisse teie enda kontoga ja saab teha ainult seda, mida teiegi. Võite selle igal ajal lahti ühendada jaotises „Ühendatud agendid”.",
    },
    appCallback: {
      body: "Sisselogimine on lõpetatud. Edasi jätkab õppimisrakendus.",
      notInstalled:
        "Kui midagi ei juhtu, avage õppimisrakendus sellel seadmel ja logige seal uuesti sisse. See leht ei säilita teie sisselogimise andmeid.",
    },
    appPair: {
      title: "Avage see õppimisrakendusega",
      body: "See link ühendab rakenduse „Learning Companion“ Teie kontoga. Skaneerige QR-kood rakendusega või avage link seadmes, kus rakendus on installitud.",
      notInstalled:
        "Kas sellel seadmel pole rakendust? Paigaldage esmalt Learning Companion. See leht ei säilita koodi.",
    },
    scopeAll: "Lubatud: kõik, mida te teha võite",
    scopeSome: "Lubatud: {list}",
    scopeShort: {
      learnRead: "oma õppimise jälgimine",
      learnWrite: "õppimine Teile",
      messages: "Teie sõnumid",
      purchase: "Ostetud",
      voice: "Rääkimine ja kuulamine",
    },
    scope: {
      learnRead:
        "vaadake oma õppimist: kursused, õppetunnid, edusammud, märkmed, klassid, kohtumised, Creative Space ja rühmad",
      learnWrite:
        "„Õppige enda jaoks“: salvestage edusamme ja märkmeid, vastake viktoriinidele, registreeruge sessioonidele, töötage Creative Space’is",
      messages: "lugeda ja kirjutada sõnumeid, sealhulgas platvormi meeskonnaga",
      purchase: "alustage oste, mille eest tasute maksepakkuja lehel, ning haldage oma tellimusi ja kuponge",
      voice:
        "Räägi ja kuula: dikteerimine, ettelugemine ja häälvestlus; teie hääl läbib meie servereid ja jõuab kõneteenuse pakkujani",
    },
    privacy:
      "Kõik, mida teie agent Academys loeb, edastatakse selle pakkujale (nt Anthropic või OpenAI) vastavalt teie nendega sõlmitud lepingule. Agendid, mis sisselogimist ei toeta, saavad selle asemel kasutada allolevat juurdepääsuvõtit.",
    consent: {
      title: "Kas ühendada „{name}“ teie Academyga?",
      titleUnknown: "Kas ühendada AI-agent?",
      as: "Olete sisse logitud kui {name} ({email}).",
      canTitle: "Agent saab",
      canRead: "lugeda teie kursusi, edenemist, märkmeid, klasse, rühmi ja sõnumeid",
      canAct: "tegutseda teie eest: nt teha märkmeid, kirjutada sõnumeid, broneerida mentorluskohtumise",
      sameRights: "kunagi rohkem, kui te ise teha saaksite",
      nothing: "Mitte midagi, mida see agent palus, ei tohi lubada. Alusta ühendust uuesti oma AI-agendis.",
      official:
        "See on Academy enda õppimisrakendus. Rakendus saab juurdepääsu ainult sellele, mida siin lubate, nagu iga teine rakenduski.",
      sendsTo: "Vastus läheb: {hosts}",
      warning:
        "Lubage seda ainult siis, kui olete just ise Academy oma AI-agendile lisanud. Ühenduse saate igal ajal katkestada menüüs „Minu konto“ → „Minu AI-agendid“.",
      allow: "Luba",
      deny: "Keela",
      broken: "See link on puudulik. Alustage ühendamist oma AI-agendis uuesti.",
    },
  },
  agenda: {
    title: "Tulekul",
    nothing: "Midagi pole tulemas. Siin kuvatakse uued otsetunnid, mentorluskohtumised ja sõnumid.",
    live: "Otsetund",
    liveNow: "Otsetund käib",
    mentoring: "Mentorlus",
    nextWith: "Järgmine kohtumine: {name}, {date}",
    with: "Koos: {name}",
    tasks: "{count, plural, other {# avatud ülesannet} one {# avatud ülesanne}}",
    unread: "{count, plural, one {# lugemata sõnum} other {# lugemata sõnumit}}",
  },
  aiAccess: {
    title: "AI õppijatele",
    intro:
      "Õpilased ja juhendatavad ei too Academysse kaasa oma AI-d. Siin otsustate teie, kas nad võivad AI-d kasutada: AI-õppekaaslast (vestlus) ja harjutusküsimusi, mõlemad teie organisatsiooni AI-pakkujate kaudu. Mõlemad arvestatakse teie päevasesse AI-eelarvesse. Koolitajad, mentorid ja administraatorid võivad alati. Reaalajas juhendaja lülitatakse sisse kursuse kaupa. Õppijad saavad endiselt väljastpoolt ühendada oma AI-agendi (Minu konto → Minu AI-agendid).",
    toggle: "Paku AI-õppekaaslast õpilastele ja juhendatavatele",
    on: "Sisse lülitatud: nad näevad menüüs, õppetundides ja kursuse lehtedel „AI-õppekaaslast“.",
    off: "Väljas: nad ei näe AI-õppekaaslast kuskil.",
    notOffered:
      "Teie organisatsioon ei paku AI-õppekaaslast. Saate ühendada oma AI-agendi menüüs „Minu konto“ → „Minu AI-agendid“.",
    knowledgeToggle: "Luba õpilastel ja juhendatavatel küsida ettevõtte teadmiste kohta",
    knowledgeOn: "Sisse lülitatud: AI-õppekaaslane vastab ka dokumentide põhjal, mida igaüks neist võib lugeda.",
    knowledgeOff: "Väljas: ainult koolitajad, mentorid ja administraatorid saavad küsida ettevõtte teadmiste kohta.",
  },
} satisfies Widen<typeof en>;
