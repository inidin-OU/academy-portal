// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/logistics";
import type { Widen } from "../../types";

export default {
  truncated: "See vaade on piiratud 1000 broneeringuga. Valige lühem ajavahemik.",
  enable: "Luba ootenimekiri",
  queueHint:
    "Kohad jaotatakse järjekorra alusel. Tasuta ürituste puhul registreeritakse teid automaatselt kõikidele järelejäänud seeria kuupäevadele. Tasuliste ürituste puhul saadetakse teile ajaliselt piiratud broneerimisettepanek.",
  queueHintInternal:
    "Kohad jaotatakse järjekorra alusel. Teid registreeritakse automaatselt kõikidele järelejäänud seeria kuupäevadele.",
  resources: "Ruumid ja varustus",
  resourceHint:
    "Iga ruum või seadmeüksus on reserveeritud eksklusiivselt. Valige maksimaalselt üks ruum ja piirake osalejate arvu vastavalt ruumi mahutavusele. Kontrollitakse ka nende üritustega seotud koolitajate ajakattuvusi.",
  calendar: "Broneerimiskalender",
  waitlist: "Ootenimekiri",
  position: "Koht järjekorras: {count}",
  offerUntil: "Broneeringupakkumine kehtib kuni {when}",
  paidHint:
    "Teilt ei võeta automaatselt tasu. Maksmine algab alles siis, kui te broneeringu selgesõnaliselt kinnitate. Juba alustatud maksete puhul säilib broneering kuni maksepakkuja vastuseni.",
  myQueue: "Minu ootenimekirjad",
  leave: "Vabasta koht ootenimekirjas",
  join: "Liitu ootenimekirjaga",
  refresh: "Värskenda",
  empty: "Ootenimekirjas pole kirjeid.",
  remove: "Eemalda ootenimekirjast",
  pay: "Broneeri hinnaga {price}",
  open: "Ava üritus",
  room: "Ruum",
  equipment: "Varustus",
  saved: "Salvestatud.",
  from: "Alates kuupäevast",
  days: "Päevad",
  noBookings: "Selles ajavahemikus pole broneeringuid.",
  inventory: "Ressursside loend",
  noResources: "Ressursse pole veel.",
  capacityValue: "Mahutavus: {count}",
  inactive: "Mitteaktiivne",
  edit: "Muuda",
  editResource: "Ressursi redigeerimine",
  newResource: "Loo ressurss",
  name: "Nimi",
  kind: "Tüüp",
  location: "Asukoht",
  capacity: "Mahutavus (valikuline)",
  active: "Aktiivne",
  save: "Salvesta",
  reset: "Lähtesta",
  states: {
    waiting: "Ootenimekirjas",
    offered: "Broneeringuks reserveeritud koht",
    promoted: "Registreeritud",
    cancelled: "Ootenimekirja koht vabastatud",
    expired: "Broneerimispakkumine on aegunud",
  },
} satisfies Widen<typeof en>;
