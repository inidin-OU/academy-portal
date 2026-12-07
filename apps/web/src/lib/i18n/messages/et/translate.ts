// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/translate";
import type { Widen } from "../../types";

export default {
  pageSubtitle: "Tõlgi tekste ja dokumente teistesse keeltesse DeepL abil.",
  title: "Tõlgi DeepLiga",
  tabs: {
    text: "Tekst",
    documents: "Dokumendid",
  },
  intro:
    "Kleepige või kirjutage tekst ja saate selle teises keeles. Kasutatakse teie organisatsiooni DeepLi tähemärke.",
  usage: "{used} / {limit} tähemärki on sel perioodil kasutatud",
  source: "Keelest",
  detect: "Tuvasta keel",
  target: "Keelde",
  formality: "Toon",
  text: "Tekst",
  result: "Tõlge",
  resultDetected: "Tõlge (lähtekeel: {language})",
  go: "Tõlgi",
  busy: "Tõlkimine…",
  markdown: "Säilita Markdown (kood, lingid)",
  count: "{count, plural, one {# märk} other {# märki}}",
  notConnectedTitle: "DeepL pole veel ühendatud",
  notConnected: "Teie organisatsioon ei ole DeepLi veel ühendanud.",
  connect: "Ühenda DeepL",
  askAdmin: "Palun paluge administraatoril ühendada DeepLi menüüs „Haldus“ → „Integratsioonid“ → „AI“.",
  formalities: {
    default: "Vaikimisi",
    more: "Ametlik",
    less: "Mitteametlik",
  },
  lesson: {
    open: "Tõlgi…",
    title: "Tõlgi see õppetund DeepL-iga",
    mode: "Tulemus",
    copy: "Uue õppetunnina mooduli lõppu",
    replace: "Asenda selle õppetunni tekst",
    hint: "Tekstid, küsimused, valikud ja selgitused tõlgitakse. Kood, testid ja õiged vastused jäävad muutumatuks.",
    replaceConfirm: "Kas asendada selle õppetunni tekst tõlkega? Salvestamata muudatused selles vormis lähevad kaduma.",
  },
  captions: {
    title: "Subtiitrid teistes keeltes (DeepL)",
    noTranscript:
      "Sellel salvestusel pole veel transkriptsiooni. Lisage subtiitrid või oodake, kuni salvestus on töödeldud.",
    remove: "Eemalda subtiitrid: {language}",
    hint: "Transkriptsioon tõlgitakse rida-realt ja selle ajastus säilib. Õppijad valivad keele mängijas; see on eelvalitud neile, kes kasutavad Academyt selles keeles.",
    go: "Tõlgi subtiitrid",
    again: "Tõlgi uuesti",
    close: "Sulge",
  },
  course: {
    title: "Tõlgi kursus",
    intro:
      "Loob sellest kursusest teises keeles koopia uue kavandina: pealkiri, kirjeldus, moodulid, õppetundide tekstid, testiküsimused ja selgitused. Videod kopeeritakse koos subtiitritega uues keeles; esitlusi kasutatakse uuesti muutmata kujul. Koopia vaatate ise läbi ja avaldate.",
    go: "Kopeeri keelde {language}",
    confirm:
      "Kas kopeerida kogu kursus DeepLi abil sellesse keelde? Selleks kasutatakse teie organisatsiooni DeepLi tähemärke.",
    open: "Ava koopia",
    statuses: {
      queued: "Ootab",
      running: "Tõlkimisel",
      done: "Valmis",
      failed: "Ebaõnnestunud",
    },
  },
  documents: {
    title: "Tõlgi dokumente",
    intro:
      "DeepL tõlgib kuni 30 MB suuruseid PDF-, Word-, PowerPoint-, Excel-, teksti- ja HTML-faile, säilitades nende kujunduse. Tõlgitud PDF-faile saab salvestada esitlusena.",
    choose: "Vali fail…",
    unsupported: "DeepL tõlgib PDF-, Word- (.docx), PowerPoint- (.pptx), Excel- (.xlsx), teksti- ja HTML-faile.",
    tooLarge: "Dokumentide suurus ei tohi ületada 30 MB.",
    remaining: "Jäänud umbes {seconds} s",
    billed: "{count} tähemärki",
    download: "Laadi alla",
    asPresentation: "Salvesta esitlusena",
    presentationSaved: "Salvestatud esitlusena „{title}“.",
    delete: "Kustuta",
    deleteConfirm:
      "Kas kustutada „{name}“? Saate dokumendi prügikastist taastada 30 päeva jooksul, administraatorid 60 päeva jooksul.",
    statuses: {
      translating: "Tõlkimisel",
      done: "Valmis",
      failed: "Ebaõnnestunud",
    },
  },
} satisfies Widen<typeof en>;
