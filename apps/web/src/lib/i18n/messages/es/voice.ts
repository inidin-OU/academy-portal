// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/voice";
import type { Widen } from "../../types";

export default {
  dictate: "Dictar",
  stop: "Parar y usar lo dicho",
  working: "Reconociendo la voz…",
  listening: "Escuchando…",
  dismiss: "Cerrar",
  readAloud: "Leer en voz alta",
  stopReading: "Dejar de leer",
  readFailed: "No se pudo leer en voz alta. Inténtelo de nuevo.",
  speechLimit: {
    self: "Los asistentes solo le hablan en {language} cuando OpenAI o Azure leen sus respuestas en voz alta. Si no hay ninguno configurado, le hablan en inglés.",
    person:
      "Los asistentes solo hablan en {language} con esta persona si entre los proveedores de IA de su organización está OpenAI o Azure para la voz. De lo contrario, le hablan en inglés.",
    people:
      "Los asistentes solo hablan en {language} si entre los proveedores de IA de su organización está OpenAI o Azure para la voz. De lo contrario, hablan en inglés con estas personas.",
    setup: "Abrir los proveedores de IA",
  },
  errors: {
    minutes: "Los minutos para hablar con la IA se han agotado por hoy.",
    denied: "No se ha permitido el acceso al micrófono. Permítalo en los ajustes del navegador para este sitio.",
    noMic: "No se encontró ningún micrófono.",
    unsupported: "Este navegador no puede grabar desde el micrófono.",
    nothingHeard: "No se oyó nada. Hable después de tocar el micrófono.",
    notUnderstood: "No se entendió. Inténtelo de nuevo.",
    failed: "El reconocimiento de voz no responde ahora mismo. Inténtelo de nuevo.",
    limit: "Las solicitudes de IA de hoy se han agotado, o ha dictado mucho en poco tiempo. Inténtelo más tarde.",
    unavailable: "Ya no tiene configurado ningún reconocimiento de voz.",
  },
  settings: {
    minutes: "Minutos hablando hoy con la IA: {used} de {limit} usados.",
    minutesUnlimited: "Minutos hablando hoy con la IA: {used}.",
    title: "Dictado",
    available:
      "Los campos de entrada de la IA tienen un botón de micrófono: tóquelo, hable y lo que diga aparecerá como texto. La grabación no se guarda.",
    aiNotOffered: "Su organización no le ofrece la IA, así que tampoco hay dictado.",
    noRecognition:
      "Su organización no ha configurado el reconocimiento de voz, así que todavía no hay dictado. Los administradores lo configuran en Gestionar → Integraciones → IA.",
    noRecognitionPlatform: "La plataforma aún no ha configurado el reconocimiento de voz, así que no hay dictado.",
    autoSend: "Enviar justo después de dictar",
    autoSendHint: "Si no, el texto aparece primero en el campo y usted lo envía. Se aplica en este dispositivo.",
  },
  notice: {
    title: "Antes de hablar",
    what: "Lo que diga por el micrófono se envía a {providers}, que lo convierte en texto o le responde.",
    whoseOrganisation: "Su organización ha elegido este proveedor.",
    whosePlatform: "La plataforma ha elegido este proveedor.",
    live: "La conversación en directo pasa por nuestros servidores: el proveedor le escucha, pero no ve su dirección IP. Algunos proveedores operan fuera de la UE, por ejemplo, en EE. UU.",
    kept: "El portal no conserva su grabación. Solo en los cursos de idiomas puede optar por conservar sus intentos de expresión oral durante 30 días. Le rogamos que no diga nada que no escribiría.",
    avatar:
      "El avatar en directo funciona con {providers} (EE. UU.). Todo pasa por nuestros servidores, por lo que ningún proveedor ve su dirección IP. LiveAvatar solo muestra el avatar y no le oye; su voz se envía a OpenAI, que la convierte en texto y responde.",
    ownServer: "un servidor de voz propio",
    continue: "Continuar",
    privacy: "Aviso de privacidad",
    who: "Quién le escucha: {providers}.",
    showAgain: "Mostrar el aviso",
  },
  recognition: {
    organisation: "Reconocimiento de voz de su organización",
    platform: "Reconocimiento de voz de la plataforma",
  },
  admin: {
    minutes: "Minutos por persona y día en el modo conversación",
    minutesHint: "Cuánto puede hablar cada persona con la IA al día. Vacío: sin límite.",
    saved: "Guardado.",
  },
  conversation: {
    title: "Conversación",
    start: "Hablar con el compañero",
    stop: "Terminar la conversación",
    runningIn: "Conversación en curso: {area}",
    back: "Volver",
    running: "Hay una conversación en curso",
    listening: "Escuchando …",
    thinking: "Pensando …",
    speaking: "Hablando … (hable sin más para interrumpir)",
    ended: "La conversación ha terminado.",
    endedQuiet: "La conversación terminó porque nadie habló durante un rato. Toque los auriculares para seguir.",
    stillThere: "¿Sigue ahí? Siga hablando cuando esté listo.",
    voiceOff: "La respuesta sigue solo por escrito.",
    minutesLeft: "quedan {left} min hoy",
    agent: "Hablar en directo",
    turns: "Hablar por turnos",
    live: "En directo",
    liveFailed: "La conversación en directo no funcionó; sigue por turnos.",
    agentHint:
      "En directo: el modelo escucha y habla por sí mismo; no consulta el material de su curso en cada pregunta.",
  },
} satisfies Widen<typeof en>;
