// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/standards";
import type { Widen } from "../../types";

export default {
  format: "Sisu formaat",
  importHint:
    "Laadige üles cmi5 ZIP-fail (cmi5.xml), Tin Can/xAPI ZIP-fail (tincan.xml) või täielik H5P-fail koos teekidega. Paketi asendamine loob uue sisu; vanemate pakettide edenemine säilitatakse ajaloona.",
  importPackage: "Impordi pakett",
  packageHint:
    "Läbige kõik üksused. Sisu salvestab edenemise ja teatab lõpetamisest. Valitud üksuse jätkamiseks või vahetamiseks kasutage nuppu „Alusta“.",
  unit: "Üksus",
  startPackage: "Alusta või jätka",
  intro: "Ühendage väline õppevahend LTI 1.3 abil. Tulemused seotakse käivitatud kursuse versiooniga.",
  tool: "Õppevahend",
  disabled: "Välja lülitatud",
  target: "Registreeritud siht-URL",
  threshold: "Nõutav tulemus (%)",
  custom: "Kohandatud parameetrid (JSON)",
  save: "Salvesta link",
  manage: "LTI-vahendite haldamine",
  registration:
    "Registreerige need platvormi lõpp-punktid teenusepakkuja juures. Importige ainult selle avalik RSA-võtmekomplekt, mitte kunagi privaatvõtit. Tööriista ID on nii kliendi ID kui ka paigalduse ID.",
  name: "Nimi",
  login: "OIDC sisselogimise algatamise URL",
  redirects: "Lubatud suunamis- ja siht-URL-id (üks rea kohta)",
  keys: "Avalik RSA-võtmekomplekt (JWKS JSON)",
  register: "Registreeri vahend",
  disable: "Keela vahend",
  enable: "Luba vahend",
  rotate: "Asenda avalikud võtmed",
  saved: "Salvestatud.",
  startHint:
    "Välispakkuja saab pseudonüümse identifikaatori ja käesoleva kursuse konteksti. Tulemused edastatakse automaatselt. Pöörduge pärast lõpetamist tagasi siia.",
  prepare: "Valmista käivitus ette",
  open: "Ava õppevahend",
  refresh: "Värskenda edenemist",
  saveFirst: "Salvestage esmalt õppeelement ja seadistage seejärel selle sisu.",
} satisfies Widen<typeof en>;
