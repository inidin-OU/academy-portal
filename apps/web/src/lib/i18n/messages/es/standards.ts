// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/standards";
import type { Widen } from "../../types";

export default {
  format: "Formato del contenido",
  importHint:
    "Suba un ZIP cmi5 (cmi5.xml), Tin Can/xAPI (tincan.xml) o un archivo H5P completo con sus bibliotecas. Sustituir un paquete crea contenido nuevo; el progreso anterior queda en el historial.",
  importPackage: "Importar paquete",
  packageHint:
    "Complete todas las unidades. El contenido guarda el progreso y comunica la finalización. Use «Iniciar o continuar» para reanudar o cambiar la unidad seleccionada.",
  unit: "Unidad",
  startPackage: "Iniciar o continuar",
  intro:
    "Conecte una herramienta externa mediante LTI 1.3. Los resultados corresponden a la versión del curso iniciada.",
  tool: "Herramienta educativa",
  disabled: "Desactivada",
  target: "Dirección de destino registrada",
  threshold: "Resultado requerido (%)",
  custom: "Parámetros adicionales (JSON)",
  save: "Guardar enlace",
  manage: "Administrar herramientas LTI",
  registration:
    "Registre estas direcciones con el proveedor. Importe solo sus claves públicas RSA, nunca una clave privada. El identificador de la herramienta es el del cliente y del despliegue.",
  name: "Nombre",
  login: "Dirección de inicio OIDC",
  redirects: "Direcciones de retorno y destino permitidas (una por línea)",
  keys: "Claves públicas RSA (JWKS JSON)",
  register: "Registrar herramienta",
  disable: "Desactivar herramienta",
  enable: "Activar herramienta",
  rotate: "Sustituir claves públicas",
  saved: "Guardado.",
  startHint:
    "El proveedor recibe un identificador seudónimo y el contexto del curso. Los resultados se devuelven automáticamente. Regrese aquí cuando termine.",
  prepare: "Preparar inicio",
  open: "Abrir herramienta",
  refresh: "Actualizar progreso",
  saveFirst: "Guarde primero la actividad y después configure su contenido.",
} satisfies Widen<typeof en>;
