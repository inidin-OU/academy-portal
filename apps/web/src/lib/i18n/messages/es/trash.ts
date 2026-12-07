// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/trash";
import type { Widen } from "../../types";

export default {
  title: "Papelera",
  intro:
    "Lo que elimine permanecerá aquí durante 30 días. Puede recuperarlo o eliminarlo definitivamente; transcurridos 30 días, desaparecerá de su papelera.",
  adminIntro:
    "El contenido de la organización eliminado por alguien permanece aquí 60 días. Puedes restaurarlo o eliminarlo definitivamente; tras 60 días se elimina para siempre, junto con sus archivos y copias en los proveedores.",
  personalHint:
    "Tus notas, documentos, barajas de fichas, publicaciones, borradores de Creative Space, proyectos de laboratorio, repositorios de Git y lo que hayas eliminado en un espacio de tutoría solo se guardan en tu papelera. Las cuentas nunca van a la papelera: al eliminarlas, el cambio es inmediato.",
  empty: "La papelera está vacía.",
  what: "¿Qué?",
  deletedBy: "Eliminado por",
  deletedAt: "Eliminado",
  left: "Tiempo restante",
  daysLeft: "{count, plural, =0 {Último día} other {# días} one {# día}}",
  you: "Usted",
  unknown: "Desconocido",
  restore: "Restaurar",
  deleteNow: "Eliminar ahora",
  restored: "«{title}» se ha restaurado a su ubicación original.",
  deleted: "«{title}» se ha eliminado definitivamente.",
  confirmDelete: "¿Desea eliminar «{title}» definitivamente ahora? No se podrá recuperar posteriormente.",
  untitled: "Sin título",
  organisationScope: "Organización",
  personalScope: "Solo tuyo",
  kinds: {
    presentation: "Presentación",
    video: "Grabación",
    whiteboard: "Pizarra",
    diagram: "Diagrama",
    question_bank: "Banco de preguntas",
    slide_design: "Diseño de diapositivas",
    note: "Nota",
    pro_document: "Documento",
    pro_deck: "Baraja de fichas",
    community_post: "Publicación",
    learning_object: "Lección",
    course_module: "Sección del curso",
    course_file: "Folleto del curso",
    collab_doc: "Documento compartido",
    mentoring_file: "Archivo de tutoría",
    live_file: "Archivo de sesión en directo",
    translation_document: "Documento traducido",
    lab_project: "Proyecto de laboratorio",
    git_repo: "Repositorio de Git",
    creative_draft: "Borrador de Creative Space",
    course: "Curso",
  },
} satisfies Widen<typeof en>;
