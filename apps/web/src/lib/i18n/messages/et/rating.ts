// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/rating";
import type { Widen } from "../../types";

export default {
  summary: "{average} 5-st tärnist, {count, plural, one {# hinnang} other {# hinnangut}}",
  pick: "Teie hinnang",
  stars: "{count, plural, one {# tärn} other {# tärni}}",
  title: "Kuidas see kursus teile meeldis?",
  hint: "Olete kursuse läbinud – teie hinnang aitab teistel valida ja koolitajatel kursust täiustada.",
  comment: "Kommentaar",
  commentPlaceholder: "Mis oli hea ja mis võiks olla parem? (valikuline, koolitajad näevad seda ilma teie nimeta)",
  save: "Salvesta hinnang",
  yours: "Teie hinnang",
  change: "Muuda",
  rate: "Hinda kursust",
  panelTitle: "Hinnangud",
  none: "Hinnanguid pole veel. Õppijad saavad kursust hinnata pärast selle lõpetamist.",
  anonymous: "Kommentaarid kuvatakse ilma nimedeta.",
  who: "Hinnanguid annavad ainult need osalejad, kes on läbinud kõik õppetükid.",
} satisfies Widen<typeof en>;
