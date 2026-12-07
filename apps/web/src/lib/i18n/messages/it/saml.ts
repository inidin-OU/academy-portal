// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/it.json, not this file.
import type en from "../en/saml";
import type { Widen } from "../../types";

export default {
  intro:
    "Il personale accede con il proprio account aziendale tramite Microsoft Entra, Google Workspace, OpenID Connect o SAML 2.0. La verifica del dominio, il test e l’attivazione proteggono l’accesso.",
  instructions:
    "Per OpenID Connect, registri un’applicazione con l’URI di reindirizzamento indicato. Per SAML, importi i metadati dell’IdP per ottenere i metadati e l’indirizzo di risposta della connessione.",
  redirectLabel: "URI di reindirizzamento OIDC",
  metadata: "Metadati IdP (XML)",
  metadataHint:
    "Esporti i metadati di una singola applicazione SAML dal fornitore di identità. Massimo 128 KiB; sono necessari un endpoint di accesso HTTPS e certificati di firma RSA validi.",
  upload: "Importa file XML",
  fileError: "Impossibile leggere il file oppure supera 128 KiB.",
  emailAttribute: "Attributo indirizzo email",
  attributeHint:
    "Nome esatto dell’attributo nell’asserzione, ad esempio email o l’URI completo. Ogni persona deve avere esattamente un indirizzo email.",
  nameAttribute: "Attributo nome visualizzato",
  setupHint:
    "Importi i metadati dell’Academy presso il Suo fornitore di identità. Deve accettare richieste firmate e inviare asserzioni firmate con un NameID stabile. Avvii l’accesso dal portale, poi verifichi il dominio, esegua il test e attivi la connessione.",
  idpIssuer: "Entity ID del fornitore di identità",
  entityId: "Entity ID Academy",
  acs: "Indirizzo di risposta (ACS)",
  spMetadata: "Metadati Academy",
  openMetadata: "Apri metadati",
  spExpiry: "Certificato Academy valido fino al",
  metadataExpiry: "Metadati IdP validi fino al",
  certificates: "Certificati di firma IdP attendibili (SHA-256)",
  retest:
    "Nuovi metadati o attributi disattivano la connessione fino a una nuova prova e attivazione. Il campo XML vuoto mantiene i metadati attuali.",
  edit: "Modifica metadati e attributi",
  saved: "Impostazioni SAML salvate.",
  rotate: "Rinnova chiave di firma Academy",
  rotateWarning:
    "La chiave attuale sarà sostituita e la connessione disattivata. Importi i nuovi metadati dell’Academy presso il fornitore, poi esegua il test e attivi di nuovo.",
  confirmRotate: "Sostituisci chiave e disattiva",
} satisfies Widen<typeof en>;
