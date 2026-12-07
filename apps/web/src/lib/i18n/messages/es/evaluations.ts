// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/evaluations";
import type { Widen } from "../../types";

export default {
  title: "Evaluación de cursos",
  answer: "Respuesta",
  questionCount: "{count, plural, other {# preguntas} one {# pregunta}}",
  noForms: "Aún no hay cuestionarios.",
  noRounds: "Aún no hay rondas.",
  noResults:
    "Abra los resultados de una ronda cerrada en «Rondas» o compare las rondas de un mismo cuestionario más arriba.",
  closed: "Cerrado",
  answersCount: "{count, plural, other {# respuestas} one {# respuesta}}",
  intro:
    "Dé su opinión después de aprender. Los formadores usan los cuestionarios para mejorar los cursos y las sesiones.",
  mine: "Sus invitaciones",
  none: "No tiene cuestionarios pendientes.",
  privacy:
    "Sus respuestas se guardan sin vínculo con su cuenta. Los resultados solo aparecen cuando la ronda se cierra y han respondido al menos {count} personas. Las respuestas enviadas no se pueden modificar ni localizar para eliminarlas.",
  textHint: "Opcional. No incluya nombres ni datos que le identifiquen a usted o a otra persona.",
  scaleHint: "1 = valoración más baja, 5 = valoración más alta.",
  choose: "Elegir…",
  submit: "Enviar opinión anónima",
  forms: "Cuestionarios reutilizables",
  versionHint: "Los cambios crean una versión nueva. Las rondas existentes mantienen sus preguntas.",
  version: "Versión {version}",
  revise: "Editar una versión nueva",
  formTitle: "Título del cuestionario",
  question: "Pregunta {index}",
  kind: "Tipo de respuesta",
  scale: "Escala 1–5",
  text: "Texto libre",
  remove: "Quitar",
  add: "Añadir pregunta",
  saveVersion: "Guardar versión nueva",
  createForm: "Crear cuestionario",
  cancel: "Cancelar",
  saved: "Guardado.",
  openRound: "Abrir ronda de evaluación",
  roundHint:
    "Las invitaciones aparecen en el portal tras nuevas finalizaciones de cursos o asistencias confirmadas. Se excluyen las anteriores. Una respuesta por persona y ronda. El mínimo no se puede cambiar.",
  target: "Destino",
  course: "Curso",
  session: "Sesión",
  minimum: "Mínimo de respuestas (al menos 5)",
  rounds: "Rondas de evaluación",
  open: "Abierta",
  results: "Resultados",
  closeWarning:
    "El cierre es definitivo. No se aceptarán más respuestas. Si no se alcanza el mínimo, los resultados permanecen ocultos.",
  confirmClose: "Cerrar definitivamente",
  close: "Cerrar ronda",
  compare: "Comparar rondas",
  compareHint:
    "Compare hasta 20 rondas cerradas recientes con la misma versión del cuestionario. Sus fechas de apertura y cierre definen los períodos comparados.",
  period: "Período",
  responses: "Respuestas",
  insufficient: "Respuestas insuficientes",
  ready: "Disponible",
  textHidden: "No hay suficientes respuestas con texto para mostrar esta pregunta.",
  truncated: "Solo se muestran los primeros 200 comentarios en orden alfabético.",
  pending: "{count, plural, one {# cuestionario espera su opinión} other {# cuestionarios esperan su opinión}}",
} satisfies Widen<typeof en>;
