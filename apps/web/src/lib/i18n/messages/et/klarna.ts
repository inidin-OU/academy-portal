// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/klarna";
import type { Widen } from "../../types";

export default {
  onPage: "Makse lehel saate maksta ka Klarna kaudu.",
  choose: "Või makske Klarna kaudu",
  hint: "Klarna vajab Teie nime ja arveaadressi. Me edastame need andmed selle makse tegemiseks maksepakkujale ega säilita neid ise.",
  givenName: "Eesnimi",
  familyName: "Perekonnanimi",
  street: "Tänav ja majanumber",
  street2: "Aadressi teine rida",
  postalCode: "Postindeks",
  city: "Linn",
  country: "Riik (2 tähte, nt DE)",
  pay: "Telli kohustusega maksta (Klarnaga)",
  cancel: "Tühista",
} satisfies Widen<typeof en>;
