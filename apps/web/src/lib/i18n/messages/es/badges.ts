// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/badges";
import type { Widen } from "../../types";

export default {
  loading: "Cargando la insignia…",
  notFound: "Esta insignia no existe. Puede que se haya retirado o que se hayan eliminado los datos de su titular.",
  issuedBy: "Emitida por {issuer} el {date}",
  issuedByNoDate: "Emitida por {issuer}",
  unknownIssuer: "un emisor desconocido",
  achievement: "Logro",
  course: "Curso completado",
  titles: {
    course: "{course}: curso completado",
    training: "{course}: formación obligatoria completada",
  },
  verified: "Verificada",
  verifiedHint: "Esta insignia es auténtica: la firmó el emisor y no se ha retirado.",
  notValid: "No válida",
  reasons: {
    expired: "Este certificado ha caducado: hay que repetir la formación.",
    revoked: "El emisor ha retirado esta insignia.",
    unknown: "El emisor no reconoce esta insignia.",
    signature: "La firma de la insignia no coincide. Puede que se haya modificado.",
    other: "No se pudo verificar esta insignia.",
  },
  checkTitle: "Comprobar quién la obtuvo",
  checkHint:
    "Escriba una dirección de correo para ver si esta insignia se emitió a ella. La dirección nunca se guarda en la insignia.",
  check: "Comprobar",
  isOwner: "Sí, esta insignia se emitió a esa dirección de correo.",
  notOwner: "No, esta insignia no se emitió a esa dirección de correo.",
  copy: "Copiar la insignia para una cartera digital",
  copied: "Copiada",
  standard: "Open Badges 3.0: puede añadirla a cualquier cartera o perfil que acepte credenciales digitales.",
  validUntil: "Válido hasta el {date}",
  certificate: {
    title: "Certificado",
    certifies: "Se certifica que",
    completed: "ha completado la formación obligatoria",
    completedOn: "Completada el",
    validUntil: "Válido hasta",
    result: "Resultado",
    team: "Equipo",
    pdf: "Descargar PDF",
    print: "Imprimir o guardar como PDF",
    verify: "Verificar en línea",
    verifyAt: "Verifique este certificado en {url}",
    link: "Certificado",
  },
} satisfies Widen<typeof en>;
