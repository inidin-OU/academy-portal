// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/badges";
import type { Widen } from "../../types";

export default {
  loading: "Märgi laadimine…",
  notFound: "Seda märki ei ole olemas. See võib olla tühistatud või selle omaniku andmed on kustutatud.",
  issuedBy: "Väljastanud {issuer}, {date}",
  issuedByNoDate: "Väljastanud {issuer}",
  unknownIssuer: "tundmatu väljastaja",
  achievement: "Saavutus",
  course: "Kursus läbitud",
  titles: {
    course: "{course}: kursus läbitud",
    training: "{course}: kohustuslik koolitus läbitud",
  },
  verified: "Kinnitatud",
  verifiedHint: "See märk on ehtne: selle on allkirjastanud väljastaja ja seda ei ole tühistatud.",
  notValid: "Kehtetu",
  reasons: {
    expired: "Selle sertifikaadi kehtivusaeg on lõppenud: koolitus tuleb uuesti läbida.",
    revoked: "Väljastaja on selle märgi tühistanud.",
    unknown: "Väljastaja ei tunne seda märki.",
    signature: "Märgi allkiri ei klapi. Võimalik, et seda on muudetud.",
    other: "Seda märki ei õnnestunud kontrollida.",
  },
  checkTitle: "Kontrollige, kellele see väljastati",
  checkHint:
    "Sisestage e-posti aadress, et kontrollida, kas see märk on sellele väljastatud. Aadressi ennast märki kunagi ei salvestata.",
  check: "Kontrolli",
  isOwner: "Jah, see märk väljastati sellele e-posti aadressile.",
  notOwner: "Ei, seda märki ei ole sellele e-posti aadressile väljastatud.",
  copy: "Kopeeri märk digitaalse rahakoti jaoks",
  copied: "Kopeeritud",
  standard:
    "Open Badges 3.0: saate selle lisada igasse rahakotti või profiili, mis aktsepteerib digitaalseid tunnistusi.",
  validUntil: "Kehtib kuni {date}",
  certificate: {
    title: "Sertifikaat",
    certifies: "Käesolevaga tõendatakse, et",
    completed: "on läbinud nõutava koolituse",
    completedOn: "Lõpetatud",
    validUntil: "Kehtiv kuni",
    result: "Tulemus",
    team: "Meeskond",
    pdf: "Laadi alla PDF",
    print: "Prindi või salvesta PDF-failina",
    verify: "Kontrolli veebis",
    verifyAt: "Kontrollige seda sertifikaati aadressil {url}",
    link: "Sertifikaat",
  },
} satisfies Widen<typeof en>;
