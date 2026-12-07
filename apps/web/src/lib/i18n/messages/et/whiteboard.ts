// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/whiteboard";
import type { Widen } from "../../types";

export default {
  title: "Tahvel",
  subtitle:
    "Joonistage ideid, skeeme ja selgitusi käsitsi – õppetundide ettevalmistamiseks või õpetamise ajal reaalajas joonistamiseks. Teie organisatsiooni koolitajad näevad kõiki tahvleid; lisage üks kursusele ja selle õppijad näevad seda seal, ilma et saaksid seda muuta.",
  onlyTeachers: "Tahvleid saavad kasutada ainult koolitajad.",
  create: {
    title: "Uus tahvel",
    name: "Nimi",
    placeholder: "nt Võrgu topoloogia",
    submit: "Loo ja joonista",
    creating: "Loomine…",
  },
  empty: "Tahvleid pole veel. Andke esimesele nimeks ja alustage joonistamist.",
  elements: "{count, plural, =0 {Tühi} one {# element} other {# elementi}}",
  updated: "muudetud {date}",
  by: "autor {name}",
  rename: "Nimeta ümber",
  renameLabel: "Tahvli nimi",
  delete: "Kustuta",
  deleteConfirm: "Kas kustutada „{title}“? Saate selle prügikastist 30 päeva jooksul taastada.",
  usedIn:
    "{count, plural, =0 {Kursusel veel kasutamata} one {Kasutatud # kursuse elemendis} other {Kasutatud # kursuse elemendis}}",
  inUse: "Eemaldage see kursusest enne kustutamist.",
  fullscreen: {
    page: "Täida aken",
    pageExit: "Tagasi lehele",
    enter: "Täisekraan",
    exit: "Välju täisekraanist",
  },
  picker: {
    label: "Tahvel",
    choose: "Vali tahvel",
    none: "Tahvleid pole veel. Looge esmalt tahvel menüüs „Õpetamine“ → „Tahvel“.",
    open: "Ava tahvlid",
    edit: "Muuda tahvlit",
  },
  editor: {
    back: "← Kõik tahvlid",
    loading: "Tahvli laadimine…",
    saving: "Salvestamine…",
    saved: "Salvestatud",
    unsaved: "Muudatusi pole veel salvestatud",
    failed: "Salvestamine ebaõnnestus. Järgmise muudatusega proovitakse uuesti.",
    welcome: "Joonistage, kirjutage, visandage – kõik salvestatakse jooksvalt.",
  },
} satisfies Widen<typeof en>;
