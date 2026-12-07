// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/launch";
import type { Widen } from "../../types";

export default {
  openingCourse: "Kursuse avamine…",
  openingActivity: "Tegevuse avamine…",
  courseFailed: "Kursust ei õnnestunud avada",
  activityFailed: "Tegevust ei õnnestunud avada",
  incomplete: "Link on puudulik või aegunud. Avage tegevus uuesti oma õppeplatvormilt.",
  deepLinkTitle: "Lisage kursus oma õppeplatvormile",
  loadingCourses: "Kursuste laadimine…",
  noCourses: "Avaldatud kursusi pole veel.",
  addCourse: "Lisa",
  adding: "Lisamine…",
  fromLms: "Avasite selle oma õppeplatvormilt.",
  exit: "Valmis – mine tagasi",
  exiting: "Naasmine…",
  lmsNotHere: "See osa pole saadaval, kui avate kursuse oma õppeplatvormilt.",
  lmsStartAgain: "Avage kursus uuesti oma õppeplatvormilt.",
  lmsConfirmTitle: "Kas see olete teie?",
  lmsConfirmHint:
    "See õppeplatvorm on seotud Academy kontoga. Saatsime selle omanikule päringu: kui ta Academys kinnitab, avaneb kursus tema enda edenemisega. Vastuseta avaneb see viie minuti pärast külalisena.",
  lmsLinkHint:
    "Teil on Academy konto? Siduge see õppeplatvorm sellega: hankige siit kood ja sisestage see Academys jaotises Minu konto → Turvalisus → Õppeplatvormid.",
  lmsLinkButton: "Hangi sidumiskood",
  lmsLinkCode: "Teie kood (kehtib 15 minutit):",
} satisfies Widen<typeof en>;
