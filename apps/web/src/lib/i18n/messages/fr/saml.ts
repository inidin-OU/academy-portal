// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/fr.json, not this file.
import type en from "../en/saml";
import type { Widen } from "../../types";

export default {
  intro:
    "Le personnel se connecte avec son compte professionnel via Microsoft Entra, Google Workspace, OpenID Connect ou SAML 2.0. La validation du domaine, le test et l’activation protègent l’accès.",
  instructions:
    "Pour OpenID Connect, enregistrez une application avec l’URI de redirection ci-dessous. Pour SAML, importez les métadonnées de l’IdP pour obtenir les métadonnées et l’adresse de réponse de la connexion.",
  redirectLabel: "URI de redirection OIDC",
  metadata: "Métadonnées IdP (XML)",
  metadataHint:
    "Exportez les métadonnées d’une seule application SAML depuis le fournisseur d’identité. Maximum 128 Kio ; une adresse de connexion HTTPS et des certificats de signature RSA valides sont requis.",
  upload: "Importer un fichier XML",
  fileError: "Le fichier est illisible ou dépasse 128 Kio.",
  emailAttribute: "Attribut d’adresse e-mail",
  attributeHint:
    "Nom exact de l’attribut dans l’assertion, par exemple email ou l’URI complète. Une seule adresse e-mail doit être transmise par personne.",
  nameAttribute: "Attribut du nom affiché",
  setupHint:
    "Importez les métadonnées Academy chez le fournisseur d’identité. Il doit accepter les requêtes signées et envoyer des assertions signées avec un NameID stable. Lancez la connexion depuis le portail, puis vérifiez le domaine, testez et activez.",
  idpIssuer: "Entity ID du fournisseur",
  entityId: "Entity ID Academy",
  acs: "Adresse de réponse (ACS)",
  spMetadata: "Métadonnées Academy",
  openMetadata: "Ouvrir les métadonnées",
  spExpiry: "Certificat Academy valide jusqu’au",
  metadataExpiry: "Métadonnées IdP valides jusqu’au",
  certificates: "Certificats de signature IdP approuvés (SHA-256)",
  retest:
    "Toute modification des métadonnées ou des attributs désactive la connexion jusqu’à un nouveau test et une nouvelle activation. Un XML vide conserve les métadonnées actuelles.",
  edit: "Modifier les métadonnées et attributs",
  saved: "Paramètres SAML enregistrés.",
  rotate: "Renouveler la clé de signature Academy",
  rotateWarning:
    "La clé actuelle sera remplacée et la connexion désactivée. Importez les nouvelles métadonnées Academy chez le fournisseur, puis testez et activez à nouveau.",
  confirmRotate: "Remplacer la clé et désactiver",
} satisfies Widen<typeof en>;
