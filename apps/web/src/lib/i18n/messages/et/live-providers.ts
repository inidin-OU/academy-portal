// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/live-providers";
import type { Widen } from "../../types";

export default {
  title: "Otseülekande pakkujate heakskiitmine",
  intro:
    "Reaalajas režiimis kuuleb teenusepakkuja isiku häält, kui too räägib. Ühendus kulgeb meie serverite kaudu, seega teenusepakkuja ei näe isiku IP-aadressi. Reaalajas režiimi, mis töötab teie organisatsiooni enda teenusepakkuja kontoga, pakutakse alles siis, kui olete siin registreerinud selle õigusliku aluse, andmetöötlemisleppe ja andmete edastamise aluse. Seni jääb see teie töötajatele suletuks.",
  platformNote:
    "Platvormi tehisintellekti reaalajas režiimid (platvormi enda õppuritele) kiidab heaks platvormi meeskond.",
  modes: {
    live_conversation: "Reaalajas vestlus",
    live_transcription: "Reaalajas tuvastamine",
    live_tutor: "Reaalajas juhendaja",
    presenter: "Esitaja",
  },
  modeHints: {
    live_conversation: "Kõnest kõnesse kaaslases ja keeleõpetajas (OpenAI Realtime).",
    live_transcription: "Tekst ilmub, kui inimene räägib vestlusrežiimis (Mistral).",
    live_tutor:
      "Kursusel rääkiv avatar. LiveAvatar näitab ainult avatari ega kuule kedagi; hääl, mis kuulab ja vastab, pärineb reaalajas vestlusest (OpenAI Realtime), mis vajab omaette kirjet.",
    presenter:
      "Esitlust pidav avatar. LiveAvatar näitab ainult avatari ega kuule kedagi; hääl, mis kuulab ja vastab, pärineb reaalajas vestlusest (OpenAI Realtime), mis vajab omaette sissekannet.",
  },
  providers: {
    openai: "OpenAI",
    mistral: "Mistral",
    liveavatar: "LiveAvatar (HeyGen)",
  },
  approved: "Heaks kiidetud",
  blocked: "Suletud",
  reviewDue: "Läbivaatamine ootab",
  record: "Lisa kanne",
  edit: "Muuda",
  remove: "Eemalda",
  removeConfirm: "Kas soovite selle kande kustutada? Reaalajas režiim suletakse teie kasutajatele kohe.",
  cancel: "Tühista",
  save: "Salvesta",
  saving: "Salvestamine…",
  saved: "Salvestatud. Reaalajas režiim on avatud.",
  removed: "Eemaldatud. Reaalajas režiim on suletud.",
  legalBasis: "Õiguslik alus",
  legalBasisHint:
    "Näiteks: GDPRi artikli 6 lõike 1 punkt b isiku algatatud reaalajas vestluse puhul; teie enda alus teie töötajate jaoks.",
  dpaReference: "Andmetöötlemise leping",
  dpaReferenceHint: "Nimi, kuupäev ja registreerimiskoht.",
  transferBasis: "Andmete edastamine väljapoole ELi/EMP-d",
  transferBases: {
    eu_only: "Puudub: andmeid töödeldakse ainult ELis/EMPs",
    adequacy: "Piisavuse otsus (nt ELi ja USA andmekaitseraamistik)",
    scc: "Standardlepingutingimused (artikkel 46)",
    other: "Muu kaitsemeede (artikkel 46)",
  },
  transferDetails: "Hõlmatud üksus ja toode",
  transferDetailsHint:
    "Andmeid vastuvõttev ettevõte ja teenus, mida alus hõlmab, nt DPF-nimekirjas olev sertifitseeritud üksus; ainult ELi puhul – koht, kus andmeid töödeldakse.",
  dataFlows: "Andmevoogud",
  dataFlowsHint:
    "Mis edastatakse teenusepakkujale (heli, transkriptsioon), kui kaua seda säilitatakse ja kas seda kasutatakse koolituse eesmärgil.",
  reviewOn: "Läbivaatamine (valikuline)",
  recordedBy: "Salvestanud {name} kell {date}",
  recordedOn: "Salvestatud {date}",
  updatedBy: "Viimati muutis {name} kell {date}",
  updatedOn: "Viimati muudetud {date}",
  reviewOnValue: "Läbivaatamine aadressil {date}",
  closed: {
    live_conversation: "Reaalajas vestlus ei ole veel saadaval. Vestlus toimub kordamööda.",
    live_transcription: "Reaalajas tunnistamine ei ole veel saadaval.",
    live_tutor: "Reaalajas juhendaja pole veel saadaval.",
    presenter: "Esitaja pole veel saadaval.",
  },
  recordInPortal: "Registreerige heakskiitmine menüüs „Haldamine“ → „Integreerimised“ → „Tehisintellekt“.",
  recordInConsole: "Platvormi kanne salvestatakse halduskonsolisse (AI → Otseülekande pakkujad).",
} satisfies Widen<typeof en>;
