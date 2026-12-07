// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/age";
import type { Widen } from "../../types";

export default {
  groups: {
    under_6: "Alla 6-aastased",
    "6_9": "6–9",
    "10_13": "10–13",
    "14_15": "14–15",
    "16_17": "16–17",
    "18_plus": "18 ja vanemad",
  },
  engagement: {
    employee: "Töötaja",
    apprentice: "Töökohapõhise õppe õppija",
    dual_student: "Duaalõppe üliõpilane",
    working_student: "Töötav üliõpilane / üliõpilane-assistent",
    intern: "Praktikant",
    pupil_internship: "Koolipraktika",
    trainee: "Stažöör",
    temporary: "Ajutine / väikesemahuline töö",
    external: "Välistöötaja (vabakutseline, agentuuri töötaja, alltöövõtja)",
    manager: "Juht",
    other: "Muu",
  },
  kinds: {
    business: "Ettevõte",
    university: "Ülikool",
    nonprofit: "Mittetulundusorganisatsioon",
    school: "Kool",
    kindergarten: "Lasteaed",
  },
  kindLabel: "Organisatsiooni liik",
  kindHint:
    "Ettevõtted koolitavad oma töötajaid ja töökohapõhise õppe õppijaid või pakuvad koolitust. Koolid, ülikoolid ja muud liigid lisanduvad hiljem.",
  adult: "Olen vähemalt 18-aastane.",
  ownerAdult: "Olen vähemalt 18-aastane.",
  fields: {
    age: "Vanuserühm",
    ageHint: "Säilitatakse ainult vanuserühm, mitte kunagi sünnikuupäev.",
    engagement: "Staatus",
    choose: "Palun valige",
  },
  gate: {
    title: "Esmalt üks kiire küsimus",
    intro:
      "Teie vanuserühm ja staatus organisatsioonis määravad, millised AI-funktsioonid on teile avatud ja kuidas need toimivad. Seni jäävad AI-funktsioonid suletuks; kõik muu toimib tavapäraselt.",
    introPlatform:
      "Platvorm on hetkel avatud täiskasvanutele. Palun kinnitage oma vanus, et alustada kursusi ja kasutada AI-funktsioone.",
    preset: "Teie staatuse on määranud teie organisatsioon.",
    why: "Alla 18-aastastel on täiendav kaitse.",
    save: "Salvesta",
    saving: "Salvestamine…",
  },
  profile: {
    managed: "Seda haldab teie organisatsioon; kui midagi on valesti, pöörduge sinna.",
    self: "Teie olete seda ise kinnitanud.",
    conflict:
      "Teie sisestatud andmed erinevad sellest, mille määras teie organisatsioon; kuni asja lahendamiseni kehtib noorem vanuserühm.",
  },
  people: {
    age: "Vanus ja staatus",
    unknown: "Vanus teadmata",
    conflict: "erineb",
    conflictHint: "Isik märkis teise vanuserühma. Kuni te selle lahendate, kehtib noorem vanuserühm.",
    save: "Salvesta vanus ja staatus",
    external: "Tasuta õppijad määravad oma vanuse ise.",
  },
  import: {
    ageGroup: "Vanuserühm ei kuulu nende hulka, mida teie organisatsioon võib omada (14–15, 16–17, 18+).",
    status: "Staatus on tundmatu (nt töötaja, töökohapõhise õppe õppija, töötav üliõpilane).",
    minor: "alla 18",
    columns: "Valikulised veerud: vanuserühm (14–15, 16–17, 18+) ja staatus (töötaja, töökohapõhise õppe õppija, …).",
  },
  rules: {
    status: "Staatus",
  },
  minors: {
    title: "Koolituses osalevad alaealised",
    hint: "Alla 18-aastased (töökohapõhise õppe õppijad, duaalõppe õppijad, tööpraktikal olevad noored) saavad kasutada neile mõeldud AI-funktsioone täiendava kaitsega: iga lauset kontrollitakse enne kuvamist või ettelugemist, kõnest kõnesse funktsiooni pole, salvestusi ei tehta, kui nad ise seda ei vali, vestlused kustutatakse 90 päeva möödudes ja õppekaaslane märgib üles ainult selle, mida nad õpivad. Muud AI-tööriistad jäävad neile suletuks.",
    count: "Alla 18-aastaseid praegu siin: {count}",
    off: "Välja lülitatud: alla 18-aastastel on kursused, kuid mitte AI-funktsioone.",
    lawful:
      "Need inimesed töötavad meil seaduslikult ja me järgime oma riigi alaealiste töötamist reguleerivat õigust.",
    provider: "Meie AI-pakkujad lubavad alla 18-aastastel neid kasutada.",
    contact: "Alaealiste kontaktisik",
    contactHint:
      "Näiteks koolitusjuht või personaliosakond koos e-posti aadressiga. Õppekaaslane nimetab neid, kui noor vajab abi väljaspool õppimist.",
    switchOn: "Ava AI-funktsioonid alaealistele",
    switchOff: "Sulge need uuesti",
    on: "Avatud alaealistele alates {when}.",
    rules: "Nende kaitsemeetmed kehtivad kõigis AI-funktsioonides, mida nad saavad kasutada.",
    assessmentTitle: "Alaealiste taseme määramine ja õpitõendid",
    assessmentHint:
      "Vaikimisi välja lülitatud. Lülitage see sisse alles siis, kui teie organisatsioon on selle ise läbi kontrollinud (ELi tehisintellekti määrus, andmekaitse) ja suudab vastutust kanda.",
    assessmentCheck:
      "Meie organisatsioon on kontrollinud alla 18-aastaste taseme määramist ja õpitõendeid ning võtab selle eest vastutuse.",
    assessmentSwitchOn: "Lülita sisse",
    assessmentOff: "Lülita välja",
    assessmentOn: "Sees alates {when}.",
    assessmentLocked: "Platvorm ei võimalda seda hetkel.",
  },
} satisfies Widen<typeof en>;
