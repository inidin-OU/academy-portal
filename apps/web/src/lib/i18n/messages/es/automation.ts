// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/automation";
import type { Widen } from "../../types";

export default {
  docs: "Abrir documentación de la API",
  failed: "La acción ha fallado. Revise los datos, los permisos y la conexión.",
  secretOnce: "Este secreto se muestra una sola vez. Guárdelo de forma segura.",
  clientId: "ID del cliente",
  tokenUrl: "Dirección de tokens",
  savedSecret: "Guardado de forma segura",
  name: "Nombre",
  clients: "Accesos de máquina",
  clientsInfo:
    "Independientes de personas, con permisos seleccionados expresamente. Los tokens de acceso duran 15 minutos; la revocación surte efecto de inmediato.",
  scopes: "Permisos",
  addClient: "Crear acceso de máquina",
  revoke: "Revocar",
  revokeConfirm: "¿Revocar inmediatamente este acceso de máquina y todos sus tokens?",
  scopeLabels: {
    people_read: "Leer personas",
    people_write: "Crear personas y cambiar sus datos laborales",
    courses_read: "Leer cursos",
    enrollments_write: "Inscribir personas en cursos",
    training_read: "Leer ciclos de formación",
    certificates_read: "Leer certificados",
    teams_read: "Leer equipos",
    teams_write: "Añadir y quitar miembros de equipos",
    webhooks_read: "Leer webhooks",
    webhooks_write: "Gestionar webhooks",
    classes_read: "Leer clases",
    classes_write: "Crear clases y fijar sus miembros",
    programs_read: "Leer programas",
    requirements_read: "Leer formaciones obligatorias",
    requirements_write: "Asignar formaciones obligatorias a equipos",
    live_read: "Leer sesiones en directo",
    live_write: "Inscribir personas en sesiones en directo",
    mentoring_write: "Emparejar mentores y mentorizados",
    "course-runs_read": "Leer ejecuciones de cursos",
    "course-runs_write": "Encargar cursos (dentro del presupuesto)",
    courses_write: "Buscar o crear cursos",
  },
} satisfies Widen<typeof en>;
