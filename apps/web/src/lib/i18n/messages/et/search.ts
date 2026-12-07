// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/search";
import type { Widen } from "../../types";

export default {
  title: "Otsing",
  subtitle: "Leidke hetk, mil teemast räägitakse mõnes videos, mida saate vaadata.",
  placeholder: "Otsi õppetunde ja videoid…",
  label: "Otsi õppetunde ja videoid",
  start: "Sisestage vähemalt kaks tähte, et alustada otsingut.",
  noResults: "Sõna „{query}“ kohta ei leitud midagi. Proovige teist sõna või kontrollige õigekirja.",
  playFrom: "Esita alates {time}",
} satisfies Widen<typeof en>;
