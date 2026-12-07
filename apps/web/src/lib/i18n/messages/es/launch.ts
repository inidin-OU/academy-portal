// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/launch";
import type { Widen } from "../../types";

export default {
  openingCourse: "Abriendo su curso…",
  openingActivity: "Abriendo su actividad…",
  courseFailed: "No se pudo abrir el curso",
  activityFailed: "No se pudo abrir la actividad",
  incomplete:
    "Este enlace está incompleto o ha caducado. Vuelva a abrir la actividad desde su plataforma de aprendizaje.",
  deepLinkTitle: "Añadir un curso a su plataforma de aprendizaje",
  loadingCourses: "Cargando cursos…",
  noCourses: "Todavía no hay cursos publicados.",
  addCourse: "Añadir",
  adding: "Añadiendo…",
  fromLms: "Lo abrió desde su plataforma de aprendizaje.",
  exit: "Listo: volver",
  exiting: "Volviendo…",
  lmsNotHere: "Esta parte no está disponible cuando abre el curso desde su plataforma de aprendizaje.",
  lmsStartAgain: "Vuelva a abrir el curso desde su plataforma de aprendizaje.",
  lmsConfirmTitle: "¿Es usted?",
  lmsConfirmHint:
    "Esta plataforma de aprendizaje está vinculada a una cuenta de la Academy. Hemos enviado una solicitud a su titular: en cuanto confirme en la Academy, el curso se abre con su propio progreso. Sin respuesta, se abre como invitado en cinco minutos.",
  lmsLinkHint:
    "¿Tiene una cuenta de la Academy? Vincule a ella esta plataforma de aprendizaje: obtenga aquí un código e introdúzcalo en la Academy en Mi cuenta → Seguridad → Plataformas de aprendizaje.",
  lmsLinkButton: "Obtener un código de vinculación",
  lmsLinkCode: "Su código (válido 15 minutos):",
} satisfies Widen<typeof en>;
