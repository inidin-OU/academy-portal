// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/course-lifecycle";
import type { Widen } from "../../types";

export default {
  part: "Estado",
  notYours:
    "Solo el autor del curso o un administrador de la organización puede desactivarlo, archivarlo o eliminarlo.",
  admin: {
    intro:
      "Todos los cursos de la organización: desactivarlos (pausar), archivarlos o eliminarlos. Los formadores lo hacen con sus propios cursos en el estudio de cursos.",
    empty: "Todavía no hay cursos.",
  },
  meta: {
    published: "Activo",
    draft: "Borrador",
    deactivated: "Desactivado",
    archived: "Archivado",
  },
  state: {
    active: "El curso está activo: en el catálogo según lo configuraste y abierto a nuevos alumnos.",
    draft: "El curso es un borrador: solo lo ven los formadores.",
    deactivated:
      "Desactivado desde el {date}: fuera del catálogo y de las ofertas, nadie nuevo puede ser asignado ni inscribirse. Quien ya está dentro sigue aprendiendo.",
    archived: "Archivado: los alumnos ya no pueden abrirlo. Los certificados, registros y notas se conservan.",
    moderation: "Archivado por una decisión de moderación: no se puede restaurar.",
  },
  deactivate: {
    title: "Desactivar (pausar)",
    text: "El curso sale del catálogo y de las ofertas; nadie nuevo puede ser asignado, inscribirse ni comprarlo. Quien ya está dentro sigue aprendiendo. Puedes reactivarlo con un clic.",
    button: "Desactivar",
    confirm: "¿Desactivar «{title}»? Quien ya está dentro sigue aprendiendo; nadie nuevo entra hasta que lo reactives.",
    onlyPublished: "Solo se puede desactivar un curso publicado.",
  },
  reactivate: {
    title: "Reactivar",
    text: "El curso está en pausa. Al reactivarlo vuelve a estar abierto a nuevos alumnos y vuelve al catálogo si figura en él.",
    button: "Reactivar",
  },
  archive: {
    title: "Archivar",
    text: "Saca el curso de la lista principal y lo lleva a la pestaña «Archivo». Los alumnos ya no pueden abrirlo; los certificados, registros y notas se conservan. Puedes restaurarlo allí.",
    button: "Archivar",
    confirmTitle: "¿Archivar «{title}»?",
    confirmIntro: "El curso pasa al archivo. Desde allí puedes restaurarlo en cualquier momento.",
    learners:
      "{count, plural, =0 {Nadie está aprendiendo en él.} one {# persona aprendió en él: ya no podrá abrirlo.} other {# personas aprendieron en él: ya no podrán abrirlo.}}",
  },
  unarchive: {
    title: "Restaurar desde el archivo",
    text: "Devuelve el curso tal como estaba: publicado o borrador, y aún desactivado si lo estaba.",
    button: "Restaurar",
  },
  delete: {
    title: "Eliminar",
    text: "Mueve el curso a la papelera: desaparece para todos de inmediato. Puedes restaurarlo desde la papelera durante 30 días (los administradores, 60); después se elimina definitivamente con todo su contenido.",
    button: "Eliminar curso",
    confirmTitle: "¿Eliminar «{title}»?",
    confirmIntro:
      "El curso pasa ahora a la papelera. Cuando se elimine definitivamente, desaparece lo que figura a la izquierda; lo que figura a la derecha se conserva.",
  },
  blocked: "Todavía no es posible. Termina primero esto:",
  blockers: {
    training: "Una formación obligatoria lo exige (equipos)",
    program: "Un programa lo contiene",
    linked: "Otros cursos lo muestran como profundización o elección",
    offer: "Una oferta del marketplace lo vende",
    live: "Tiene sesiones en directo",
    pending_order: "Una compra aún no está pagada",
  },
  goes: {
    title: "Lo que desaparece",
    lessons: "{count, plural, one {# lección} other {# lecciones}} con secciones, profundizaciones y versiones",
    files: "{count, plural, one {# archivo o imagen} other {# archivos e imágenes}}, la versión de audio",
    learners: "Progreso, respuestas y notas de {count, plural, one {# persona} other {# personas}}",
    classes: "Asignaciones a {count, plural, one {# clase} other {# clases}}, todas las inscripciones",
    versions: "{count, plural, one {# versión publicada} other {# versiones publicadas}}",
  },
  stays: {
    title: "Lo que se conserva",
    trainingRecords:
      "{count, plural, one {# ronda} other {# rondas}} de formación obligatoria con sus certificados (con el título del curso)",
    badges: "{count, plural, one {# insignia} other {# insignias}} obtenidas por los alumnos",
    orders: "{count, plural, one {# compra} other {# compras}} con facturas (para la contabilidad)",
  },
  archiveTab: {
    label: "Archivo",
    intro: "Cursos archivados: los alumnos no pueden abrirlos. Restaura uno o elimínalo.",
    empty: "No hay cursos archivados.",
    wasPublished: "Publicado el {date}",
    wasDraft: "Borrador",
    moderation: "Retirado por una decisión de moderación",
  },
} satisfies Widen<typeof en>;
