export default {
  intro:
    "Staff sign in with their company account through Microsoft Entra, Google Workspace, OpenID Connect or SAML 2.0. Domain proof, testing and activation protect access.",
  instructions:
    "For OpenID Connect, register an application with the redirect URI below. For SAML, import the IdP metadata to obtain the connection's own metadata and response URL.",
  redirectLabel: "OIDC redirect URI",
  metadata: "IdP metadata (XML)",
  metadataHint:
    "Export metadata for a single SAML application from the identity provider. Maximum 128 KiB; an HTTPS sign-in endpoint and valid RSA signing certificates are required.",
  upload: "Import XML file",
  fileError: "The file could not be read or exceeds 128 KiB.",
  emailAttribute: "Email address attribute",
  attributeHint:
    "Exact assertion attribute name, such as email or the full claim URI. Each person must have exactly one email address.",
  nameAttribute: "Display name attribute",
  setupHint:
    "Import the Academy metadata at your identity provider. It must accept signed requests and send signed assertions with a stable NameID. Start sign-in from the portal, then prove the domain, test and activate.",
  idpIssuer: "Identity provider entity ID",
  entityId: "Academy entity ID",
  acs: "Assertion consumer URL (ACS)",
  spMetadata: "Academy metadata",
  openMetadata: "Open metadata",
  spExpiry: "Academy certificate valid until",
  metadataExpiry: "IdP metadata valid until",
  certificates: "Trusted IdP signing certificates (SHA-256)",
  retest:
    "New metadata or attribute names disable the connection until it has been tested and activated again. Blank XML keeps the existing metadata.",
  edit: "Edit metadata and attributes",
  saved: "SAML settings saved.",
  rotate: "Renew Academy signing key",
  rotateWarning:
    "The current key will be replaced and the connection disabled. Import the new Academy metadata at the provider, then test and activate again.",
  confirmRotate: "Replace key and deactivate",
};
