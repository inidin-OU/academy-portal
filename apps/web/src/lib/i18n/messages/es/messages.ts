// Made by `pnpm i18n:translate` (ADR 0240): change the English text, or overrides/es.json, not this file.
import type en from "../en/messages";
import type { Widen } from "../../types";

export default {
  platform: "Plataforma",
  platformTeam: "Equipo de la plataforma",
  teamMember: "{name} (equipo de la plataforma)",
  withTeam: "Con el equipo de la plataforma",
  subtitlePlatform: "Mensajes del equipo de la plataforma. Responda aquí.",
  readOnly: "Con su rol solo puede leer estas conversaciones; responden los administradores y el soporte.",
  typingTeam: "{name} (equipo de la plataforma) está escribiendo…",
  seen: "Leído",
  report: "Denunciar",
  reportReason: "¿Qué tiene de malo este mensaje? (opcional)",
  reportSend: "Enviar denuncia",
  reported: "Denunciado. Los responsables de su organización tienen ahora un ticket sobre ello.",
  reportedPlatform: "Denunciado a los administradores de la plataforma.",
  block: "Bloquear a {name}",
  unblock: "Desbloquear a {name}",
  blockConfirm:
    "¿Bloquear a {name}? No podrá iniciar conversaciones con usted y sus mensajes no aparecerán en su bandeja de entrada.",
  blocked: "{name} está bloqueado.",
  unblocked: "{name} ya no está bloqueado.",
} satisfies Widen<typeof en>;
