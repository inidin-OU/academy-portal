// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/retention";
import type { Widen } from "../../types";

export default {
  title: "Plazos de conservación",
  intro:
    "Defina los plazos de conservación de su organización. No se elimina nada automáticamente hasta que confirme una vista previa y active la limpieza.",
  rules: "Reglas de conservación",
  active: "Limpieza automática activada",
  paused: "Limpieza automática pausada",
  schedule:
    "Se ejecuta cada día después de las 03:00 en la zona horaria de la plataforma. Cada ejecución procesa hasta 200 entradas por fuente de datos; las restantes se procesan en ejecuciones posteriores. Los campos vacíos significan conservar sin límite de tiempo.",
  keep: "Sin vencimiento",
  enable: "Activar limpieza automática",
  preview: "Vista previa",
  pause: "Pausar ahora",
  previewExpires: "Vista previa válida hasta el {date}.",
  category: "Categoría",
  eligible: "Elegibles",
  protected: "Protegidos",
  hold: "Bloqueo",
  held: "Bloqueado",
  protectionHint:
    "Se protegen los justificantes activos o aún necesarios, las grabaciones referenciadas y las revisiones de justificantes pendientes. Las cifras son estimaciones actuales; las dependencias y los bloqueos se comprueban de nuevo durante la limpieza.",
  confirm: "He revisado las cifras y los plazos y autorizo la limpieza irreversible según estas reglas.",
  save: "Confirmar y guardar",
  saved: "Guardado.",
  holds: "Bloqueos de limpieza",
  holdHint:
    "Los bloqueos protegen una categoría completa o todas de la limpieza automática y de su cola de archivos. No sustituyen los controles separados para borrar cuentas, eliminar organizaciones o destruir claves.",
  all: "Todas las categorías",
  reason: "Motivo administrativo o referencia",
  addHold: "Crear bloqueo",
  noHolds: "Por el momento no hay ninguna retención legal.",
  released: "Liberado el {date}",
  releaseWarning: "Tras liberar el bloqueo, las reglas activas pueden eliminar los datos vencidos afectados.",
  confirmRelease: "Liberar bloqueo",
  cancel: "Cancelar",
  release: "Revisar liberación",
  runs: "Historial de limpieza",
  pendingFiles:
    "{count, plural, one {# eliminación de archivo pendiente} other {# eliminaciones de archivos pendientes}}",
  runConfirm:
    "Ejecutar un lote con las reglas ya confirmadas. Los datos elegibles se eliminarán de forma irreversible.",
  run: "Limpiar ahora",
  done: "Limpieza completada.",
  noRuns: "Todavía no hay limpiezas.",
  date: "Fecha",
  liveRecordings: "Grabaciones de sesiones en directo",
  liveRecordingsHint:
    "Tiempo durante el cual se conserva la grabación de una sesión en directo tras finalizar la sesión. Los participantes ven esta información antes de dar su consentimiento para ser grabados; a continuación, la grabación se elimina cada día a partir de las 03:00 en la zona horaria de la plataforma, incluso cuando las reglas anteriores estén desactivadas (una retención la mantiene). Las sesiones ya programadas conservan su periodo. Las grabaciones realizadas antes de que existieran los periodos no tienen ninguno hasta que su anfitrión establezca uno.",
  liveRecordingsDays: "Días después de la sesión",
  liveRecordingsSave: "Período de conservación",
  categories: {
    records: "Ciclos de formación cerrados",
    attemptContents: "Contenido de respuestas de cuestionarios",
    recordings: "Grabaciones en directo sin uso",
    chat: "Chats en directo",
    externalEvidence: "Justificantes externos vencidos",
    usageLogs: "Registros de uso y aprendizaje",
  },
  hints: {
    records:
      "Días tras el cierre. Se conservan los ciclos abiertos, los justificantes fechados vigentes y la última finalización de un requisito activo.",
    attemptContents:
      "Días tras el intento. Se borran respuestas y copias de preguntas terminadas o vencidas; se conservan resultados y contadores.",
    recordings:
      "Días desde la grabación y fin de sesión. Los usos actuales y versiones históricas de cursos protegen la grabación.",
    chat: "Días después de terminar los chats en directo. Las conversaciones con el compañero de aprendizaje con IA pertenecen solo a la persona y quedan fuera de esta regla, igual que los mensajes directos de la bandeja de entrada.",
    externalEvidence:
      "Días desde la creación. Solo se eliminan los justificantes rechazados, no superados o vencidos sin un ciclo de formación vinculado.",
    usageLogs:
      "Uso de IA, registros xAPI y los registros detallados de inscripciones cmi5, Tin Can y H5P terminadas (su finalización se conserva; las abiertas se mantienen); mínimo 32 días para el período presupuestario actual. Se conserva la auditoría de seguridad inmutable.",
  },
} satisfies Widen<typeof en>;
