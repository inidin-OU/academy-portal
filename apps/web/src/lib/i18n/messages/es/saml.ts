// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/saml";
import type { Widen } from "../../types";

export default {
  intro:
    "El personal accede con su cuenta de empresa mediante Microsoft Entra, Google Workspace, OpenID Connect o SAML 2.0. La verificación del dominio, la prueba y la activación protegen el acceso.",
  instructions:
    "Para OpenID Connect, registre una aplicación con la URI de redirección indicada. Para SAML, importe los metadatos del IdP para obtener los metadatos propios de la conexión y la URL de respuesta.",
  redirectLabel: "URI de redirección OIDC",
  metadata: "Metadatos del IdP (XML)",
  metadataHint:
    "Exporte los metadatos de una sola aplicación SAML del proveedor de identidad. Máximo 128 KiB; se requieren una dirección HTTPS y certificados RSA de firma válidos.",
  upload: "Importar archivo XML",
  fileError: "No se pudo leer el archivo o supera los 128 KiB.",
  emailAttribute: "Atributo de correo electrónico",
  attributeHint:
    "Nombre exacto del atributo de la aserción, como email o la URI completa. Cada persona debe tener exactamente una dirección de correo.",
  nameAttribute: "Atributo del nombre visible",
  setupHint:
    "Importe los metadatos de Academy en el proveedor de identidad. Debe aceptar solicitudes firmadas y enviar aserciones firmadas con un NameID estable. Inicie sesión desde el portal; después verifique el dominio, pruebe y active.",
  idpIssuer: "ID de entidad del proveedor de identidad",
  entityId: "ID de entidad de Academy",
  acs: "Dirección de respuesta (ACS)",
  spMetadata: "Metadatos de Academy",
  openMetadata: "Abrir metadatos",
  spExpiry: "Certificado de Academy válido hasta",
  metadataExpiry: "Metadatos del IdP válidos hasta",
  certificates: "Certificados de firma del IdP de confianza (SHA-256)",
  retest:
    "Los nuevos metadatos o atributos desactivan la conexión hasta que se pruebe y active de nuevo. Un XML vacío conserva los metadatos actuales.",
  edit: "Editar metadatos y atributos",
  saved: "Configuración SAML guardada.",
  rotate: "Renovar clave de firma de Academy",
  rotateWarning:
    "Se sustituirá la clave actual y se desactivará la conexión. Importe los nuevos metadatos de Academy en el proveedor; después pruebe y active de nuevo.",
  confirmRotate: "Sustituir clave y desactivar",
} satisfies Widen<typeof en>;
