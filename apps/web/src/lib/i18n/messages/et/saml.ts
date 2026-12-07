// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/et.json, not this file.
import type en from "../en/saml";
import type { Widen } from "../../types";

export default {
  intro:
    "Töötajad logivad sisse oma ettevõtte kontoga Microsoft Entra, Google Workspace, OpenID Connect või SAML 2.0 kaudu. Juurdepääsu kaitsevad domeeni tõendamine, testimine ja aktiveerimine.",
  instructions:
    "OpenID Connecti puhul registreerige rakendus allpool toodud ümbersuunamis-URI-ga. SAMLi puhul importige identiteedipakkuja metaandmed, et saada ühenduse enda metaandmed ja vastuse URL.",
  redirectLabel: "OIDC ümbersuunamise URI",
  metadata: "IdP metaandmed (XML)",
  metadataHint:
    "Eksportige identiteedipakkujast ühe SAML-rakenduse metaandmed. Kuni 128 KiB; nõutav on HTTPS-sisselogimise lõpp-punkt ja kehtivad RSA-allkirjastamissertifikaadid.",
  upload: "Impordi XML-fail",
  fileError: "Faili ei õnnestunud lugeda või selle suurus ületab 128 KiB.",
  emailAttribute: "E-posti aadressi atribuut",
  attributeHint:
    "Täpne väite atribuudi nimi, näiteks „email“ või väite täielik URI. Igal isikul peab olema täpselt üks e-posti aadress.",
  nameAttribute: "Näidatava nime atribuut",
  setupHint:
    "Importige Academy metaandmed oma identiteedipakkuja juures. See peab aktsepteerima allkirjastatud päringuid ja saatma allkirjastatud väiteid stabiilse NameID-ga. Alustage sisselogimist portaalist, seejärel tõendage domeen, testige ja aktiveerige.",
  idpIssuer: "Identiteedipakkuja entiteedi ID",
  entityId: "Academy entiteedi ID",
  acs: "Väidete vastuvõtu URL (ACS)",
  spMetadata: "Academy metaandmed",
  openMetadata: "Ava metaandmed",
  spExpiry: "Academy sertifikaat kehtib kuni",
  metadataExpiry: "IdP metaandmed kehtivad kuni",
  certificates: "Usaldusväärsed identiteedipakkuja allkirjastamissertifikaadid (SHA-256)",
  retest:
    "Uued metaandmed või atribuutide nimed lülitavad ühenduse välja, kuni see on uuesti testitud ja aktiveeritud. Tühi XML-väli jätab olemasolevad metaandmed alles.",
  edit: "Muuda metaandmeid ja atribuute",
  saved: "SAML-seaded salvestatud.",
  rotate: "Uuenda Academy allkirjastamisvõti",
  rotateWarning:
    "Praegune võti asendatakse ja ühendus lülitatakse välja. Importige uued Academy metaandmed teenusepakkuja juures, seejärel testige ja aktiveerige uuesti.",
  confirmRotate: "Asenda võti ja deaktiveeri",
} satisfies Widen<typeof en>;
