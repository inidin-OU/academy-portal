export default {
  intro:
    "Beschäftigte melden sich mit ihrem Firmenkonto über Microsoft Entra, Google Workspace, OpenID Connect oder SAML 2.0 an. Domainnachweis, Test und Freigabe schützen den Zugang.",
  instructions:
    "Für OpenID Connect registrieren Sie eine App mit der unten angegebenen Umleitungs-URI. Für SAML importieren Sie die IdP-Metadaten; danach erhalten Sie die eigenen Metadaten und die Antwortadresse der Verbindung.",
  redirectLabel: "OIDC-Umleitungs-URI",
  metadata: "IdP-Metadaten (XML)",
  metadataHint:
    "Exportieren Sie die Metadaten einer einzelnen SAML-Anwendung beim Identitätsanbieter. Maximal 128 KiB; ein HTTPS-Anmeldeziel und gültige RSA-Signaturzertifikate werden benötigt.",
  upload: "XML-Datei übernehmen",
  fileError: "Die Datei konnte nicht gelesen werden oder ist größer als 128 KiB.",
  emailAttribute: "Attribut für die E-Mail-Adresse",
  attributeHint:
    "Exakter Attributname aus der Assertion, z. B. email oder die vollständige Claim-URI. Pro Person muss genau eine E-Mail-Adresse übermittelt werden.",
  nameAttribute: "Attribut für den Anzeigenamen",
  setupHint:
    "Importieren Sie die Academy-Metadaten beim Identitätsanbieter. Dieser muss signierte Anfragen akzeptieren und signierte Assertions mit einer stabilen NameID senden. Starten Sie die Anmeldung im Portal; anschließend Domain nachweisen, testen und aktivieren.",
  idpIssuer: "Identitätsanbieter (Entity ID)",
  entityId: "Academy Entity ID",
  acs: "Antwortadresse (ACS)",
  spMetadata: "Academy-Metadaten",
  openMetadata: "Metadaten öffnen",
  spExpiry: "Academy-Zertifikat gültig bis",
  metadataExpiry: "IdP-Metadaten gültig bis",
  certificates: "Vertrauenswürdige IdP-Signaturzertifikate (SHA-256)",
  retest:
    "Neue Metadaten oder Attributnamen schalten die Verbindung aus, bis die Anmeldung erneut getestet und aktiviert wurde. Leeres XML lässt die bisherigen Metadaten bestehen.",
  edit: "Metadaten und Attribute ändern",
  saved: "SAML-Einstellungen gespeichert.",
  rotate: "Academy-Signaturschlüssel erneuern",
  rotateWarning:
    "Der bisherige Schlüssel wird ersetzt und die Verbindung deaktiviert. Übernehmen Sie anschließend die neuen Academy-Metadaten beim Anbieter, testen und aktivieren Sie erneut.",
  confirmRotate: "Schlüssel ersetzen und deaktivieren",
};
