// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/ownProviders";
import type { Widen } from "../../types";

export default {
  title: "Teenusepakkuja teie konto jaoks",
  hint: "Uued ostud makstakse selle teenusepakkuja kaudu. Kursustepakettide ja tellimuste eest tasumine eeldab Stripe'i või Mollie'i kasutamist, arve alusel maksmine eeldab Stripe'i kasutamist.",
  saved: "Teenusepakkuja salvestatud.",
  choose: "Valige teenusepakkuja",
  providers: {
    stripe: "Stripe",
    mollie: "Mollie",
    viva: "Viva",
    adyen: "Adyen",
  },
  tax: {
    title: "Teie arvetele kehtivad maksumäärad",
    about:
      "Academy väljastab teie müügi arved teie nimel. Neile kehtivad järgmised maksumäärad, vastavalt ostja riigile ja müügi liigile; * tähistab muid juhtumeid. Hinnad on brutohinnad: maks moodustab hinnast maksumäära suuruse osa. Kui teil pole oma maksumäärasid, kehtivad platvormi maksumäärad.",
    none: "Kui teil pole oma maksumäärasid, kehtivad platvormi maksumäärad.",
    country: "Riik",
    kind: "Liik",
    kinds: {
      any: "Kõik",
      course: "Kursused",
      live: "Otseülekanded",
      mentoring: "Mentorlus",
    },
    rate: "Määr (%)",
    note: "Märkus arvel",
    add: "Lisa maksumäär",
    remove: "Eemalda",
    save: "Salvesta määrad",
    saved: "Maksumäärad salvestatud.",
  },
} satisfies Widen<typeof en>;
