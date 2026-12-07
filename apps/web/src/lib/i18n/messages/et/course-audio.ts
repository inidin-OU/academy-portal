// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/course-audio";
import type { Widen } from "../../types";

export default {
  title: "Kuula",
  meta: "{count} osa, ka ilma ekraanita",
  aiVoices: "Tehisintellekti hääled",
  style: "Versioon",
  styles: {
    narrated: "Heliversioon",
    dialog: "Kahe hääle vestlus",
    read: "Ettelugemine",
  },
  readInstead:
    "Seda õppetundi loetakse sellisena, nagu see on: selle kuulamiseks mõeldud tekst ei läbinud kontrolli, mis tagab, et selles öeldakse ainult seda, mida õppetundis öeldakse.",
  questions: "Kordamine: jah või ei?",
  yes: "Jah",
  no: "Ei",
  right: "Õige.",
  notQuite: "Mitte päris: kuulake uuesti.",
  transcript: "Ärakiri",
  heard: "kuulatud",
  hint: "Esitus jätkub lukustatud ekraaniga; kõrvaklapid ja lukustuskuva käivitavad, peatavad ja hüppavad. Õpperakenduses ka võrguühenduseta. Lõpuni kuulatud õppetund loetakse tehtuks.",
  download: "Laadi kõik osad alla (ZIP)",
  switchTitle: "Heliversioon õppijatele",
  switchHint: "Valmistatud teie organisatsiooni tehisintellekti abil kõigile kursusel osalejatele",
  make: "Loo",
  status: {
    ordered: "valmimas",
    ready: "valmis",
    failed: "ebaõnnestunud",
  },
} satisfies Widen<typeof en>;
