// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/likeness";
import type { Widen } from "../../types";

export default {
  title: "Consentimiento de las personas que aparecen",
  intro:
    "Un avatar propio o una voz clonada representan a una persona real. Indique aquí que la persona ha dado su consentimiento, para qué avatares y voces y con qué finalidad. Sin un consentimiento registrado, no se puede utilizar un avatar propio ni una voz propia; cuando la persona retire su consentimiento, revoque aquí dicho consentimiento: el avatar y la voz quedarán bloqueados de inmediato.",
  howToRevoke:
    "Si la persona no tiene cuenta, puede revocar su consentimiento a través de usted, mediante el formulario de contacto de la plataforma o por correo electrónico. Revóquelo aquí tan pronto como tenga conocimiento de ello.",
  record: "Registrar un consentimiento",
  subjectName: "Nombre de la persona que aparece",
  subjectEmail: "Su dirección de correo electrónico (opcional)",
  covers: "Alcance del consentimiento",
  coversOptions: {
    avatar: "Rostro y aspecto (avatar)",
    voice: "Voz",
    both: "Avatar y voz",
  },
  scope: "Lo que ha autorizado",
  scopeHint:
    "Por ejemplo: vídeos formativos de la organización, el tutor en directo del curso «Primeros auxilios», hasta finales de 2027.",
  givenOn: "Fecha de otorgamiento",
  evidenceNote: "Dónde se conserva la prueba (opcional)",
  evidenceHint: "Por ejemplo: formulario firmado en el expediente personal.",
  items: "Avatares y voces de esta persona",
  itemsHint:
    "Indique el ID tal como lo muestra el estudio o el proveedor. Añada cada aspecto del avatar y cada voz. Para una grabación de la biblioteca multimedia cuyo locutor haya sido redoblado (traducción, doblaje), seleccione «Biblioteca multimedia» y el ID del vídeo; para una voz guardada de Mistral, su ID.",
  provider: "Proveedor",
  kind: "Tipo",
  kinds: {
    avatar: "Avatar",
    voice: "Voz",
  },
  externalId: "Identificación del proveedor",
  label: "Nombre (opcional)",
  addItem: "Añadir otro",
  removeItem: "Eliminar",
  confirm: "Confirmo que la persona de la imagen ha dado su consentimiento y que se conserva la prueba.",
  save: "Registrar el consentimiento",
  saving: "Guardando…",
  saved: "Consentimiento registrado.",
  list: "Consentimientos registrados",
  none: "Aún no se ha registrado ningún consentimiento.",
  filter: {
    label: "Mostrar",
    all: "Todos los consentimientos",
    active: "Concedidos",
    revoked: "Revocados",
    none: "No se han encontrado consentimientos que coincidan con el filtro.",
  },
  statusGiven: "Fecha de otorgamiento",
  statusRevoked: "Revocado",
  recordedBy: "Registrado por {name} en {date}",
  recordedOn: "Fecha de registro: {date}",
  givenOnValue: "Fecha de otorgamiento: {date}",
  revokedBy: "Revocado por {name} el {date}",
  revokedOn: "Revocado el {date}",
  reasonValue: "Motivo: {reason}",
  revoke: "Revocar",
  revokeReason: "Motivo y forma en que se recibió la revocación",
  revokeReasonHint: "Por ejemplo: correo electrónico de la persona con fecha del 9 de noviembre de 2026.",
  revokeConfirm: "Revocar",
  revokeCancel: "Cancelar",
  revoked: "Se revoca el consentimiento. Se bloquean sus avatares y voces.",
  revokedHidden:
    "Una vez revocado, sus avatares y voces se bloquean, y los vídeos de la biblioteca que muestran a la persona ({count}) se ocultan a los alumnos hasta que los elimine o sustituya.",
  providers: {
    heygen: "HeyGen",
    synthesia: "Synthesia",
    liveavatar: "LiveAvatar",
    mistral: "Mistral (voz grabada)",
    library: "Biblioteca multimedia (grabación)",
  },
  deleteAtProvider: "Eliminar en {provider}",
  deleteAtProviderConfirm:
    "¿Debe eliminarse también «{name}» en {provider}? Ya no podrá utilizarse allí. El registro del consentimiento se conserva como prueba.",
  deleteAtProviderQueued: "Se eliminará en {provider}.",
  deleteAtProviderUnsupported:
    "{provider} no puede eliminar esto a través de su API: permanece en su cuenta {provider} hasta que usted lo elimine allí.",
  deletions: {
    title: "Eliminado en los proveedores",
    intro:
      "Lo que elimine aquí también se eliminará en HeyGen, Synthesia, LiveAvatar y Mistral, usando la clave de su organización, dentro de las limitaciones de su API. Las eliminaciones que fallen se volverán a intentar automáticamente; después, podrá volver a intentarlas aquí.",
    none: "Aún no se ha eliminado nada en los proveedores.",
    retry: "Inténtalo de nuevo",
    statuses: {
      queued: "En proceso de eliminación",
      done: "Eliminado",
      failed: "Fallido",
      not_supported: "Elimínalo de tu cuenta aquí",
    },
    kinds: {
      video: "Vídeo",
      translation: "Traducción",
      dubbing: "Doblaje",
      asset: "Archivo subido",
      avatar: "Avatar",
      voice: "Voz",
      context: "Contexto del avatar en directo",
    },
    reasons: {
      video_deleted: "Vídeo eliminado",
      presentation_deleted: "Presentación eliminada",
      live_tutor_off: "Tutor en directo desconectado",
      likeness_deleted: "Avatar o voz eliminados",
      person_erased: "Persona que aparece en la imagen eliminada",
      organisation_erased: "Organización eliminada",
      avatar_context_unused: "Ya no es necesario: el avatar en directo se ejecuta a través de nuestros servidores",
    },
    notSupportedHint: "{provider} no permite eliminarlo mediante su API. Elimínalo en tu cuenta de {provider}.",
    errors: {
      not_connected:
        "{provider} ya no está conectado. Vuelva a conectarlo en esta página y, a continuación, inténtelo de nuevo.",
      key_refused:
        "{provider} ya no acepta la clave guardada. Guarde una nueva clave en esta página y vuelva a intentarlo.",
      not_deletable: "{provider} no puede eliminar esto a través de su API. Elimínelo en su cuenta de {provider}.",
      provider_refused: "{provider} ha rechazado la eliminación.",
      detail: "Respuesta de {provider}: {detail}",
    },
  },
  missing: "No se ha registrado ningún consentimiento.",
  blockedRevoked: "Consentimiento revocado",
  blockedHint: "El administrador registra el consentimiento en «Gestionar» → «Integraciones» → «IA».",
} satisfies Widen<typeof en>;
