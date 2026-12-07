// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/live-providers";
import type { Widen } from "../../types";

export default {
  title: "Aprobación de los proveedores en directo",
  intro:
    "En modo directo, el proveedor escucha a la persona mientras habla. La conexión pasa por nuestros servidores, por lo que el proveedor no ve su dirección IP. El modo directo con la cuenta de proveedor de su propia organización solo se activa una vez que haya registrado aquí su base jurídica, el acuerdo de tratamiento de datos y la base de transferencia. Hasta entonces permanecerá inactivo para su personal.",
  platformNote:
    "Los modos en vivo en la IA de la plataforma (para los propios alumnos de la plataforma) son aprobados por el equipo de la plataforma.",
  modes: {
    live_conversation: "Conversación en directo",
    live_transcription: "Reconocimiento en tiempo real",
    live_tutor: "Tutor en directo",
    presenter: "Presentador",
  },
  modeHints: {
    live_conversation: "Voz a voz en el compañero y el entrenador de idiomas (Realtime de OpenAI).",
    live_transcription: "Texto que aparece mientras el usuario habla en el modo de conversación (Mistral).",
    live_tutor:
      "El avatar que habla en un curso. LiveAvatar solo muestra el avatar y no escucha a nadie; la voz que escucha y responde es la de la conversación en directo (OpenAI Realtime), que requiere su propia entrada.",
    presenter:
      "El avatar que realiza una presentación. LiveAvatar solo muestra el avatar y no escucha a nadie; la voz que escucha y responde es la de la conversación en directo (OpenAI Realtime), que requiere su propia entrada.",
  },
  providers: {
    openai: "OpenAI",
    mistral: "Mistral",
    liveavatar: "LiveAvatar (HeyGen)",
  },
  approved: "Aprobado",
  blocked: "Cerrado",
  reviewDue: "Revisión pendiente",
  record: "Añadir entrada",
  edit: "Modificar",
  remove: "Eliminar",
  removeConfirm: "¿Desea eliminar esta entrada? El modo en directo se cerrará de inmediato para su personal.",
  cancel: "Cancelar",
  save: "Guardar",
  saving: "Guardando…",
  saved: "Guardado. El modo en directo está abierto.",
  removed: "Eliminado. El modo en directo está cerrado.",
  legalBasis: "Base jurídica",
  legalBasisHint:
    "Por ejemplo: art. 6.1.b) del RGPD para la conversación en directo iniciada por la persona; su propia base jurídica para su personal.",
  dpaReference: "Acuerdo de tratamiento de datos",
  dpaReferenceHint: "Su nombre, fecha y lugar de presentación.",
  transferBasis: "Transferencia fuera de la UE/EEE",
  transferBases: {
    eu_only: "Ninguna: tratamiento únicamente en la UE/EEE",
    adequacy: "Decisión de adecuación (p. ej., Marco de Protección de Datos UE-EE. UU.)",
    scc: "Cláusulas contractuales tipo (art. 46)",
    other: "Otra garantía (art. 46)",
  },
  transferDetails: "Entidad y producto cubiertos",
  transferDetailsHint:
    "Empresa que recibe los datos y servicio cubierto por dicha base, p. ej., la entidad certificada de la lista del DPF; solo para la UE, el lugar donde se procesan.",
  dataFlows: "Flujos de datos",
  dataFlowsHint:
    "Qué se envía al proveedor (audio, transcripción), cuánto tiempo se conserva y si se utiliza con fines formativos.",
  reviewOn: "Revisión el (opcional)",
  recordedBy: "Grabado por {name} en {date}",
  recordedOn: "Grabado en {date}",
  updatedBy: "Última modificación realizada por {name} el {date}",
  updatedOn: "Última modificación el {date}",
  reviewOnValue: "Revisión en {date}",
  closed: {
    live_conversation: "La conversación en directo aún no está disponible. La conversación se desarrolla por turnos.",
    live_transcription: "El reconocimiento en tiempo real aún no está disponible.",
    live_tutor: "El tutor en directo aún no está disponible.",
    presenter: "El presentador aún no está disponible.",
  },
  recordInPortal: "Regístrela en «Gestionar» → «Integraciones» → «IA».",
  recordInConsole:
    "La entrada de la plataforma se registra en la consola de administración (IA → Proveedores en directo).",
} satisfies Widen<typeof en>;
