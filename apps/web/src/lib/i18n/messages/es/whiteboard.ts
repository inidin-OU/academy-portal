// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/whiteboard";
import type { Widen } from "../../types";

export default {
  title: "Pizarra",
  subtitle:
    "Dibuje a mano ideas, diagramas y explicaciones, para preparar lecciones o para dibujar en directo mientras enseña. Todos los formadores de su organización ven las pizarras; añada una a un curso y sus estudiantes la verán allí, sin poder modificarla.",
  onlyTeachers: "Solo los formadores pueden usar las pizarras.",
  create: {
    title: "Nueva pizarra",
    name: "Nombre",
    placeholder: "p. ej. Topología de red",
    submit: "Crear y dibujar",
    creating: "Creando…",
  },
  empty: "Aún no hay pizarras. Ponga nombre a la primera y empiece a dibujar.",
  elements: "{count, plural, =0 {Vacía} one {# elemento} other {# elementos}}",
  updated: "modificada {date}",
  by: "por {name}",
  rename: "Cambiar nombre",
  renameLabel: "Nombre de la pizarra",
  delete: "Eliminar",
  deleteConfirm: "¿Desea eliminar «{title}»? Puede recuperarlo de la papelera durante 30 días.",
  usedIn:
    "{count, plural, =0 {Aún no se usa en ningún curso} one {Se usa en # elemento de curso} other {Se usa en # elementos de curso}}",
  inUse: "Quítela del curso antes de eliminarla.",
  fullscreen: {
    page: "Llenar la ventana",
    pageExit: "Volver a la página",
    enter: "Pantalla completa",
    exit: "Salir de pantalla completa",
  },
  picker: {
    label: "Pizarra",
    choose: "Elegir una pizarra",
    none: "Aún no hay pizarras. Cree una primero en Enseñar → Pizarra.",
    open: "Abrir las pizarras",
    edit: "Editar la pizarra",
  },
  editor: {
    back: "← Todas las pizarras",
    loading: "Cargando la pizarra…",
    saving: "Guardando…",
    saved: "Guardado",
    unsaved: "Cambios aún no guardados",
    failed: "No se pudo guardar. Su próximo cambio lo intentará de nuevo.",
    welcome: "Dibuje, escriba, esboce: todo se guarda sobre la marcha.",
  },
} satisfies Widen<typeof en>;
