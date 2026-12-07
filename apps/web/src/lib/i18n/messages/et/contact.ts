// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/contact";
import type { Widen } from "../../types";

export default {
  links: {
    contact: "Kontakt",
    dataRequest: "Teie andmed",
  },
  form: {
    name: "Teie nimi",
    email: "E-posti aadress",
    optional: "valikuline",
    website: "Veebileht",
    sending: "Saatmine…",
    rateLimit: "Liiga palju katseid. Proovige tunni aja pärast uuesti.",
    invalid: "Palun kontrollige sisestatud andmeid.",
    error: "See ei õnnestunud. Proovige hetke pärast uuesti.",
    privacyNotice: "Kasutame teie andmeid ainult teile vastamiseks. Lisateavet leiate meie {privacyLink}.",
    privacyLink: "privaatsuspoliitikast",
  },
  contact: {
    badge: "Kontakt",
    title: "Kirjutage meile.",
    intro:
      "Kas teil on küsimus {product} kohta, soovite oma organisatsioonile demot või on teil mõni muu küsimus? Me loeme kõik sõnumid ja vastame e-posti teel.",
    topics: {
      general: "Üldine küsimus",
      organisations: "{product} minu organisatsioonile",
      press: "Ajakirjandus",
      other: "Midagi muud",
    },
    message: "Teie sõnum",
    supportHint: "Olete sisse logitud? Jaotises Abi saate avada tugipileti ja jälgida seal vastuseid.",
    privacyHint: "Kas küsimus puudutab andmeid, mida me teie kohta hoiame? Kasutage {dataRequestLink}.",
    dataRequestLink: "andmepäringut",
    response: "Vastame tavaliselt kahe tööpäeva jooksul.",
    successTitle: "Aitäh, teie sõnum on meil olemas.",
    success: "Vastame teile e-posti teel. Peagi saate lühikese kinnituse.",
    direct: "Võite meile kirjutada ka otse aadressil {email}.",
  },
  dataRequest: {
    badge: "Teie andmed",
    title: "Küsige, milliseid andmeid me teie kohta hoiame.",
    intro:
      "Saate teada, milliseid isikuandmeid me teie kohta hoiame, saada neist koopia, lasta neid parandada või kustutada, piirata nende kasutamist või esitada vastuväite. Vastame ühe kuu jooksul.",
    kind: "Mida soovite?",
    kinds: {
      access: "Teada, milliseid andmeid te minu kohta hoiate",
      portability: "Koopia minu andmetest masinloetavas vormingus",
      correction: "Parandada valed või puudulikud andmed",
      deletion: "Kustutada minu andmed",
      restriction: "Piirata minu andmete kasutamist",
      objection: "Esitada vastuväide minu andmete kasutamisele",
      optOut: "Mitte müüa ega jagada minu andmeid",
      other: "Muu küsimus minu andmete kohta",
    },
    details: "Üksikasjad {optional}",
    detailsHint: "Näiteks ajavahemik, organisatsioon või mida tuleks parandada.",
    emailHint: "Kasutage aadressi, millega on seotud teie konto või meie kirjavahetus. Saadame sinna kinnituslingi.",
    submit: "Saada päring",
    successTitle: "Palun kinnitage oma päring.",
    success: "Saatsime lingi aadressile {email}. Päring kehtib siis, kui olete lingi avanud. Link kehtib seitse päeva.",
    successHint: "E-kirja pole? Vaadake rämpsposti kausta. Valesti sisestatud aadressile ei jõua midagi.",
    confirming: "Päringu kinnitamine…",
    confirmedTitle: "Aitäh, teie päring on kinnitatud.",
    confirmed: "Vastame ühe kuu jooksul ja saadame teile nüüd e-posti teel kinnituse.",
    invalidLink: "See link ei kehti või on aegunud. Palun saatke päring uuesti.",
    newRequest: "Uus päring",
    accountHint:
      "Teil on konto? Logige sisse ja esitage päring jaotises {accountLink}: kinnituskirja pole vaja ja oma andmed saate seal kohe alla laadida.",
    accountLink: "Minu konto → Minu andmed",
  },
  account: {
    title: "Päring teie andmete kohta",
    hint: "Küsige, milliseid andmeid me teie kohta hoiame, või paluge koopiat, parandamist või kustutamist. Vastame ühe kuu jooksul e-kirjaga aadressile {email}.",
    requestFor: "Päring: {name} ({email})",
    sent: "Teie päring on meil olemas (number {id}). Vastame ühe kuu jooksul ja saatsime teile e-kirjaga kinnituse.",
    another: "Uus päring",
  },
  gpc: {
    detected:
      "Teie brauser saadab Global Privacy Control signaali. Me austame seda: käsitleme seda teie vastuväitena teie isikuandmete igasugusele müümisele või jagamisele.",
    always:
      "Me ei müü isikuandmeid, ei jaga neid reklaami eesmärgil ega kasuta jälgimistehnoloogiaid. Global Privacy Control'i järgitakse {product} iga leheküljel.",
  },
} satisfies Widen<typeof en>;
