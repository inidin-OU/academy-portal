// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/help";
import type { Widen } from "../../types";

export default {
  title: "Abi",
  parts: {
    docs: "Dokumentatsioon",
    tickets: "Tugipäringud",
  },
  subtitle: "Juhendid teie rollide jaoks, samm-sammult piltidega: mis kus asub ja kuidas iga vormi täita.",
  restartWelcome: "Näita sissejuhatust uuesti",
  contents: "Sisukord",
  enlarge: "Ava pilt täissuuruses",
  sections: "{count, plural, one {# jaotis} other {# jaotist}}",
  openAll: "Ava kõik",
  closeAll: "Sulge kõik",
  aside: {
    tip: "Nõuanne",
    note: "Märkus",
    caution: "Ettevaatust",
    danger: "Oht",
  },
  search: "Otsi abi",
  searchedIn: "(otsiti: {handbooks})",
  results: "{count, plural, =0 {Midagi ei leitud} one {Leiti # lehekülg} other {Leiti # lehekülge}}",
  englishOnly: "Käsiraamatud on kirjutatud inglise keeles.",
  guide: "Samm-sammuline juhend abis",
  onThisPage: "Sellel lehel",
  previous: "Eelmine",
  next: "Järgmine",
  handbooks: "Käsiraamatud",
  loadFailed: "Abi ei õnnestunud laadida. Palun laadige leht uuesti.",
  allHandbooks: "Kõik käsiraamatud",
  allHandbooksHint: "Dokumentide veebisait, kus on kõik avalikud käsiraamatud, sealhulgas teiste rollide omad",
  audiences: {
    learners: "Õppijad",
    trainers: "Koolitajad",
    admins: "Administraatorid",
  },
} satisfies Widen<typeof en>;
