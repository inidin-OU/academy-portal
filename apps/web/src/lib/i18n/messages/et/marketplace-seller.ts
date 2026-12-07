// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/marketplace-seller";
import type { Widen } from "../../types";

export default {
  title: "Müüja andmed",
  complete: "täielik",
  incomplete: "puudulik",
  about:
    "Mida platvorm vajab teie organisatsioonilt väljavõtete, väljamaksete ja müüjate aastaaruande jaoks. Maksukood ja IBAN salvestatakse krüpteeritult ning neist kuvatakse ainult viimased märgid.",
  missing: "Väljamaksete jaoks puudub veel: {fields}. Väljamaksed ootavad, kuni see on täidetud.",
  fields: {
    legal_name: "ametlik nimi",
    address: "aadress",
    country: "riik",
    tax_number: "maksukood",
    vat_number: "käibemaksukohustuslase number",
    registration_number: "registreerimisnumber",
    iban: "IBAN",
  },
  labels: {
    legalName: "Ametlik nimi",
    addressLine1: "Aadress",
    addressLine2: "Aadress (teine rida)",
    postalCode: "Postindeks",
    city: "Linn",
    country: "Riik (kaks tähte, nt EE)",
    vatNumber: "Käibemaksukohustuslase number",
    registrationNumber: "Registreerimisnumber",
    taxNumber: "Maksukood",
    iban: "IBAN",
    vatNote: "Teie käibemaksustaatus aruannete jaoks",
  },
  stored: "Salvestatud: {hint}. Asendamiseks sisestage uus.",
  vatNoteHint:
    "Kirjutage oma sõnadega, nt kas arvestate käibemaksu ja milliste eeskirjade alusel. See kuvatakse väljavõtetel.",
  save: "Salvesta müüja andmed",
  edit: "Muuda müüja andmeid",
  saved: "Müüja andmed salvestatud.",
  selfBillingTitle: "Isearveldamine",
  selfBillingAbout:
    "Platvorm koostab arve teie organisatsiooni nimel ise: arve kirjutamise asemel saate väljavõtte. Selleks on vaja teie nõusolekut; selle vormi määrab teile kohalduv õigus.",
  agree: "Nõustume isearveldamisega",
  agreed: "Nõusolek salvestatud.",
  agreedBy: "Kinnitanud {name} {date}",
  withdraw: "Tühista nõusolek",
  withdrawn: "Nõusolek tühistatud.",
  chargesVat: "Meie müügilt arvestame käibemaksu",
  chargesVatHint:
    "Väljas: arvetel, mille Academy teie nimel väljastab, ei ole käibemaksu; märkige põhjus allpool oma käibemaksustaatuses.",
} satisfies Widen<typeof en>;
