// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/course-lifecycle";
import type { Widen } from "../../types";

export default {
  part: "Olek",
  notYours: "Kursust saavad peatada, arhiveerida või kustutada ainult selle autor või organisatsiooni administraator.",
  admin: {
    intro:
      "Kõik organisatsiooni kursused: peata, arhiveeri või kustuta. Koolitajad teevad seda oma kursustega kursusestuudios.",
    empty: "Kursusi veel pole.",
  },
  meta: {
    published: "Aktiivne",
    draft: "Mustand",
    deactivated: "Peatatud",
    archived: "Arhiveeritud",
  },
  state: {
    active: "Kursus on aktiivne: kataloogis nii, nagu sa selle seadistasid, ja avatud uutele õppijatele.",
    draft: "Kursus on mustand: seda näevad ainult koolitajad.",
    deactivated:
      "Peatatud alates {date}: kataloogist ja pakkumistest väljas, uusi inimesi ei saa määrata ega registreeruda. Need, kes juba õpivad, jätkavad.",
    archived: "Arhiveeritud: õppijad ei saa seda enam avada. Tunnistused, tõendid ja märkmed jäävad alles.",
    moderation: "Arhiveeritud modereerimisotsusega: seda ei saa taastada.",
  },
  deactivate: {
    title: "Peata",
    text: "Kursus kaob kataloogist ja pakkumistest; uusi inimesi ei saa määrata, nad ei saa registreeruda ega seda osta. Need, kes juba õpivad, jätkavad. Ühe klõpsuga saad selle uuesti aktiveerida.",
    button: "Peata",
    confirm:
      "Kas peatada „{title}“? Need, kes juba õpivad, jätkavad; uusi ei lisandu, kuni sa selle uuesti aktiveerid.",
    onlyPublished: "Peatada saab ainult avaldatud kursust.",
  },
  reactivate: {
    title: "Aktiveeri uuesti",
    text: "Kursus on peatatud. Uuesti aktiveerituna on see jälle avatud uutele õppijatele ja tagasi kataloogis, kui see seal on.",
    button: "Aktiveeri uuesti",
  },
  archive: {
    title: "Arhiveeri",
    text: "Viib kursuse põhiloendist vahekaardile „Arhiiv“. Õppijad ei saa seda enam avada; tunnistused, tõendid ja märkmed jäävad alles. Sealt saad selle taastada.",
    button: "Arhiveeri",
    confirmTitle: "Kas arhiveerida „{title}“?",
    confirmIntro: "Kursus läheb arhiivi. Sealt saad selle igal ajal taastada.",
    learners:
      "{count, plural, =0 {Keegi ei õpi selles.} one {# inimene on selles õppinud: ta ei saa seda enam avada.} other {# inimest on selles õppinud: nad ei saa seda enam avada.}}",
  },
  unarchive: {
    title: "Taasta arhiivist",
    text: "Toob kursuse tagasi sellisena, nagu see oli: avaldatud või mustand ning endiselt peatatud, kui see oli.",
    button: "Taasta",
  },
  delete: {
    title: "Kustuta",
    text: "Viib kursuse prügikasti: see kaob kohe kõigi jaoks. Prügikastist saad selle taastada 30 päeva jooksul (administraatorid 60); seejärel kustutatakse see koos kogu sisuga lõplikult.",
    button: "Kustuta kursus",
    confirmTitle: "Kas kustutada „{title}“?",
    confirmIntro:
      "Kursus läheb nüüd prügikasti. Lõplikul kustutamisel kaob vasakul loetletu; paremal loetletu jääb alles.",
  },
  blocked: "See pole veel võimalik. Lõpeta kõigepealt see:",
  blockers: {
    training: "Kohustuslik koolitus nõuab seda (meeskonnad)",
    program: "Programm sisaldab seda",
    linked: "Teised kursused näitavad seda süvendusena või valikuna",
    offer: "Turuplatsi pakkumine müüb seda",
    live: "Sellel on otseülekandeid",
    pending_order: "Üks ost on veel tasumata",
  },
  goes: {
    title: "Mis kaob",
    lessons: "{count, plural, one {# õppetund} other {# õppetundi}} koos jaotiste, süvenduste ja versioonidega",
    files: "{count, plural, one {# fail või pilt} other {# faili ja pilti}}, helivariant",
    learners: "{count, plural, one {# inimese} other {# inimese}} edenemine, vastused ja märkmed",
    classes: "Määramised {count, plural, one {# klassile} other {# klassile}}, kõik registreerimised",
    versions: "{count, plural, one {# avaldatud versioon} other {# avaldatud versiooni}}",
  },
  stays: {
    title: "Mis jääb",
    trainingRecords:
      "{count, plural, one {# kohustusliku koolituse voor} other {# kohustusliku koolituse vooru}} koos tunnistustega (kursuse pealkirjaga)",
    badges: "{count, plural, one {# õppijate teenitud märk} other {# õppijate teenitud märki}}",
    orders: "{count, plural, one {# ost} other {# ostu}} koos arvetega (raamatupidamise jaoks)",
  },
  archiveTab: {
    label: "Arhiiv",
    intro: "Arhiveeritud kursused: õppijad ei saa neid avada. Taasta üks või kustuta see.",
    empty: "Arhiveeritud kursusi pole.",
    wasPublished: "Avaldatud {date}",
    wasDraft: "Mustand",
    moderation: "Eemaldatud modereerimisotsusega",
  },
} satisfies Widen<typeof en>;
