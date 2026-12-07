// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/help";
import type { Widen } from "../../types";

export default {
  title: "Ayuda",
  parts: {
    docs: "Documentación",
    tickets: "Tickets de soporte",
  },
  subtitle: "Manuales para su rol, paso a paso con imágenes: dónde está cada elemento y cómo rellenar cada formulario.",
  restartWelcome: "Ver de nuevo la introducción",
  contents: "Contenido",
  enlarge: "Abrir la imagen a tamaño completo",
  sections: "{count, plural, other {# secciones} one {# sección}}",
  openAll: "Abrir todo",
  closeAll: "Cerrar todo",
  aside: {
    tip: "Consejo",
    note: "Nota",
    caution: "Aviso",
    danger: "Peligro",
  },
  search: "Buscar en la ayuda",
  searchedIn: "(buscado en: {handbooks})",
  results:
    "{count, plural, =0 {No se ha encontrado nada} other {Se han encontrado # páginas} one {Se ha encontrado # página}}",
  englishOnly: "Los manuales están redactados en inglés.",
  guide: "Guía paso a paso en la ayuda",
  onThisPage: "En esta página",
  previous: "Anterior",
  next: "Siguiente",
  handbooks: "Manuales",
  loadFailed: "No se ha podido cargar la ayuda. Vuelva a cargar la página.",
  allHandbooks: "Todos los manuales",
  allHandbooksHint: "El sitio de documentación con todos los manuales públicos, incluidos los de otros roles",
  audiences: {
    learners: "Estudiantes",
    trainers: "Formadores",
    admins: "Administradores",
  },
} satisfies Widen<typeof en>;
